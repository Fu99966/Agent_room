const { app, BrowserWindow, dialog } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const PORT = Number(process.env.AIWS_PORT || 4300);
let child = null;
let win = null;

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

function waitForRoom(url, tries = 40) {
  return new Promise((resolve, reject) => {
    const attempt = (left) => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) resolve();
        else if (left <= 0) reject(new Error('房间没有启动'));
        else setTimeout(() => attempt(left - 1), 250);
      });
      req.on('error', () => {
        if (left <= 0) reject(new Error('房间没有启动'));
        else setTimeout(() => attempt(left - 1), 250);
      });
    };
    attempt(tries);
  });
}

function startRoom() {
  const root = roomRoot();
  const data = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(data, { recursive: true });
  const log = fs.openSync(path.join(data, 'desktop.log'), 'a');
  child = spawn(nodeBin(), [path.join(root, 'cli.js'), '--no-open', '--port', String(PORT)], {
    cwd: root,
    env: {
      ...process.env,
      AIWS_DATA: data,
      AIWS_PORT: String(PORT),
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
  win.loadURL(`http://127.0.0.1:${PORT}/`);
}

app.whenReady().then(async () => {
  try {
    startRoom();
    await waitForRoom(`http://127.0.0.1:${PORT}/`);
    createWindow();
  } catch (err) {
    dialog.showErrorBox('Agent Room', String(err.message || err));
    app.quit();
  }
});

app.on('window-all-closed', () => {
  app.isQuiting = true;
  if (child) child.kill();
  app.quit();
});
