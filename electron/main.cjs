const path = require('node:path');
const { app, BrowserWindow, session, systemPreferences } = require('electron');

const ALLOWED_PERMISSIONS = new Set([
  'media',
  'audioCapture',
  'videoCapture',
  'fullscreen'
]);

function isTrustedOrigin(originOrUrl) {
  if (!originOrUrl) return false;
  return (
    originOrUrl.startsWith('file://') ||
    originOrUrl.startsWith('http://localhost:') ||
    originOrUrl.startsWith('http://127.0.0.1:')
  );
}

async function ensureMacCameraPermission() {
  if (process.platform !== 'darwin') return;
  try {
    const status = systemPreferences.getMediaAccessStatus('camera');
    if (status === 'not-determined') {
      await systemPreferences.askForMediaAccess('camera');
    }
  } catch {
    // Ignore on platforms or environments where media access query is unavailable
  }
}

function configurePermissions() {
  const defaultSession = session.defaultSession;

  defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (!ALLOWED_PERMISSIONS.has(permission)) return false;
    return isTrustedOrigin(requestingOrigin);
  });

  defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL();
    if (ALLOWED_PERMISSIONS.has(permission) && isTrustedOrigin(url)) {
      callback(true);
      return;
    }
    callback(false);
  });
}

function createMainWindow() {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 620,
    backgroundColor: '#0a0c12',
    title: 'Gesture Music Studio',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedOrigin(targetUrl)) {
      event.preventDefault();
    }
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  return mainWindow;
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(async () => {
  configurePermissions();
  await ensureMacCameraPermission();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
