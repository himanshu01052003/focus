const { contextBridge, ipcRenderer } = require('electron');

async function call(command, ...args) {
  const reply = await ipcRenderer.invoke(command, ...args);
  if (reply.error) throw new Error(reply.error);
  return reply.value;
}

contextBridge.exposeInMainWorld('stillpoint', {
  platform: process.platform,
  credentials: () => call('credentials.status'),
  saveCredentials: patch => call('credentials.save', patch),
  listTodoist: () => call('todoist.list'),
  setTodoist: (id, done, requestId) => call('todoist.set', id, done, requestId),
  todoistSettings: () => call('todoist.settings'),
  webhook: payload => call('webhook.send', payload),
  saveReport: (name, contents) => call('reports.save', name, contents),
  notify: (title, message) => call('timer.notify', title, message),
  compact: enabled => call('window.compact', enabled),
  firebaseVault: {
    read: () => call('firebase.read'),
    write: value => call('firebase.write', value),
    clear: () => call('firebase.clear')
  },
  firebaseFetch: request => call('firebase.fetch', request),
  googleSignIn: {
    open: config => call('firebase.google.open', config),
    take: key => call('firebase.google.take', key),
    cancel: key => call('firebase.google.cancel', key)
  }
});
