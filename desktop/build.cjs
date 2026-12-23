module.exports = {
  appId: 'io.focusroom.desktop', productName: 'Focus', electronVersion: '45.6.1',
  directories: { app: 'app', output: 'releases' },
  npmRebuild: false,
  files: ['**/*', '!node_modules/**', '!ui/android-bridge.js', '!ui/android.css'],
  mac: { icon: '.build-cache/focus.icns', category: 'public.app-category.productivity', identity: null, artifactName: 'Focus-${version}-mac-${arch}.${ext}' },
  win: { target: 'zip', signAndEditExecutable: false, artifactName: 'Focus-${version}-Windows-${arch}.${ext}' },
  linux: { executableName: 'stillpoint', target: ['deb'], category: 'Utility', maintainer: 'Focus <focus@localhost>',
    icon: 'app/ui/assets/icon.png', artifactName: 'focus_${version}_${arch}.${ext}' },
  deb: { packageName: 'stillpoint', depends: [
    'libgtk-3-0t64 | libgtk-3-0', 'libnotify4', 'libnss3', 'libxss1', 'libxtst6',
    'xdg-utils', 'libatspi2.0-0t64 | libatspi2.0-0', 'libuuid1', 'libsecret-1-0',
    'libasound2t64 | libasound2'
  ] },
  publish: null
};
