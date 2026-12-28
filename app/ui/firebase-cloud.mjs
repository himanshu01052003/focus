const authBase = 'https://identitytoolkit.googleapis.com/v1/';
const tokenBase = 'https://securetoken.googleapis.com/v1/token';
const docsBase = 'https://firestore.googleapis.com/v1/';
const pageSize = 50;
const accountId = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const rowId = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$/;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3,9})?Z$/;

class FirebaseError extends Error {
  constructor(status, response) {
    const code = response?.error?.status || '';
    const detail = String(response?.error?.message || '').split(/\s*:\s*/)[0];
    const messages = {
      INVALID_LOGIN_CREDENTIALS: 'Check your email and password. Existing Focus users can use Set or reset password.',
      INVALID_PASSWORD: 'Check your email and password.',
      EMAIL_NOT_FOUND: 'Check your email and password. Existing Focus users can use Set or reset password.',
      EMAIL_EXISTS: 'This email already has a Focus account. Sign in or set a password.',
      INVALID_EMAIL: 'Enter a valid email address.',
      WEAK_PASSWORD: 'Choose a stronger password.',
      OPERATION_NOT_ALLOWED: 'This sign-in method needs to be enabled in Firebase Authentication.',
      FEDERATED_USER_ID_ALREADY_LINKED: 'That Google account is already linked to another Focus account.',
      ACCOUNT_EXISTS_WITH_DIFFERENT_CREDENTIAL: 'Sign in with your existing Focus account, then choose Link Google account in Cloud sync settings.',
      CREDENTIAL_TOO_OLD_LOGIN_AGAIN: 'Sign out and sign in again before linking Google.',
      CONFIGURATION_NOT_FOUND: 'Set up Authentication in the Focus Firebase project.',
      TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many attempts. Try again shortly.',
      USER_DISABLED: 'This Focus account is disabled.'
    };
    super(messages[detail] || (status === 403 ? 'Firebase denied access. Verify your email and check the Firestore rules.'
      : status === 401 ? 'Sign in again to resume cloud sync.'
      : status === 429 ? 'Firebase is rate limiting requests. Try again shortly.'
      : status >= 500 ? 'Firebase is temporarily unavailable. Your changes stay on this device.'
      : 'Firebase returned HTTP ' + status + '.'));
    Object.assign(this, { status, code, detail });
  }
}

