import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js';
import { browserPopupRedirectResolver, GoogleAuthProvider, initializeAuth, inMemoryPersistence, signInWithPopup, signOut }
  from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';

const choose = document.querySelector('#choose');
const cancel = document.querySelector('#cancel');
const status = document.querySelector('#status');
const config = new URLSearchParams(location.hash.slice(1));
history.replaceState(null, '', location.pathname);
const projectId = config.get('projectId') || '';
const apiKey = config.get('apiKey') || '';
let done = false;

async function deliver(result) {
  const reply = await fetch('result', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(result)
  });
  if (!reply.ok) throw new Error('The request expired. Start Google sign-in again in Focus.');
  done = true;
  choose.hidden = true;
  cancel.hidden = true;
  status.textContent = 'Return to Focus. You can close this browser tab.';
}

cancel.addEventListener('click', async () => {
  try { await deliver({ cancelled: true }); }
  catch { status.textContent = 'This request has ended. Return to Focus.'; }
});

if (/^[a-z][a-z0-9-]{5,29}$/.test(projectId) && /^AIza[\w-]{24,}$/.test(apiKey)) {
  const auth = initializeAuth(initializeApp({ projectId, apiKey, authDomain: projectId + '.firebaseapp.com' }), {
    persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver
  });
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  choose.disabled = false;
  choose.addEventListener('click', async () => {
    choose.disabled = true;
    status.textContent = 'Choose your account in the Google window.';
    try {
      let credential;
      try { credential = GoogleAuthProvider.credentialFromResult(await signInWithPopup(auth, provider)); }
      catch (error) {
        if (error.code !== 'auth/account-exists-with-different-credential') throw error;
        credential = GoogleAuthProvider.credentialFromError(error);
      }
      if (!done && credential?.idToken) await deliver({ idToken: credential.idToken });
      else if (!done && credential?.accessToken) await deliver({ accessToken: credential.accessToken });
      else if (!done) throw new Error('Google did not return an account. Try again.');
    } catch (error) {
      if (!done) status.textContent = ({
        'auth/popup-closed-by-user': 'The Google window was closed. You can try again or cancel.',
        'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for localhost and try again.',
        'auth/operation-not-allowed': 'Google sign-in is not enabled for this Focus project.',
        'auth/unauthorized-domain': 'Focus needs localhost in Firebase Authentication’s authorized domains.'
      })[error.code] || (error.code ? 'Google sign-in did not finish. Try again or return to Focus.' : error.message);
    } finally {
      if (auth.currentUser) await signOut(auth).catch(() => {});
      if (!done) choose.disabled = false;
    }
  });
} else {
  status.textContent = 'This request is missing its configuration. Start Google sign-in in Focus.';
}
