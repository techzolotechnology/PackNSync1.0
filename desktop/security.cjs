const path = require('node:path');
const { fileURLToPath } = require('node:url');

const secureWebPreferences = Object.freeze({
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInSubFrames: false,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
});

function allowedNavigation(value, indexPath) {
  try {
    const target = new URL(value);
    if (target.username || target.password) return false;
    if (target.href === 'about:blank') return true;
    if (target.protocol === 'https:') return true;
    if (target.protocol === 'blob:') {
      // Blob document-preview links are allowed only from secure origins or the app's local page.
      return target.origin.startsWith('https://') || target.origin === 'null' || target.origin === 'file://';
    }
    if (target.protocol !== 'file:') return false;
    const local = fileURLToPath(target);
    return path.resolve(local) === path.resolve(indexPath);
  } catch { return false; }
}
module.exports = { secureWebPreferences, allowedNavigation };
