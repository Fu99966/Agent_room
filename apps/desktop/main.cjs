const { app, BrowserWindow, dialog } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

const START_PORT = Number(process.env.AIWS_PORT || 4300);
let child = null;
let win = null;
let roomPort = START_PORT;

function roomRoot() {
  if (app.isPackaged) return path.join(process.resourcesPath, 'room');
  return path.join(__dirname, '..', '..');
}

function nodeBin() {
  const bundled = process.platform === 'win32'
    ? path.join(process.resourcesPath, 'runtime', 'node.exe')
    : path.join(process.resourcesPath, 'runtime', 'bin', 'node');
  if (app.isPackaged && fs.existsSync(bundled)) return bundled;
  return process.env.AGENT_ROOM_NODE || 'node';
}

function probeRoom(port) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const req = http.get({
      hostname: '127.0.0.1',
      port,
      path: '/',
      headers: { accept: 'text/html' },
    }, (res) => {
      let body = '';
      const finish = () => done(Boolean(res.statusCode && res.statusCode < 500 && body.includes('AI 协作空间')));
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
        if (body.includes('AI 协作空间')) {
          res.destroy();
          done(true);
          return;
        }
        if (body.length > 20000) {
          res.destroy();
          finish();
        }
      });
      res.on('end', finish);
      res.on('close', finish);
      res.on('error', () => done(false));
    });
    req.on('error', () => done(false));
    req.setTimeout(1000, () => {
      req.destroy();
      done(false);
    });
  });
}

function portFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

async function choosePort(startPort) {
  if (await probeRoom(startPort)) return startPort;
  for (let port = startPort; port < startPort + 20; port++) {
    if (await portFree(port)) return port;
  }
  throw new Error('没有可用端口');
}

async function waitForRoom(port, tries = 60) {
  for (let i = 0; i < tries; i++) {
    if (await probeRoom(port)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('房间没有启动');
}

function stopRoom() {
  app.isQuiting = true;
  if (!child) return;
  const pid = child.pid;
  child = null;
  if (!pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    });
    return;
  }
  try { process.kill(pid, 'SIGTERM'); } catch { }
}

function startRoom(port) {
  const root = roomRoot();
  const data = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(data, { recursive: true });
  const log = fs.openSync(path.join(data, 'desktop.log'), 'a');
  child = spawn(nodeBin(), [path.join(root, 'cli.js'), '--no-open', '--port', String(port)], {
    cwd: root,
    env: {
      ...process.env,
      AIWS_DATA: data,
      AIWS_PORT: String(port),
    },
    stdio: ['ignore', log, log],
    windowsHide: true,
  });
  child.on('exit', (code) => {
    child = null;
    if (!app.isQuiting && code) {
      dialog.showErrorBox('Agent Room', '房间服务已停止。请重新打开 Agent Room。');
    }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 840,
    title: 'Agent Room',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadURL(`http://127.0.0.1:${roomPort}/`);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(async () => {
    try {
      roomPort = await choosePort(START_PORT);
      startRoom(roomPort);
      await waitForRoom(roomPort);
      createWindow();
    } catch (err) {
      stopRoom();
      dialog.showErrorBox('Agent Room', String(err.message || err));
      app.quit();
    }
  });

  app.on('before-quit', () => {
    stopRoom();
  });

  app.on('window-all-closed', () => {
    stopRoom();
    app.quit();
  });
}
