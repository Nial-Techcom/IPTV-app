const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.platform === 'linux') app.commandLine.appendSwitch('no-sandbox');

function create() {
  Menu.setApplicationMenu(null);
  const w = new BrowserWindow({
    width: 1280,
    height: 720,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      // Pas de CORS ni de blocage http/https : les flux IPTV fonctionnent directement
      webSecurity: false,
      allowRunningInsecureContent: true,
      contextIsolation: true
    }
  });
  w.loadFile(path.join(__dirname, 'index.html'));
  w.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && i.key === 'F11') w.setFullScreen(!w.isFullScreen());
  });
}

app.whenReady().then(create);
app.on('window-all-closed', () => app.quit());
