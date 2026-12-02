const { app, BrowserWindow, dialog, shell, session, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { startServer } = require('./server.cjs');
const { navigationGuard } = require('./navigation.cjs');
const { DEFAULT_SERVER, readSaved, writeSaved, localNameRules } = require('./studio-server.cjs');

let runtime;
const allowedNavigation = navigationGuard(() => runtime?.origin);
const studioServers = allowedNavigation.servers;

/** Marks the page as drawn under the title bar, then centres the window's buttons on its header (home and editor
 *  headers differ in height). The page's own header is the drag region. */
async function drawUnderTitleBar(win) {
  try {
    const middle = await win.webContents.executeJavaScript(`new Promise(done => {
      document.documentElement.dataset.aetherNativeWindow = "true";
      let tries = 0;
      const look = () => {
        const bar = document.querySelector("[data-aether-window-drag-region]");
        if (bar) { const box = bar.getBoundingClientRect(); return done(Math.round(box.top + box.height / 2)); }
        if (++tries > 50) return done(19);
        setTimeout(look, 100);
      };
      requestAnimationFrame(look);
    })`);
    if (!win.isDestroyed()) win.setWindowButtonPosition({ x: 16, y: Math.max(6, middle - 7) });
  } catch { /* the window still works with its buttons where they are */ }
}
if (process.env.AETHER_DESKTOP_TEST_PROFILE) app.setPath('userData', process.env.AETHER_DESKTOP_TEST_PROFILE);
// The Studio server this app works with: reachable by its Bonjour name, and allowed in the window (studio-server.cjs).
const savedServer = readSaved(app.getPath('userData'));
const nameRules = localNameRules([DEFAULT_SERVER, savedServer?.origin].filter(Boolean));
if (nameRules) app.commandLine.appendSwitch('host-resolver-rules', nameRules);
if (savedServer) studioServers.add(savedServer.origin);
/** Whether the server answers within a few seconds. */
async function serverAnswers(origin) {
  try { const reply = await Promise.race([net.fetch(origin + '/api/status'), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 3000))]); return reply.ok; }
  catch { return false; }
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({url}) => {
      if (url === 'about:blank' || (runtime && new URL(url).origin === runtime.origin) || studioServers.has(new URL(url).origin)) {
        return {action:'allow', overrideBrowserWindowOptions:{webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}}};
      }
      if (/^https:\/\//.test(url)) void shell.openExternal(url);
      return {action:'deny'};
    });
    contents.on('will-navigate', (event,url) => { if (!allowedNavigation(url)) event.preventDefault(); });
  });
  app.on('second-instance', () => { const win = BrowserWindow.getAllWindows()[0]; if (win) { win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    const resources = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');
    const serviceRoot = app.isPackaged ? path.join(resources, 'cad-service') : path.join(resources, 'build/desktop-service/cad-service');
    // A stable origin retains IndexedDB file grants and crash recovery between launches.
    const settingsFile = path.join(app.getPath('userData'), 'runtime-port.json');
    let port = 0;
    try { port = JSON.parse(await fs.readFile(settingsFile, 'utf8')).port; } catch {}
    runtime = await startServer({ root: path.join(resources, 'dist'), service: path.join(serviceRoot, process.platform === 'win32' ? 'cad-service.exe' : 'cad-service'), node: process.execPath, port });
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    await fs.writeFile(settingsFile, JSON.stringify({ port: Number(new URL(runtime.origin).port) }));
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => callback(contents.getURL().startsWith(runtime.origin + '/') && permission === 'fileSystem'));
    const iconPath = path.join(resources, 'assets/branding/aether-cad-icon.png');
    if (process.platform === 'darwin' && !app.isPackaged && app.dock) {
      try { app.dock.setIcon(iconPath); } catch {}
    }
    // macOS: the page draws under the title bar (Aether UI's native window, NexusUI's method): the header sits beside
    // the window's buttons and drags the window. Elsewhere the window keeps its ordinary title bar.
    const underTitleBar = process.platform === 'darwin' ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 13 }, backgroundColor: '#131416' } : {};
    const win = new BrowserWindow({ width: 1440, height: 960, minWidth: 900, minHeight: 600, title: 'Aether CAD', icon: app.isPackaged ? undefined : iconPath, ...underTitleBar, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    if (process.platform === 'darwin') win.webContents.on('dom-ready', () => { void drawUnderTitleBar(win); });
    // Same application, either place: on the server the window shows the server's CAD (as a browser does: its
    // sidebar, Drive files and sign-in); otherwise this computer's. It reopens where it was when it closed.
    // Only leaving a server for this computer (Work locally) is a choice to stay local; starting local because no
    // server answered is not.
    let shownOrigin = null;
    win.webContents.on('did-navigate', (_event, url) => {
      const origin = new URL(url).origin, userData = app.getPath('userData');
      if (studioServers.has(origin)) writeSaved(userData, { origin, connected: true });
      else if (origin === runtime.origin && shownOrigin && studioServers.has(shownOrigin)) { const saved = readSaved(userData); if (saved) writeSaved(userData, { ...saved, connected: false }); }
      shownOrigin = origin;
    });
    const local = runtime.origin + '/cad/';
    // A server that answers is used (the server it was last connected to, else the office server), unless the
    // person chose Work locally there last time.
    const server = savedServer?.origin ?? DEFAULT_SERVER;
    if (savedServer?.connected !== false && await serverAnswers(server)) { studioServers.add(new URL(server).origin); await win.loadURL(`${server}/cad/?local=${encodeURIComponent(local)}`); }
    else await win.loadURL(local);
  }).catch(error => { dialog.showErrorBox('Aether CAD could not start', error.message); app.quit(); });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => runtime?.close());
}
