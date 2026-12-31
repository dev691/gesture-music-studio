const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, net, protocol, session, systemPreferences } = require('electron');

const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const ALLOWED_PERMISSIONS = new Set([
  'media',
  'audioCapture',
  'videoCapture',
  'fullscreen'
]);

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

function isTrustedOrigin(originOrUrl) {
  if (!originOrUrl) return false;
  try {
    const parsed = new URL(originOrUrl);
    if (parsed.protocol === 'app:' && parsed.hostname === 'studio') return true;
    if (parsed.protocol === 'file:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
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

function registerAppProtocol() {
  protocol.handle('app', (request) => {
    const reqUrl = new URL(request.url);
    const relativePath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '') || 'index.html';
    const resolvedPath = path.resolve(DIST_DIR, relativePath);

    // Guard against path traversal outside dist/
    if (resolvedPath !== DIST_DIR && !resolvedPath.startsWith(`${DIST_DIR}${path.sep}`)) {
      return new Response('Forbidden', { status: 403 });
    }

    return net.fetch(pathToFileURL(resolvedPath).toString());
  });
}

function configureSecurityAndPermissions() {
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

  defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const csp = [
      "default-src 'self' app: data: blob:",
      "script-src 'self' app: 'wasm-unsafe-eval'",
      "style-src 'self' app: 'unsafe-inline'",
      "worker-src 'self' app: blob:",
      "connect-src 'self' app: http://localhost:* ws://localhost:* http://127.0.0.1:* ws://127.0.0.1:*",
      "media-src 'self' app: mediastream: blob:",
      "img-src 'self' app: data: blob:"
    ].join('; ');

    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp]
      }
    });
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
  if (devUrl && isTrustedOrigin(devUrl)) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadURL('app://studio/index.html');
  }

  return mainWindow;
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(async () => {
  registerAppProtocol();
  configureSecurityAndPermissions();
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
