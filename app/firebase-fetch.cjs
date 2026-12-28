const database = '/v1/projects/focus-9a1c3/databases/(default)/documents';
const userPath = database + '/users/';

async function firebaseFetch({ url: target, method, headers, body }) {
  const url = new URL(target);
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) throw new Error('Invalid Firebase endpoint.');
  const path = url.pathname;
  const auth = url.hostname === 'identitytoolkit.googleapis.com' && method === 'POST' &&
    /^\/v1\/accounts:(signInWithPassword|signInWithIdp|signUp|lookup|sendOobCode)$/.test(path);
  const refresh = url.hostname === 'securetoken.googleapis.com' && method === 'POST' && path === '/v1/token';
  const resource = path.startsWith(userPath) ? path.slice(userPath.length) : '';
  const firestore = url.hostname === 'firestore.googleapis.com' && !url.search &&
    ((method === 'POST' && (path === database + ':commit' || /^[\w.-]{1,128}:runQuery$/.test(resource))) ||
    (method === 'GET' && /^[\w.-]{1,128}\/changes\/[\w.-]{1,101}$/.test(resource)));
  if (!auth && !refresh && !firestore) throw new Error('Unknown Firebase endpoint.');
  if (!firestore && !/^\?key=AIza[\w-]{24,}$/.test(url.search)) throw new Error('Missing Firebase project configuration.');
  if (method === 'POST' && (typeof body !== 'string' || Buffer.byteLength(body) > 1_200_000)) throw new Error('Invalid Firebase request.');
  const outgoing = { Accept: 'application/json' };
  if (method === 'POST') outgoing['Content-Type'] = refresh ? 'application/x-www-form-urlencoded' : 'application/json';
  if (firestore) {
    if (!/^Bearer [\w.-]{16,4096}$/.test(headers?.Authorization || '')) throw new Error('Invalid Firebase session.');
    outgoing.Authorization = headers.Authorization;
  }
  const response = await fetch(url, { method, body, headers: outgoing, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  const reader = response.body?.getReader();
  let size = 0;
  const chunks = [];
  while (reader) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 12_000_000) { await reader.cancel(); throw new Error('The Firebase response was too large.'); }
    chunks.push(Buffer.from(chunk.value));
  }
  return { status: response.status, body: Buffer.concat(chunks).toString() };
}

module.exports = { firebaseFetch };
