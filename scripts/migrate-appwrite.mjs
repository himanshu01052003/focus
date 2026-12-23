import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { readRecord } from '../app/ui/cloud-model.mjs';

const projectId = 'focus-9a1c3';
const appwriteEndpoint = 'https://sfo.cloud.appwrite.io/v1';
const appwriteProject = '6b158cd500393190f33c';
const changesPath = '/tablesdb/focus/tables/changes/rows';
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,35}$/;
const normalizeEmail = email => email.trim().toLowerCase();

export function importDocument(row) {
  const readers = (row.$permissions || []).map(permission => /^read\("user:([A-Za-z0-9][A-Za-z0-9_.-]{0,35})"\)$/.exec(permission))
    .filter(Boolean).map(match => match[1]);
  const unique = new Set(readers);
  if (unique.size !== 1) throw new Error('A source change lacks a unique user owner.');
  if (!idPattern.test(row.$id || '') || !readRecord(row.payload) || Buffer.byteLength(row.payload) > 900_000) {
    throw new Error('A source change has an invalid identifier or payload.');
  }
  const sequence = String(row.$sequence);
  if (!/^\d{1,20}$/.test(sequence)) throw new Error('A source change has no valid sequence number.');
  return {
    owner: readers[0], id: 'legacy-' + sequence.padStart(20, '0') + '-' + row.$id,
    payload: row.payload
  };
}

async function* appwritePages(apiKey, path, listKey) {
  let cursor;
  for (;;) {
    const params = new URLSearchParams();
    params.append('queries[]', JSON.stringify({ method: 'limit', values: [100] }));
    params.append('queries[]', JSON.stringify(path === changesPath
      ? { method: 'orderAsc', attribute: '$sequence' } : { method: 'orderAsc', attribute: '$id' }));
    if (cursor) params.append('queries[]', JSON.stringify({ method: 'cursorAfter', values: [cursor] }));
    const response = await fetch(appwriteEndpoint + path + '?' + params, {
      redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { 'X-Appwrite-Project': appwriteProject, 'X-Appwrite-Key': apiKey, Accept: 'application/json' }
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error('Appwrite returned HTTP ' + response.status + ' (' + (error.type || 'unknown') + ') for ' + listKey + '.');
    }
    const list = (await response.json())[listKey];
    if (!Array.isArray(list) || list.some(entry => !idPattern.test(entry.$id || ''))) throw new Error('An Appwrite page was invalid.');
    yield* list;
    const next = list.at(-1)?.$id;
    if (list.length < 100) return;
    if (next === cursor) throw new Error('Appwrite repeated a page.');
    cursor = next;
  }
}

async function readFirebaseUsers(auth) {
  const map = new Map();
  let token;
  do {
    const page = await auth.listUsers(1000, token);
    for (const user of page.users) {
      map.set('uid:' + user.uid, user);
      if (user.email) map.set('email:' + normalizeEmail(user.email), user);
    }
    token = page.pageToken;
  } while (token);
  return map;
}

function checkAccount(source, accounts) {
  if (typeof source.email !== 'string' || !source.email.includes('@')) throw new Error('An Appwrite user has no valid email for account migration.');
  const byId = accounts.get('uid:' + source.$id);
  const byEmail = accounts.get('email:' + normalizeEmail(source.email));
  if ((byId && (!byId.email || normalizeEmail(byId.email) !== normalizeEmail(source.email))) ||
      (byEmail && byEmail.uid !== source.$id) || (byId && byId.emailVerified && source.emailVerification !== true)) {
    throw new Error('An existing Firebase account conflicts with an Appwrite account. Resolve it before importing.');
  }
  if (byId && source.status === false && !byId.disabled) throw new Error('An Appwrite account is disabled but its existing Firebase account is active.');
  return byId;
}

async function main() {
  const key = process.env.FOCUS_APPWRITE_API_KEY;
  if (!key) throw new Error('Bind FOCUS_APPWRITE_API_KEY with Appwrite users.read and rows.read access.');
  if (process.env.FOCUS_FIREBASE_PROJECT && process.env.FOCUS_FIREBASE_PROJECT !== projectId) throw new Error('Expected Firebase project focus-9a1c3.');
  const apply = process.argv.includes('--apply');
  const app = initializeApp({ projectId, credential: applicationDefault() });
  const auth = getAuth(app);
  const db = getFirestore(app);
  const accounts = await readFirebaseUsers(auth);
  const users = new Map();
  for await (const user of appwritePages(key, '/users', 'users')) {
    checkAccount(user, accounts);
    users.set(user.$id, user);
  }
  const documents = [];
  let newUsers = 0;
  for (const user of users.values()) if (!accounts.has('uid:' + user.$id)) newUsers++;
  for await (const row of appwritePages(key, changesPath, 'rows')) {
    const doc = importDocument(row);
    if (!users.has(doc.owner)) throw new Error('A source record belongs to an Appwrite account that was not returned.');
    documents.push(doc);
  }
  console.log('Appwrite accounts: ' + users.size + ', new Firebase accounts: ' + newUsers + ', journal rows: ' + documents.length + '.');
  if (!apply) { console.log('Dry run complete. No changes were written.'); return; }
  for (const user of users.values()) {
    if (accounts.has('uid:' + user.$id)) continue;
    await auth.createUser({ uid: user.$id, email: user.email, emailVerified: user.emailVerification === true,
      disabled: user.status === false, password: randomBytes(32).toString('base64url') + 'aA1!',
      ...(user.name ? { displayName: user.name } : {}) });
  }
  let written = 0;
  const importedAt = Timestamp.fromMillis(0);
  for (let start = 0; start < documents.length; start += 8) {
    await Promise.all(documents.slice(start, start + 8).map(async doc => {
      const target = db.doc('users/' + doc.owner + '/changes/' + doc.id);
      try {
        await target.create({ payload: doc.payload, recordedAt: importedAt });
        written++;
      } catch (error) {
        if (error.code !== 6) throw error;
        const existing = await target.get();
        if (existing.get('payload') !== doc.payload || !existing.get('recordedAt')?.isEqual(importedAt)) {
          throw new Error('An imported Firestore document conflicts with Appwrite.');
        }
      }
    }));
  }
  console.log('Import verified: ' + documents.length + ' rows (' + written + ' new). Appwrite data was preserved.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    const known = /^(An? |Appwrite returned|Bind |Expected |The )/.test(error.message);
    console.error(known ? error.message : 'Migration stopped (' + (error.code || error.name) + '). Check the configured admin access and retry.');
    process.exitCode = 1;
  });
}
