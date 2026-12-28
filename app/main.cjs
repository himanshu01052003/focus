const { app, BrowserWindow, ipcMain, Notification, dialog, safeStorage, shell, session } = require('electron');
const { readFile, writeFile, rm, rename } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { credentials, todoist, webhook } = require('./integrations.cjs');

app.setName('Stillpoint');
if (process.platform === 'linux') app.setDesktopName('stillpoint.desktop');
const page = join(__dirname, 'ui', 'index.html');
const icon = join(__dirname, 'ui', 'assets', 'icon.png');
const pageURL = pathToFileURL(page).href;
const firebaseFile = () => join(app.getPath('userData'), 'firebase-session.enc');
const filePrefix = Buffer.from('focus-private-session-v1\n');
const { firebaseFetch } = require('./firebase-fetch.cjs');
const { createGoogleSignIn } = require('./google-signin.cjs');
const google = createGoogleSignIn(url => shell.openExternal(url));
const notifications = new Set();
let window;
let normalBounds;

function canEncrypt() {
  return safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
}

function handle(channel, callback) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (event.sender !== window?.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== pageURL) {
      return { error: 'This Focus operation is unavailable.' };
    }
    try { return { value: await callback(...args) }; }
    catch (error) { return { error: error.message || 'Focus could not complete this request.' }; }
  });
}

async function secureWrite(file, data) {
  const temp = file + '.' + randomUUID();
  try {
    await writeFile(temp, data, { flag: 'wx', mode: 0o600, flush: true });
    await rename(temp, file);
  } finally { await rm(temp, { force: true }); }
}

handle('firebase.read', async () => {
  try {
    const data = await readFile(firebaseFile());
    if (data.subarray(0, filePrefix.length).equals(filePrefix)) return data.subarray(filePrefix.length).toString();
    if (canEncrypt()) return safeStorage.decryptString(data);
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Focus could not unlock the saved Firebase sign-in.');
  }
  return null;
});
handle('firebase.write', async value => {
  if (typeof value !== 'string' || value.length > 16_384) throw new Error('Invalid Firebase session.');
  const data = canEncrypt() ? safeStorage.encryptString(value) : Buffer.concat([filePrefix, Buffer.from(value)]);
  await secureWrite(firebaseFile(), data);
  return true;
});
handle('firebase.clear', async () => { await rm(firebaseFile(), { force: true }); return true; });
handle('firebase.fetch', firebaseFetch);
handle('firebase.google.open', google.open);
handle('firebase.google.take', google.take);
handle('firebase.google.cancel', google.cancel);

const integrationFile = () => join(app.getPath('userData'), 'integrations.enc');
const connections = credentials({
  read: async () => canEncrypt() ? JSON.parse(safeStorage.decryptString(await readFile(integrationFile()))) : {},
  write: async value => {
    if (!canEncrypt()) return false;
    await secureWrite(integrationFile(), safeStorage.encryptString(JSON.stringify(value)));
    return true;
  }, canEncrypt
});
handle('credentials.status', connections.status);
handle('credentials.save', connections.save);
handle('todoist.list', () => todoist.list(connections.values().token));
handle('todoist.set', (id, done, requestId) => todoist.set(connections.values().token, id, done, requestId));
handle('todoist.settings', () => shell.openExternal('https://app.todoist.com/app/settings/integrations'));
handle('webhook.send', event => webhook(connections.values().webhook, event));
handle('reports.save', async (name, contents) => {
  if (typeof contents !== 'string' || typeof name !== 'string' || !/^focus-history-\d{4}-\d{2}-\d{2}\.csv$/.test(name)) {
    throw new Error('Invalid focus report.');
  }
  const result = await dialog.showSaveDialog(window, { title: 'Export focus history', defaultPath: name,
    filters: [{ name: 'CSV files', extensions: ['csv'] }] });
  if (result.canceled) return false;
  await writeFile(result.filePath, '\uFEFF' + contents, 'utf8');
  return true;
});
handle('timer.notify', (title, body) => {
  if (!Notification.isSupported()) return false;
  const notification = new Notification({ title, body, icon, silent: true });
  notifications.add(notification);
  notification.once('close', () => notifications.delete(notification));
  notification.once('click', () => { window?.show(); window?.focus(); });
  notification.show();
  setTimeout(() => notifications.delete(notification), 60_000).unref();
  return true;
});
handle('window.compact', enabled => {
  if (enabled) {
    normalBounds = window.getBounds();
    if (window.isMaximized()) window.unmaximize();
    window.setMinimumSize(320, 380);
    window.setSize(370, 445);
  } else {
    window.setMinimumSize(470, 550);
    if (normalBounds) window.setBounds(normalBounds);
  }
  window.setAlwaysOnTop(Boolean(enabled));
  return Boolean(enabled);
});

function createWindow() {
  window = new BrowserWindow({ title: 'Focus', icon, width: 1310, height: 895, minWidth: 470, minHeight: 550,
    backgroundColor: '#f8f6fd', autoHideMenuBar: true, show: false,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.once('ready-to-show', () => window?.show());
  window.once('closed', () => { window = undefined; });
  window.loadFile(page);
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => { window?.show(); window?.focus(); });
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    await connections.restore();
    createWindow();
  });
  app.on('activate', () => { if (!window) createWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
} else app.quit();
