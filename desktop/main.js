import { setTtsFetch } from '../lib/tts-network.js';
import { app, BrowserWindow, dialog, net, protocol, session } from 'electron';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const scheme = 'bookhere';
const origin = scheme + '://app';
protocol.registerSchemesAsPrivileged([{
  scheme,
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
}]);
app.setAppUserModelId('local.bookhere.reader');
const existingProfile = app.getPath('userData');
app.setName('此书');
app.setPath('userData', existingProfile);

let window;
let backend;
const launchDirectory = process.cwd();

function findWorkspace() {
  const portable = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath);
  const candidates = [
    process.env.BOOKHERE_LEGACY_ROOT, app.getAppPath(), launchDirectory,
    portable, path.dirname(portable), path.dirname(path.dirname(portable))
  ];
  return candidates.find(directory =>
    directory && existsSync(path.join(directory, 'start-windows.cmd')) && existsSync(path.join(directory, 'server.js'))
  );
}

async function configure() {
  const workspace = findWorkspace();
  const profile = app.getPath('userData');
  await mkdir(profile, { recursive: true });
  const profileEnv = path.join(profile, '.env');
  const workspaceEnv = workspace && path.join(workspace, '.env');
  const useWorkspaceEnv = workspaceEnv && !existsSync(profileEnv) && existsSync(workspaceEnv);
  const envFile = useWorkspaceEnv ? workspaceEnv : profileEnv;
  process.chdir(useWorkspaceEnv ? workspace : profile);
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  if (!process.env.BOOKHERE_DATA) {
    const data = path.join(profile, 'data');
    const previous = workspace && path.join(workspace, 'data');
    if (previous && existsSync(previous) && !existsSync(data)) {
      await cp(previous, data, { recursive: true, force: false });
    }
    process.env.BOOKHERE_DATA = data;
  }
}

function handleRequest(endpoint, secret, request) {
  const url = new URL(request.url);
  if (url.hostname !== 'app') return new Response(null, { status: 404 });
  return new Promise((resolve, reject) => {
    const headers = Object.fromEntries(request.headers);
    delete headers.origin;
    delete headers.host;
    headers['x-bookhere-desktop'] = secret;
    const transfer = http.request({
      socketPath: endpoint, path: url.pathname + url.search, method: request.method, headers,
      signal: request.signal, agent: false
    }, incoming => {
      const responseHeaders = new Headers();
      for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
        responseHeaders.append(incoming.rawHeaders[index], incoming.rawHeaders[index + 1]);
      }
      const hasBody = ![204, 205, 304].includes(incoming.statusCode) && request.method !== 'HEAD';
      if (!hasBody) incoming.resume();
      resolve(new Response(hasBody ? Readable.toWeb(incoming) : null, {
        status: incoming.statusCode, headers: responseHeaders
      }));
    });
    transfer.on('error', reject);
    if (request.body) pipeline(Readable.fromWeb(request.body), transfer).catch(reject);
    else transfer.end();
  });
}

function openWindow() {
  window = new BrowserWindow({
    width: 1230, height: 860, minWidth: 360, minHeight: 540, show: false,
    title: '此书', backgroundColor: '#f8f7f2', autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(origin + '/')) event.preventDefault();
  });
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => { window = null; });
  return window.loadURL(origin + '/');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(async () => {
    await configure();
    const secret = randomBytes(24).toString('hex');
    const endpoint = process.platform === 'win32'
      ? '\\\\.\\pipe\\bookhere-' + secret
      : path.join(os.tmpdir(), 'bookhere-' + secret + '.sock');
    process.env.BOOKHERE_SOCKET = endpoint;
    process.env.BOOKHERE_DESKTOP_SECRET = secret;
    setTtsFetch((url, options) => net.fetch(url, { ...options, credentials:'omit', bypassCustomProtocolHandlers:true }));
    ({ listener: backend } = await import('../server.js'));
    session.defaultSession.protocol.handle(scheme, request => handleRequest(endpoint, secret, request));
    await openWindow();
  }).catch(error => {
    dialog.showErrorBox('此书启动失败', error.message);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => backend?.close());
}

