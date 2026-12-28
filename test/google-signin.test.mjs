import assert from 'node:assert/strict';
import { test } from 'node:test';
import bridge from '../app/google-signin.cjs';
import { createFirebaseCloud } from '../app/ui/firebase-cloud.mjs';

const project = { projectId: 'focus-test', apiKey: 'AIza' + 'a'.repeat(35) };

test('Google browser callback is local, same-origin, and readable only once', async () => {
  let browser;
  const flow = bridge.createGoogleSignIn(async url => { browser = new URL(url); });
  const key = await flow.open(project);
  try {
    assert.equal(browser.hostname, 'localhost');
    assert.equal(browser.pathname, '/' + key + '/');
    assert.match(await (await fetch(browser)).text(), /Continue with Google/);
    assert.equal(flow.take(key), null);
    const result = new URL('result', browser);
    const post = origin => fetch(result, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'abc.xyz.def' }) });
    assert.equal((await post('https://example.invalid')).status, 403);
    assert.equal(flow.take(key), null);
    assert.equal((await post(browser.origin)).status, 200);
    assert.equal((await post(browser.origin)).status, 403);
    assert.deepEqual(flow.take(key), { idToken: 'abc.xyz.def' });
    assert.deepEqual(flow.take(key), { expired: true });
  } finally { flow.cancel(key); }
});

test('Google credentials become a saved Firebase account and linking preserves its UID', async () => {
  let cached;
  let request;
  const parts = { localId: 'same-profile', idToken: 'firebase-id-token', refreshToken: 'firebase-refresh-token', expiresIn: '3600' };
  const cloud = createFirebaseCloud(project, {
    read: async () => cached, write: async value => { cached = value; return true; }, clear: async () => { cached = null; }
  }, (url, options) => {
    const endpoint = new URL(url).pathname;
    if (endpoint === '/v1/accounts:signInWithIdp') {
      request = JSON.parse(options.body);
      return Response.json(parts);
    }
    if (endpoint === '/v1/accounts:lookup') return Response.json({ users: [
      { localId: parts.localId, email: 'test@example.invalid', emailVerified: true }
    ] });
    throw new Error('Unexpected Firebase request');
  });
  const signedIn = await cloud.signInWithGoogle({ idToken: 'abc.xyz.def' });
  assert.equal(signedIn.account.id, parts.localId);
  assert.equal(signedIn.persistent, true);
  assert.equal(new URLSearchParams(request.postBody).get('providerId'), 'google.com');
  assert.equal(JSON.parse(cached).secret, parts.refreshToken);
  await assert.rejects(cloud.signInWithGoogle({ idToken: 'abc.xyz.def' }), /Return to your Focus account/);
  const linked = await cloud.signInWithGoogle({ accessToken: 'ya29.example-test-token' }, true);
  assert.equal(request.idToken, parts.idToken);
  assert.equal(new URLSearchParams(request.postBody).get('access_token'), 'ya29.example-test-token');
  assert.equal(linked.account.id, signedIn.account.id);
});