export function createFirebaseCloud(config, vault, fetcher = fetch, now = Date.now) {
  if (!/^AIza[A-Za-z0-9_-]{24,}$/.test(config.apiKey) || !/^[a-z][a-z0-9-]{5,29}$/.test(config.projectId)) return null;
  const key = '?key=' + encodeURIComponent(config.apiKey);
  const database = 'projects/' + config.projectId + '/databases/(default)/documents';
  let user;
  let token = '';
  let expires = 0;
  let refresh;
  let initialization;
  let revision = 0;
  let persistent = false;
  let vaultWrites = Promise.resolve();

  function writeVault(value) {
    const done = vaultWrites.then(() => value ? vault.write(value) : vault.clear());
    vaultWrites = done.catch(() => {});
    return done;
  }

  async function call(url, { body, credential, form = false, method = body ? 'POST' : 'GET' } = {}) {
    let response;
    try {
      response = await fetcher(url, {
        method, redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { Accept: 'application/json',
          ...(credential ? { Authorization: 'Bearer ' + credential } : {}),
          ...(body ? { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}) },
        body: body ? (form ? body.toString() : JSON.stringify(body)) : undefined
      });
    } catch { throw new Error('Firebase is unreachable. Your changes stay on this device.'); }
    const json = await response.json().catch(() => null);
    if (!response.ok) throw new FirebaseError(response.status, json);
    if (!json) throw new Error('Firebase returned an invalid response.');
    return json;
  }

  const auth = (action, body) => call(authBase + 'accounts:' + action + key, { body });
  const status = () => ({ account: user ? { id: user.id, email: user.email, verified: user.verified } : null, persistent });

  async function storeSession(details, version) {
    const idToken = details.idToken || details.id_token;
    const secret = details.refreshToken || details.refresh_token;
    const id = details.localId || details.user_id;
    const lifetime = Number(details.expiresIn || details.expires_in);
    if (!accountId.test(id || '') || !idToken || !secret || !Number.isFinite(lifetime) || lifetime <= 0) {
      throw new Error('Firebase returned an incomplete sign-in session.');
    }
    const { users } = await auth('lookup', { idToken });
    const account = users?.[0];
    if (account?.localId !== id || typeof account.email !== 'string') throw new Error('Firebase did not return your Focus account.');
    if (version !== revision) throw new Error('Sign-in cancelled.');
    token = idToken;
    expires = now() + lifetime * 1000;
    user = { id, email: account.email, verified: account.emailVerified === true, secret };
    const saved = await writeVault(JSON.stringify(user)).catch(() => false);
    if (version !== revision) throw new Error('Sign-in cancelled.');
    persistent = saved;
    return status();
  }

  function initialize() {
    initialization ||= (async () => {
      const version = revision;
      const saved = await vault.read().catch(() => null);
      try {
        const record = JSON.parse(saved);
        if (version === revision && accountId.test(record?.id || '') && typeof record.email === 'string' && typeof record.secret === 'string') {
          user = record;
          persistent = true;
        }
      } catch { /* Local data is usable without a saved Firebase session. */ }
    })();
    return initialization;
  }

  async function credential(owner, fresh = false) {
    await initialize();
    if (!user || user.id !== owner) throw new Error('Sign in to the account that owns this Focus profile.');
    if (refresh) await refresh;
    if (user?.id !== owner) throw new Error('Sign in again to resume cloud sync.');
    if (!fresh && token && expires > now() + 60_000) return token;
    const version = revision;
    refresh = (async () => {
      const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: user.secret });
      try {
        const details = await call(tokenBase + key, { body, form: true });
        if (details.user_id !== owner) throw new Error('Firebase restored a different account.');
        await storeSession(details, version);
      } catch (error) {
        if (version === revision && ['TOKEN_EXPIRED', 'USER_DISABLED', 'USER_NOT_FOUND', 'INVALID_REFRESH_TOKEN'].includes(error.detail)) await signOut();
        throw error;
      } finally { refresh = null; }
    })();
    await refresh;
    return token;
  }

  async function signIn(email, password, create = false) {
    await initialize();
    if (user) throw new Error('Sign out before switching Firebase accounts.');
    const version = ++revision;
    const session = await auth(create ? 'signUp' : 'signInWithPassword', { email, password, returnSecureToken: true });
    const result = await storeSession(session, version);
    if (create && !result.account.verified) await verifyEmail().catch(() => {});
    return result;
  }

  async function signInWithGoogle(googleCredential, link = false) {
    await initialize();
    const owner = user?.id;
    if (Boolean(owner) !== link) throw new Error('Return to your Focus account and try Google sign-in again.');
    const postBody = new URLSearchParams({ providerId: 'google.com' });
    const { idToken: googleIdToken, accessToken } = googleCredential || {};
    if (typeof googleIdToken === 'string' && googleIdToken.length <= 8100 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(googleIdToken)) {
      postBody.set('id_token', googleIdToken);
    } else if (typeof accessToken === 'string' && /^[\w.-]{16,4096}$/.test(accessToken)) {
      postBody.set('access_token', accessToken);
    } else throw new Error('Google returned an invalid credential.');
    const idToken = owner ? await credential(owner) : undefined;
    const version = ++revision;
    const session = await auth('signInWithIdp', {
      requestUri: 'http://localhost', returnSecureToken: true,
      postBody: postBody.toString(),
      ...(idToken ? { idToken } : {})
    });
    if (session.needConfirmation || session.errorMessage === 'EMAIL_EXISTS') {
      throw new Error('This email already has a Focus account. Sign in with email, then choose Link Google in Cloud sync settings.');
    }
    if (owner && session.localId !== owner) throw new Error('Google did not link to this Focus account.');
    return storeSession(session, version);
  }

  async function verifyEmail() {
    await initialize();
    if (!user) throw new Error('Sign in first.');
    await auth('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: await credential(user.id) });
  }

  async function resetPassword(email) {
    try { await auth('sendOobCode', { requestType: 'PASSWORD_RESET', email }); }
    catch (error) { if (error.detail !== 'EMAIL_NOT_FOUND') throw error; }
  }

  async function signOut() {
    revision++;
    user = undefined;
    token = '';
    expires = 0;
    persistent = false;
    await writeVault(null);
    return status();
  }

  async function withOwner(owner, action) {
    const jwt = await credential(owner);
    if (!user?.verified) throw new Error('Verify your email before syncing data.');
    try { return await action(jwt); }
    catch (error) {
      if (error.status !== 401) throw error;
      return action(await credential(owner, true));
    }
  }

  async function pull(owner, cursor) {
    return withOwner(owner, async jwt => {
      const parent = database + '/users/' + owner;
      const structuredQuery = {
        from: [{ collectionId: 'changes' }],
        orderBy: [{ field: { fieldPath: 'recordedAt' }, direction: 'ASCENDING' },
          { field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        limit: pageSize
      };
      if (cursor) {
        const [date, id, rest] = cursor.split('|');
        if (rest !== undefined || !timestamp.test(date || '') || !rowId.test(id || '')) throw new Error('Invalid Firestore sync cursor.');
        structuredQuery.startAt = { before: false, values: [{ timestampValue: date }, { referenceValue: parent + '/changes/' + id }] };
      }
      const results = await call(docsBase + parent + ':runQuery', { body: { structuredQuery }, credential: jwt });
      if (!Array.isArray(results)) throw new Error('Firestore returned an invalid sync page.');
      const records = [];
      for (const item of results) {
        if (!item.document) continue;
        const { name, fields } = item.document;
        const id = name?.slice((parent + '/changes/').length);
        const date = fields?.recordedAt?.timestampValue;
        const payload = fields?.payload?.stringValue;
        if (!name?.startsWith(parent + '/changes/') || !rowId.test(id) || !timestamp.test(date) || typeof payload !== 'string') {
          throw new Error('Firestore returned an invalid sync record.');
        }
        records.push(payload);
        cursor = date + '|' + id;
      }
      return { cursor, records, more: records.length === pageSize };
    });
  }

  async function push(owner, id, payload) {
    if (!rowId.test(id) || typeof payload !== 'string' || new TextEncoder().encode(payload).length > 900_000) throw new Error('The Focus change is too large or invalid.');
    return withOwner(owner, async jwt => {
      const name = database + '/users/' + owner + '/changes/' + id;
      try {
        await call(docsBase + database + ':commit', { credential: jwt, body: { writes: [{
          update: { name, fields: { payload: { stringValue: payload } } }, currentDocument: { exists: false },
          updateTransforms: [{ fieldPath: 'recordedAt', setToServerValue: 'REQUEST_TIME' }]
        }] } });
      } catch (error) {
        if (!['ALREADY_EXISTS', 'FAILED_PRECONDITION', 'PERMISSION_DENIED'].includes(error.code)) throw error;
        const saved = await call(docsBase + name, { credential: jwt }).catch(() => null);
        if (saved?.fields?.payload?.stringValue !== payload) throw error;
      }
      return true;
    });
  }

  return { status: async () => { await initialize(); return status(); }, signIn, signInWithGoogle, signOut, resetPassword, verifyEmail,
    reloadAccount: async () => { await initialize(); if (user) await credential(user.id, true); return status(); }, pull, push };
}
