(() => {
  const pending = new Map();
  let counter = 0;
  function call(method, ...args) {
    const id = String(++counter);
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try { window.FocusNative.send(id, method, JSON.stringify(args)); }
      catch (error) { pending.delete(id); reject(error); }
    });
  }
  window.focusAndroidReply = (id, result) => {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (result.error) request.reject(new Error(result.error));
    else request.resolve(result.value);
  };
  window.stillpoint = Object.freeze({
    platform: 'android',
    credentials: () => call('credentials.status'),
    saveCredentials: patch => call('credentials.save', patch),
    listTodoist: () => call('todoist.list'),
    setTodoist: (id, done, requestId) => call('todoist.set', id, done, requestId),
    todoistSettings: () => call('todoist.settings'),
    webhook: event => call('webhook', event),
    saveReport: (name, content) => call('reports.save', name, content),
    notify: (title, body, key) => call('timer.notify', title, body, key),
    updateAlarm: (...alarm) => call('timer.update', ...alarm),
    timerPrecision: () => call('timer.precision'),
    setTheme: dark => call('appearance', dark),
    background: () => call('back'),
    firebaseVault: Object.freeze({
      read: () => call('firebase.read'),
      write: value => call('firebase.write', value),
      clear: () => call('firebase.clear')
    }),
    firebaseFetch: request => call('firebase.fetch', request),
    googleSignIn: Object.freeze({
      open: config => call('firebase.google.open', config),
      take: key => call('firebase.google.take', key),
      cancel: key => call('firebase.google.cancel', key)
    })
  });
  document.documentElement.dataset.platform = 'android';
})();
