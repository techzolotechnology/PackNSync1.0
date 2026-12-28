const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');
const { secureWebPreferences, allowedNavigation } = require('./security.cjs');

function protectWindow(win, indexPath) {
  const contents = win.webContents;
  const protect = (event,url) => {
    if (!allowedNavigation(url,indexPath)) event.preventDefault();
  };
  contents.on('will-navigate',protect);
  contents.on('will-redirect',protect);
  contents.setWindowOpenHandler(({url}) => allowedNavigation(url,indexPath)
    ? {action:'allow',overrideBrowserWindowOptions:{webPreferences:{...secureWebPreferences}}}
    : {action:'deny'});
  contents.on('did-create-window',child=>protectWindow(child,indexPath));
}

function createWindow() {
  Menu.setApplicationMenu(null);
  const indexPath = app.isPackaged
    ? path.join(process.resourcesPath, 'frontend-dist', 'index.html')
    : path.join(__dirname, '..', 'frontend', 'dist', 'index.html');

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#080c10',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {...secureWebPreferences}
  });
  protectWindow(win,indexPath);
  win.loadFile(indexPath);
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
