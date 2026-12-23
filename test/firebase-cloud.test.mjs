import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFirebaseCloud } from '../app/ui/firebase-cloud.mjs';
import { importDocument } from '../scripts/migrate-appwrite.mjs';

const config = { projectId: 'focus-9a1c3', apiKey: 'AIza' + 'A'.repeat(35) };
const email = 'focus@example.invalid';
const owner = 'legacy-owner';
const record = JSON.stringify({ v: 1, kind: 'task', key: 'draft', data: { title: 'Draft', estimate: 1 } });
const parent = 'projects/focus-9a1c3/databases/(default)/documents/users/' + owner;
const date = '2026-12-09T10:00:00.123456Z';

function fixtures() {
  let secret = null;
  const calls = [];
  const vault = {
    read: async () => secret,
    write: async value => { secret = value; return true; },
    clear: async () => { secret = null; }
  };
  const json = (body, status = 200) => Response.json(body, { status });
  function reply(url, { body, headers, method }) {
    const path = new URL(url).pathname;
    calls.push({ path, body, headers, method });
    if (path.endsWith(':signInWithPassword')) return json({ localId: owner, refreshToken: 'renew', idToken: 'token', expiresIn: '3600' });
    if (path === '/v1/token') return json({ user_id: owner, refresh_token: 'renew', id_token: 'token', expires_in: '3600' });
    if (path.endsWith(':lookup')) return json({ users: [{ localId: owner, email, emailVerified: true }] });
    if (path.endsWith(':commit')) return json({ error: { status: 'ALREADY_EXISTS' } }, 409);
    if (path.endsWith('/changes/change-1')) return json({ fields: { payload: { stringValue: record } } });
    if (path.endsWith(':runQuery')) return json([{ document: { name: parent + '/changes/change-1', fields: {
      recordedAt: { timestampValue: date }, payload: { stringValue: record }
    } } }]);
    throw new Error('Unexpected URL ' + path);
  }
  return { calls, vault, cloud: () => createFirebaseCloud(config, vault, reply) };
}

test('Firebase sign-in persists and restores the same private account', async () => {
  const { cloud, vault, calls } = fixtures();
  const first = cloud();
  assert.deepEqual(await first.signIn(email, 'password'), { account: { id: owner, email, verified: true }, persistent: true });
  const next = cloud();
  assert.equal((await next.status()).account.id, owner);
  await assert.rejects(next.pull('other-account', ''), /owns this Focus profile/);
  const page = await next.pull(owner, '');
  assert.equal(page.cursor, date + '|change-1');
  assert.deepEqual(page.records, [record]);
  assert.equal(calls.filter(call => call.path === '/v1/token').length, 1);
  await next.pull(owner, page.cursor);
  const query = JSON.parse(calls.at(-1).body).structuredQuery;
  assert.deepEqual(query.startAt, { before: false, values: [{ timestampValue: date }, { referenceValue: parent + '/changes/change-1' }] });
  assert.equal(await next.push(owner, 'change-1', record), true);
  const commit = JSON.parse(calls.find(call => call.path.endsWith(':commit')).body);
  assert.equal(commit.writes[0].currentDocument.exists, false);
  assert.equal(commit.writes[0].updateTransforms[0].setToServerValue, 'REQUEST_TIME');
  await next.signOut();
  assert.equal(await vault.read(), null);
  assert.equal((await cloud().status()).account, null);
});

test('Appwrite rows keep their owners, exact payloads and migration order', () => {
  const row = { $id: 'row-1', $sequence: '9', $permissions: ['read("user:legacy-owner")'], payload: record };
  const doc = importDocument(row);
  assert.equal(doc.owner, owner);
  assert.equal(doc.payload, record);
  assert.ok(doc.id < importDocument({ ...row, $sequence: '10' }).id);
  assert.throws(() => importDocument({ ...row, $permissions: ['read("any")'] }), /unique user owner/);
  assert.throws(() => importDocument({ ...row, $permissions: ['read("user:legacy-owner")', 'read("user:other")'] }), /unique user owner/);
  assert.throws(() => importDocument({ ...row, payload: '{"invalid":true}' }), /invalid identifier or payload/);
});
