// Patch Bay for Windows — the app's own files in a Chromium window -------------
//
// The page stays the same static site that runs on GitHub Pages: this file adds
// the window around it and nothing to the synth. Every file is served from the
// app's own bundle over patchbay://app/, so the page has a stable, secure origin
// (localStorage keeps presets between runs), AudioWorklet loads its two worklets
// exactly as on the web, and the microphone is allowed only to that origin.
// Nothing listens on a port; the only network request the page itself makes is
// the visitor counter it makes on the web too.

'use strict';

const { app, BrowserWindow, Menu, protocol, session, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const APP_ROOT = path.join(__dirname, '..');
const APP_ORIGIN = 'patchbay://app';
const APP_URL = APP_ORIGIN + '/index.html';
const IS_SMOKE_TEST = process.argv.includes('--smoke-test');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

// Register the scheme before app is ready: standard, secure and fetchable, so
// the page is treated as a normal https-like origin by Web Audio, storage and
// the microphone, while it makes no socket of its own.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'patchbay',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      codeCache: true
    }
  }
]);

let mainWindow = null;
let smokeTimer = null;

function isAppUrl(url) {
  return typeof url === 'string' && (url === APP_ORIGIN || url.startsWith(APP_ORIGIN + '/'));
}

function resolveFile(requestUrl) {
  let url;
  try {
    url = new URL(requestUrl);
  } catch (e) {
    return null;
  }
  if (url.protocol !== 'patchbay:' || url.hostname !== 'app') return null;

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (e) {
    return null;
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html';

  // path.resolve keeps a '..' from climbing out of the bundle.
  const filePath = path.resolve(APP_ROOT, '.' + pathname);
  if (filePath !== APP_ROOT && !filePath.startsWith(APP_ROOT + path.sep)) return null;
  return filePath;
}

async function serveAppFile(request) {
  const filePath = resolveFile(request.url);
  const notFound = () => new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
  if (!filePath) return notFound();

  try {
    const data = await fs.readFile(filePath);
    const headers = {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': String(data.length),
      'Cache-Control': 'no-store'
    };
    return new Response(request.method === 'HEAD' ? null : data, { status: 200, headers });
  } catch (e) {
    return notFound();
  }
}

// The permissions the synth itself asks for: the microphone, the clipboard that
// links.html copies with, and the full-screen button. They are granted only to
// the app's own page, never to a page it was navigated to or opened in a frame.
function allowAppPermissions(ses) {
  const allowed = new Set([
    'media',
    'clipboard-read',
    'clipboard-write',
    'clipboard-sanitized-write',
    'fullscreen'
  ]);

  const fromApp = (webContents, value) => {
    if (isAppUrl(value)) return true;
    if (webContents && isAppUrl(webContents.getURL())) return true;
    return false;
  };

  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    if (!allowed.has(permission)) return false;
    const requestingUrl = details && details.requestingUrl;
    return fromApp(webContents, requestingOrigin) || fromApp(webContents, requestingUrl);
  });

  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (!allowed.has(permission)) return callback(false);
    const requestingUrl = details && details.requestingUrl;
    callback(fromApp(webContents, requestingUrl));
  });
}

// Exports from the page are ordinary downloads: keep Electron's save dialog,
// but open it on the file's own name in the user's Downloads folder.
function allowDownloads(ses) {
  ses.on('will-download', (event, item) => {
    const name = item.getFilename();
    item.setSaveDialogOptions({
      title: 'Save ' + name,
      defaultPath: path.join(app.getPath('downloads'), name)
    });
  });
}

function wireWindow(win) {
  // The app opens external links (the source, the promo page's links) in the
  // player's own browser. Anything under patchbay://app/ stays in the window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url) && !isAppUrl(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url).catch(() => {});
  });
}

function runSmokeTest(win) {
  const code = `(async () => {
    const report = {
      protocol: location.protocol,
      host: location.hostname,
      title: document.title,
      keys: !!document.getElementById('keys')
    };
    const scopes = [];
    try { scopes.push(new OfflineAudioContext(1, 128, 44100)); }
    catch (e) { report.offlineError = String(e); }
    try { scopes.push(new AudioContext()); }
    catch (e) { report.audioError = String(e); }
    let workletError = null;
    for (const ctx of scopes) {
      try {
        await ctx.audioWorklet.addModule('js/sample-recorder-worklet.js?v=14');
        report.worklet = true;
        break;
      } catch (e) {
        workletError = e;
      }
    }
    if (!report.worklet) {
      report.worklet = false;
      report.workletError = String(workletError);
    }
    try {
      localStorage.setItem('patchbay.smoke', '1');
      report.storage = localStorage.getItem('patchbay.smoke') === '1';
      localStorage.removeItem('patchbay.smoke');
    } catch (e) {
      report.storage = false;
      report.storageError = String(e);
    }
    return report;
  })()`;

  win.webContents.once('did-finish-load', async () => {
    if (smokeTimer) clearTimeout(smokeTimer);
    try {
      const report = await win.webContents.executeJavaScript(code, true);
      console.log('PATCH_BAY_SMOKE ' + JSON.stringify(report));
      app.exit(report.worklet && report.storage ? 0 : 1);
    } catch (e) {
      console.error('PATCH_BAY_SMOKE ' + String(e));
      app.exit(1);
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#0b0d12',
    title: 'Patch Bay',
    autoHideMenuBar: true,
    icon: path.join(APP_ROOT, 'favicon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  mainWindow.setMenu(null);
  wireWindow(mainWindow);

  mainWindow.once('ready-to-show', () => {
    if (!IS_SMOKE_TEST) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  mainWindow.webContents.once('did-fail-load', (event, code, description, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    if (IS_SMOKE_TEST) {
      if (smokeTimer) clearTimeout(smokeTimer);
      console.error('PATCH_BAY_SMOKE load failed: ' + code + ' ' + description + ' ' + validatedURL);
      app.exit(1);
    } else if (mainWindow) {
      mainWindow.show();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  if (IS_SMOKE_TEST) {
    smokeTimer = setTimeout(() => {
      console.error('PATCH_BAY_SMOKE timed out');
      app.exit(1);
    }, 30000);
    runSmokeTest(mainWindow);
  }

  mainWindow.loadURL(APP_URL).catch((e) => {
    if (IS_SMOKE_TEST) {
      if (smokeTimer) clearTimeout(smokeTimer);
      console.error('PATCH_BAY_SMOKE load URL failed: ' + String(e));
      app.exit(1);
    } else {
      console.error('Could not open Patch Bay: ' + String(e));
    }
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.stonky73.patchbay');
    Menu.setApplicationMenu(null);

    protocol.handle('patchbay', serveAppFile);

    const ses = session.defaultSession;
    // The inputs all ask for no spellcheck, so don't let Chromium fetch a
    // dictionary for the system language: the desktop app then talks to nothing
    // beyond the page's own visitor counter.
    ses.setSpellCheckerEnabled(false);
    allowAppPermissions(ses);
    allowDownloads(ses);

    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
