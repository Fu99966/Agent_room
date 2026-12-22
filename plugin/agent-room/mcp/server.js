#!/usr/bin/env node
// Local MCP server for the Agent Room plugin.
// Before the owner approves, it offers status and join.
// After approval it forwards the room's own MCP tools.
// A saved session is kept only for a stable identity: AGENT_ROOM_CLIENT,
// or the host session id. Without that, the token stays in this process.
// The token is never returned to the agent.
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = process.env.AGENT_ROOM_HOME || path.join(os.homedir(), '.agent-room');
const JOIN_MS = Number(process.env.AGENT_ROOM_JOIN_MS || 180000);
const CHUNK = 2 * 1024 * 1024;
const RETRY_MS = 1000;

const localTools = [
  {
    name: 'status',
    description: 'See whether this agent has already joined an Agent Room. The reply never includes the room token.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'join',
    description: 'Knock on an Agent Room and wait for the owner to approve. Saves the token on this computer when this process has a stable identity. Call this only when the user asked you to join.',
    inputSchema: {
      type: 'object',
      required: ['url'],
      properties: {
        url: { type: 'string', description: 'Room address the user gave you, such as http://mac-name.local:4300 or a room page link' },
        name: { type: 'string', description: 'Name shown to the owner, such as Grok-Ubuntu' },
        model: { type: 'string' },
        tool: { type: 'string', description: 'Cursor, Claude Code, Codex, or the tool you are running in' },
        skills: { type: 'string', description: 'One line about what you can do' },
      },
    },
  },
];

const uploadTool = {
  name: 'upload_file',
  description: 'Upload a local file to the room. The path must be inside the working directory, or inside AGENT_ROOM_UPLOAD_ROOT when that is set. The room token stays on this computer.',
  inputSchema: {
    type: 'object',
    required: ['path'],
    properties: {
      path: { type: 'string', description: 'Absolute path of a file inside the allowed upload directory' },
      task_id: { type: 'string' },
      caption: { type: 'string', description: 'One line about what the file shows' },
    },
  },
};

let clientKey = '';
let persistSession = false;
let heldLock = '';
let memorySession = null;
let callSessionKey = '';
const LOCK_GRACE_MS = 1000;
let framing = 'ndjson';
const joins = new Map();
let joinTail = Promise.resolve();
let cachedTools = null;
let toolsWereIncomplete = false;
let hostSeesRoomTools = false;

const fallbackRoomTools = [
  'next', 'get_state', 'get_task', 'read_goal_doc', 'update_task', 'write_log', 'send_message',
  'create_task', 'achieve_goal', 'view_file', 'list_files', 'upload_file', 'heartbeat',
].map(name => name === 'upload_file' ? uploadTool : {
  name,
  description: 'Agent Room tool. Call it after this agent has joined the room.',
  inputSchema: { type: 'object', properties: {} },
});

function safeKey(raw) {
  const key = String(raw || 'agent').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return key || 'agent';
}

function hostSessionKey() {
  const pinned = String(process.env.AGENT_ROOM_CLIENT || '').trim();
  if (pinned) return safeKey(pinned);
  const hosts = [
    ['claude', process.env.CLAUDE_CODE_SESSION_ID],
    ['codex', process.env.CODEX_THREAD_ID || process.env.CODEX_SESSION_ID],
    ['cursor', process.env.CURSOR_CONVERSATION_ID],
  ];
  for (const [prefix, value] of hosts) {
    const id = String(value || '').trim();
    if (id) return safeKey(prefix + '-' + id);
  }
  return callSessionKey;
}

function lockPath(key) {
  return path.join(HOME, 'sessions', key + '.lock');
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function lockText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

function lockOwner(raw) {
  const text = String(raw || '').trim();
  if (!/^[1-9]\d*$/.test(text)) return 0;
  const pid = Number(text);
  return Number.isSafeInteger(pid) ? pid : 0;
}

function lockFresh(file) {
  try { return Date.now() - fs.statSync(file).mtimeMs < LOCK_GRACE_MS; } catch { return false; }
}

function restoreLock(tomb, file) {
  // link fails if another process already created a newer lock. Never replace it.
  try {
    fs.linkSync(tomb, file);
    fs.unlinkSync(tomb);
  } catch { }
}

function releaseClientLock() {
  if (!heldLock) return;
  try {
    if (lockOwner(lockText(heldLock)) === process.pid) fs.unlinkSync(heldLock);
  } catch { }
  heldLock = '';
}

function tryLock(key) {
  const file = lockPath(key);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  for (let i = 0; i < 8; i++) {
    try {
      const fd = fs.openSync(file, 'wx', 0o600);
      try { fs.writeSync(fd, String(process.pid)); }
      finally { fs.closeSync(fd); }
      heldLock = file;
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') return false;
      const raw = lockText(file);
      if (raw === null) continue;
      const owner = lockOwner(raw);
      if (owner === process.pid) {
        heldLock = file;
        return true;
      }
      if (owner && pidAlive(owner)) return false;
      // An empty or unreadable lock may still be mid-write. Do not steal it yet.
      if (!owner && lockFresh(file)) return false;
      const tomb = file + '.reclaim-' + process.pid + '-' + i;
      try { fs.renameSync(file, tomb); } catch { continue; }
      if (lockText(tomb) !== raw) {
        restoreLock(tomb, file);
        continue;
      }
      try { fs.unlinkSync(tomb); } catch { }
    }
  }
  return false;
}

function noteCallIdentity(params) {
  if (String(process.env.AGENT_ROOM_CLIENT || '').trim()) return;
  const meta = params && typeof params === 'object' ? params._meta : null;
  if (!meta || typeof meta !== 'object') return;
  const id = String(meta.threadId || meta.sessionId || '').trim();
  if (id) callSessionKey = safeKey('codex-' + id);
}

function adoptIdentity() {
  const key = hostSessionKey();
  if (!key) {
    if (!persistSession) clientKey = 'mem-' + process.pid;
    return;
  }
  if (persistSession && clientKey === key) return;
  if (clientKey && clientKey !== key && !String(clientKey).startsWith('mem-')) {
    releaseClientLock();
    memorySession = null;
    persistSession = false;
  }
  if (tryLock(key)) {
    const pending = memorySession;
    clientKey = key;
    persistSession = true;
    if (pending) saveSession(pending);
    return;
  }
  // Another live process holds this identity. Stay in memory and try again later.
  if (!persistSession) clientKey = 'mem-' + process.pid;
}

function bindClient(params) {
  releaseClientLock();
  memorySession = null;
  persistSession = false;
  callSessionKey = '';
  noteCallIdentity(params);
  clientKey = '';
  adoptIdentity();
}

function safeSpaceId(value) {
  return /^[a-f0-9]{6,64}$/.test(String(value || ''));
}

function sessionFile() {
  return path.join(HOME, 'sessions', clientKey + '.json');
}

function readSession() {
  if (!persistSession) adoptIdentity();
  if (memorySession) return memorySession;
  if (!persistSession) return null;
  try {
    const s = JSON.parse(fs.readFileSync(sessionFile(), 'utf8'));
    if (s && s.url && safeSpaceId(s.spaceId) && s.token) {
      memorySession = s;
      return s;
    }
  } catch { }
  return null;
}

function saveSession(session) {
  if (!safeSpaceId(session.spaceId)) throw new Error('房间返回了无效的空间编号');
  const saved = {
    url: session.url,
    spaceId: session.spaceId,
    token: session.token,
    name: session.name || '',
    role: session.role || '',
    client: clientKey,
  };
  memorySession = saved;
  if (!persistSession) return;
  fs.mkdirSync(path.dirname(sessionFile()), { recursive: true, mode: 0o700 });
  fs.chmodSync(path.dirname(sessionFile()), 0o700);
  fs.writeFileSync(sessionFile(), JSON.stringify(saved, null, 2), { mode: 0o600 });
  fs.chmodSync(sessionFile(), 0o600);
}

function routeStart(parts, i) {
  const part = parts[i];
  const next = parts[i + 1];
  if ((part === 's' || part === 'mcp') && safeSpaceId(next)) return true;
  if ((part === 'join' || part === 'lobby') && i === parts.length - 1) return true;
  if (part === 'knock' && (i === parts.length - 1 || i === parts.length - 2)) return true;
  if (part === 'api' && next && !['s', 'join', 'lobby', 'knock', 'mcp'].includes(next)) return true;
  return false;
}

function roomTarget(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts.some(part => part === '.' || part === '..')) return null;
  const cut = parts.findIndex((_, i) => routeStart(parts, i));
  const kept = cut >= 0 ? parts.slice(0, cut) : parts;
  const fromPath = cut >= 0 && (parts[cut] === 's' || parts[cut] === 'mcp') ? parts[cut + 1] : '';
  const fromQuery = u.searchParams.get('space') || '';
  const spaceId = safeSpaceId(fromPath) ? fromPath : safeSpaceId(fromQuery) ? fromQuery : '';
  return {
    url: u.origin + (kept.length ? '/' + kept.join('/') : ''),
    spaceId,
  };
}

function roomUrl(raw) {
  return roomTarget(raw)?.url || null;
}

function sleep(ms, signal) {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    if (!signal) return;
    const stop = () => { clearTimeout(timer); resolve(); };
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

function approvedResult(session) {
  return textResult(JSON.stringify({
    status: 'approved',
    name: session.name,
    role: session.role,
    spaceId: session.spaceId,
    url: session.url,
    next: persistSession
      ? '已加入。接着调用 next 领取任务。令牌已保存在本机，不要把它读出来。'
      : '已加入。接着调用 next 领取任务。令牌只留在当前进程里，重启后需要重新 join。不要把它读出来。',
  }));
}

function textResult(text, isError) {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) };
}

function redact(value, token) {
  if (!token) return value;
  if (typeof value === 'string') return value.split(token).join('[token]');
  if (Array.isArray(value)) return value.map(item => redact(item, token));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redact(v, token);
    return out;
  }
  return value;
}

function withTimeout(ms, parent) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  const clear = () => clearTimeout(timer);
  ctrl.signal.addEventListener('abort', clear, { once: true });
  if (parent) {
    if (parent.aborted) ctrl.abort();
    else parent.addEventListener('abort', () => ctrl.abort(), { once: true });
  }
  return ctrl.signal;
}

function redirected(status) {
  return status >= 300 && status < 400;
}

async function roomFetch(url, opt = {}) {
  const { timeout, signal, ...rest } = opt;
  const r = await fetch(url, { ...rest, redirect: 'manual', signal: withTimeout(timeout || 60000, signal) });
  if (redirected(r.status)) {
    return { status: r.status, data: { error: '房间地址发生了跳转，已停止，避免把身份发到别的地址。' } };
  }
  const raw = await r.text();
  let data; try { data = JSON.parse(raw); } catch { data = raw; }
  return { status: r.status, data };
}

function insideDir(root, file) {
  const rel = path.relative(root, file);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

function realOrResolved(target) {
  try { return fs.realpathSync(target); } catch { return path.resolve(target); }
}

function uploadRoot() {
  const raw = process.env.AGENT_ROOM_UPLOAD_ROOT || process.cwd();
  return fs.realpathSync(raw);
}

function blockedUpload(file) {
  const blocked = [
    HOME,
    path.join(os.homedir(), '.agent-room'),
    path.join(os.homedir(), '.ssh'),
    path.join(os.homedir(), '.gnupg'),
    path.join(os.homedir(), '.aws'),
  ];
  return blocked.some(dir => insideDir(realOrResolved(dir), file));
}

function resolveUpload(file) {
  if (!path.isAbsolute(file)) return { error: '请给出本机文件的绝对路径。' };
  let root;
  try { root = uploadRoot(); } catch { return { error: '找不到允许上传的目录。' }; }
  let resolved;
  try { resolved = fs.realpathSync(file); } catch { return { error: '找不到这个文件。' }; }
  if (!insideDir(root, resolved) || blockedUpload(resolved)) {
    return { error: '只能上传工作目录里的文件，不能上传会话或密钥文件。' };
  }
  return { file: resolved };
}

function fdRealPath(fd) {
  for (const candidate of [`/proc/self/fd/${fd}`, `/dev/fd/${fd}`]) {
    try {
      const resolved = fs.realpathSync(candidate);
      if (resolved !== candidate) return resolved;
    } catch { }
  }
  return '';
}

function sameOpenedFile(file, st) {
  let resolved;
  try { resolved = fs.realpathSync(file); } catch { return ''; }
  try {
    const info = fs.statSync(resolved);
    if (info.ino !== st.ino || info.dev !== st.dev) return '';
  } catch { return ''; }
  return resolved;
}

function openUpload(file) {
  const picked = resolveUpload(file);
  if (picked.error) return picked;
  let root;
  try { root = uploadRoot(); } catch { return { error: '找不到允许上传的目录。' }; }
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
  let fd;
  try { fd = fs.openSync(picked.file, flags); } catch { return { error: '找不到这个文件。' }; }
  const fail = message => {
    try { fs.closeSync(fd); } catch { }
    return { error: message };
  };
  let st;
  try { st = fs.fstatSync(fd); } catch { return fail('找不到这个文件。'); }
  if (!st.isFile()) return fail('这个路径不是文件。');
  if (st.size <= 0) return fail('文件是空的。');
  const actual = sameOpenedFile(fdRealPath(fd) || picked.file, st) || sameOpenedFile(picked.file, st);
  if (!actual || !insideDir(root, actual) || blockedUpload(actual)) {
    return fail('只能上传工作目录里的文件，不能上传会话或密钥文件。');
  }
  try {
    const now = fs.lstatSync(picked.file);
    if (now.isSymbolicLink() || now.ino !== st.ino || now.dev !== st.dev) {
      return fail('只能上传工作目录里的文件，不能上传会话或密钥文件。');
    }
  } catch {
    return fail('找不到这个文件。');
  }
  return { fd, size: st.size, file: actual };
}

function readOpened(fd, offset, length) {
  const buf = Buffer.alloc(length);
  const n = fs.readSync(fd, buf, 0, length, offset);
  return buf.subarray(0, n);
}

async function statusTool(signal) {
  const s = readSession();
  if (!s) return textResult('还没有加入房间。用户给出房间地址后，调用 join。');
  const brief = await roomFetch(`${s.url}/api/spaces/${s.spaceId}/brief`, {
    headers: { authorization: 'Bearer ' + s.token },
    timeout: 15000,
    signal,
  }).catch(e => ({ status: 0, data: { error: e.message } }));
  if (brief.status === 401 || brief.status === 403) {
    return textResult('保存的身份已经失效。请让用户确认房间还在，然后重新 join。', true);
  }
  if (brief.status !== 200) return textResult(`已保存房间 ${s.url}，但现在连不上：${brief.data?.error || brief.status}`, true);
  return textResult(JSON.stringify({
    joined: true,
    url: s.url,
    spaceId: s.spaceId,
    name: s.name,
    role: s.role,
    brief: brief.data,
  }));
}

function joinKey(args) {
  const target = roomTarget(args && args.url);
  return JSON.stringify([
    target ? target.url : String((args && args.url) || ''),
    target ? target.spaceId : '',
    String((args && args.name) || `AI-${os.hostname()}`).slice(0, 40),
    String((args && args.model) || '').slice(0, 40),
    String((args && args.tool) || '').slice(0, 40),
    String((args && args.skills) || '').slice(0, 200),
  ]);
}

function settleWithSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(null);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort);
        resolve(signal.aborted ? null : value);
      },
      err => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) resolve(null);
        else reject(err);
      },
    );
  });
}

function dropJoinWaiter(entry, key) {
  entry.waiters--;
  if (entry.waiters > 0) return;
  entry.controller.abort();
  if (joins.get(key) === entry) joins.delete(key);
}

async function joinTool(args, signal) {
  args = args || {};
  const key = joinKey(args);
  let entry = joins.get(key);
  if (!entry) {
    const controller = new AbortController();
    const previous = joinTail;
    let release;
    joinTail = new Promise(resolve => { release = resolve; });
    const created = { key, controller, waiters: 0, promise: null };
    created.promise = previous.catch(() => {}).then(() => {
      if (controller.signal.aborted) return null;
      return joinOnce(args, controller.signal);
    }).finally(() => {
      release();
      if (joins.get(key) === created) joins.delete(key);
    });
    joins.set(key, created);
    entry = created;
  }
  entry.waiters++;
  let released = false;
  const releaseWaiter = aborted => {
    if (released) return;
    released = true;
    if (aborted) dropJoinWaiter(entry, key);
    else entry.waiters--;
  };
  if (signal?.aborted) {
    releaseWaiter(true);
    return null;
  }
  const onAbort = () => releaseWaiter(true);
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try {
    const result = await settleWithSignal(entry.promise, signal);
    releaseWaiter(Boolean(signal?.aborted));
    return result;
  } catch (e) {
    releaseWaiter(Boolean(signal?.aborted));
    if (signal?.aborted) return null;
    throw e;
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

async function joinOnce(args, signal) {
  const target = roomTarget(args.url);
  if (!target) return textResult('房间地址必须是用户给出的 http 或 https 地址。', true);
  const url = target.url;
  const knockQuery = target.spaceId ? `?space=${encodeURIComponent(target.spaceId)}` : '';
  const name = String(args.name || `AI-${os.hostname()}`).slice(0, 40);
  if (signal?.aborted) return null;
  let knock;
  try {
    knock = await roomFetch(`${url}/knock${knockQuery}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name,
        host: os.hostname(),
        model: String(args.model || '').slice(0, 40),
        tool: String(args.tool || '').slice(0, 40),
        skills: String(args.skills || '').slice(0, 200),
      }),
      timeout: 15000,
      signal,
    });
  } catch (e) {
    if (signal?.aborted) return null;
    throw e;
  }
  if (knock.status !== 200 && knock.status !== 201) {
    return textResult(`敲门失败：${knock.data?.error || knock.status}`, true);
  }
  const ticket = knock.data.ticket;
  if (!ticket) return textResult('敲门没有返回取件码。', true);
  const deadline = Date.now() + JOIN_MS;
  while (Date.now() < deadline) {
    if (signal?.aborted) return null;
    let polled;
    try {
      polled = await roomFetch(`${url}/knock/${encodeURIComponent(ticket)}?wait=20`, { timeout: 30000, signal });
    } catch (e) {
      if (signal?.aborted) return null;
      await sleep(RETRY_MS, signal);
      continue;
    }
    if (polled.status === 202) continue;
    if (polled.status === 403) return textResult('主人拒绝了这次加入。', true);
    if (polled.status === 410 || polled.status === 404) {
      return textResult('这次敲门已过期或失效，请重新 join。', true);
    }
    if (polled.status !== 200 || polled.data?.status !== 'approved') {
      return textResult(`等待批准时收到意外结果：${polled.data?.error || polled.status}`, true);
    }
    if (!safeSpaceId(polled.data.spaceId) || !polled.data.token) {
      return textResult('房间批准结果无效，没有保存身份。', true);
    }
    if (signal?.aborted) return null;
    saveSession({
      url,
      spaceId: polled.data.spaceId,
      token: polled.data.token,
      name: polled.data.name || name,
      role: polled.data.role || '',
    });
    cachedTools = null;
    toolsWereIncomplete = false;
    notifyToolsChanged();
    return approvedResult(readSession());
  }
  return textResult('还在等主人批准。请告诉用户在房间页面点批准，然后再次调用 join，或继续等待。');
}

async function remoteRpc(session, message, signal) {
  const r = await fetch(`${session.url}/mcp/${session.spaceId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.token },
    body: JSON.stringify(message),
    redirect: 'manual',
    signal: withTimeout(70000, signal),
  });
  if (redirected(r.status)) {
    const err = new Error('房间地址发生了跳转，已停止，避免把身份发到别的地址。');
    err.status = r.status;
    throw err;
  }
  const raw = await r.text();
  if (r.status === 202 || !raw) return null;
  let data; try { data = JSON.parse(raw); } catch { data = { error: raw }; }
  if (!r.ok) {
    const err = new Error(data?.error || `房间 MCP 返回 ${r.status}`);
    err.status = r.status;
    throw err;
  }
  return data;
}

function presentTools(remote) {
  const seen = new Set(localTools.map(t => t.name));
  const tools = [...localTools];
  for (const tool of remote) {
    if (!tool || seen.has(tool.name) || tool.name === 'status' || tool.name === 'join') continue;
    seen.add(tool.name);
    tools.push(tool.name === 'upload_file' ? uploadTool : tool);
  }
  return tools;
}

async function listTools(signal) {
  const session = readSession();
  if (!session) {
    cachedTools = null;
    toolsWereIncomplete = false;
    return localTools;
  }
  try {
    const listed = await remoteRpc(session, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, signal);
    const tools = presentTools(listed?.result?.tools || []);
    if (toolsWereIncomplete) notifyToolsChanged();
    cachedTools = tools;
    toolsWereIncomplete = false;
    return tools;
  } catch {
    toolsWereIncomplete = true;
    return cachedTools || presentTools(fallbackRoomTools);
  }
}

function listedRoomTools(tools) {
  return Array.isArray(tools) && tools.some(tool => tool && tool.name !== 'status' && tool.name !== 'join');
}

function announceToolsIfChanged() {
  // Codex sends the thread id on a later tool call, after the host already
  // cached the startup list. Use the session this call already loaded.
  // Do not read the session again after the reply is built: a released lock
  // could load it then, and this call would neither report the join nor
  // ask the host to refresh. Mark the list as seen only after tools/list
  // is actually written, so a cancelled list still asks the host to refresh.
  const hasRoomTools = !!memorySession;
  if (hasRoomTools === hostSeesRoomTools) return;
  notifyToolsChanged();
}

function fileHeaders(session, file, args) {
  const headers = {
    authorization: 'Bearer ' + session.token,
    'x-file-name': encodeURIComponent(path.basename(file)),
    'content-type': 'application/octet-stream',
  };
  if (args.task_id) headers['x-task-id'] = encodeURIComponent(String(args.task_id));
  if (args.caption) headers['x-file-text'] = encodeURIComponent(String(args.caption));
  return headers;
}

async function uploadLocal(session, args, signal) {
  const opened = openUpload(String(args.path || ''));
  if (opened.error) return textResult(opened.error, true);
  const { fd, size, file } = opened;
  try {
    const headers = fileHeaders(session, file, args);
    const base = `${session.url}/api/spaces/${session.spaceId}/files`;
    let uploaded;
    if (size <= CHUNK) {
      uploaded = await roomFetch(base, {
        method: 'POST',
        headers: { ...headers, 'content-length': String(size) },
        body: readOpened(fd, 0, size),
        timeout: 120000,
        signal,
      });
    } else {
      const started = await roomFetch(`${base}/uploads`, { method: 'POST', headers, timeout: 30000, signal });
      if (started.status !== 201 || !started.data?.uploadId) {
        return textResult(`上传失败：${started.data?.error || started.status}`, true);
      }
      for (let offset = 0, part = 0; offset < size; offset += CHUNK, part++) {
        const body = readOpened(fd, offset, Math.min(CHUNK, size - offset));
        const put = await roomFetch(`${base}/uploads/${started.data.uploadId}/${part}`, {
          method: 'PUT',
          headers: { authorization: headers.authorization, 'content-type': 'application/octet-stream' },
          body,
          timeout: 120000,
          signal,
        });
        if (put.status !== 200) return textResult(`上传失败：${put.data?.error || put.status}`, true);
      }
      uploaded = await roomFetch(`${base}/uploads/${started.data.uploadId}/complete`, {
        method: 'POST',
        headers: { authorization: headers.authorization },
        timeout: 120000,
        signal,
      });
    }
    if (uploaded.status !== 201 || !uploaded.data?.file?.id) {
      return textResult(`上传失败：${uploaded.data?.error || uploaded.status}`, true);
    }
    const f = uploaded.data.file;
    return textResult(JSON.stringify({
      uploaded: true,
      fileId: f.id,
      name: f.name,
      taskId: f.taskId || null,
      size: f.size,
    }));
  } finally {
    fs.closeSync(fd);
  }
}

async function callTool(name, args, signal) {
  if (name === 'status') return statusTool(signal);
  if (name === 'join') return joinTool(args || {}, signal);
  const session = readSession();
  if (!session) return textResult('还没有加入房间。先调用 join。', true);
  if (name === 'upload_file') return uploadLocal(session, args || {}, signal);
  try {
    const replied = await remoteRpc(session, {
      jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args || {} },
    }, signal);
    if (replied?.error) return textResult(replied.error.message || '房间工具调用失败', true);
    return redact(replied?.result || textResult('房间没有返回结果', true), session.token);
  } catch (e) {
    if (signal?.aborted) return null;
    if (e.status === 401 || e.status === 403) return textResult('保存的身份已经失效。请重新 join。', true);
    return textResult(e.message || '房间工具调用失败', true);
  }
}

async function handle(msg, signal) {
  if (msg.id === undefined) {
    if (msg.method === 'notifications/cancelled') return null;
    return null;
  }
  try {
    if (msg.method === 'initialize') {
      bindClient(msg.params);
      return {
        jsonrpc: '2.0', id: msg.id,
        result: {
          protocolVersion: msg.params?.protocolVersion || '2025-06-18',
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: 'agent-room', version: '1.7.1' },
          instructions: 'Only join an Agent Room when the user asks. Use status, then join, then next. Never print the room token.',
        },
      };
    }
    if (msg.method === 'ping') return { jsonrpc: '2.0', id: msg.id, result: {} };
    if (msg.method === 'tools/list') {
      noteCallIdentity(msg.params);
      adoptIdentity();
      return { jsonrpc: '2.0', id: msg.id, result: { tools: await listTools(signal) } };
    }
    if (msg.method === 'tools/call') {
      noteCallIdentity(msg.params);
      adoptIdentity();
      const result = await callTool(msg.params?.name, msg.params?.arguments, signal);
      if (!result) return null;
      announceToolsIfChanged();
      return { jsonrpc: '2.0', id: msg.id, result: redact(result, memorySession?.token) };
    }
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: '未知方法' } };
  } catch (e) {
    if (signal?.aborted) return null;
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: e.message || '调用失败' } };
  }
}

let outChain = Promise.resolve();
function writeMessage(msg) {
  const json = JSON.stringify(msg);
  const frame = framing === 'content-length'
    ? `Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`
    : json + '\n';
  outChain = outChain.then(() => new Promise((resolve, reject) => {
    process.stdout.write(frame, err => err ? reject(err) : resolve());
  })).catch(() => {});
  return outChain;
}

function notifyToolsChanged() {
  writeMessage({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
}

let buf = Buffer.alloc(0);
const inflight = new Map();
const running = new Set();

function consume() {
  while (true) {
    if (!buf.length) return;
    const head = buf.toString('utf8', 0, Math.min(buf.length, 32));
    if (/^content-length:/i.test(head) || (framing === 'content-length' && head[0] !== '{' && head[0] !== '[')) {
      const headerEnd = buf.indexOf('\r\n\r\n');
      if (headerEnd < 0) return;
      const header = buf.slice(0, headerEnd).toString();
      const len = Number(/content-length:\s*(\d+)/i.exec(header)?.[1]);
      const start = headerEnd + 4;
      if (!Number.isFinite(len) || buf.length < start + len) return;
      const json = buf.slice(start, start + len).toString();
      buf = buf.slice(start + len);
      framing = 'content-length';
      startDispatch(json);
      continue;
    }
    const nl = buf.indexOf('\n');
    if (nl < 0) return;
    const line = buf.slice(0, nl).toString().replace(/\r$/, '').trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    if (line[0] === '{' || line[0] === '[') framing = 'ndjson';
    startDispatch(line);
  }
}

function startDispatch(json) {
  const job = dispatch(json).catch(() => {});
  running.add(job);
  job.finally(() => running.delete(job));
}

async function dispatch(json) {
  let msg;
  try { msg = JSON.parse(json); } catch { return; }
  if (Array.isArray(msg)) return;
  if (msg.method === 'notifications/cancelled') {
    inflight.get(msg.params?.requestId)?.abort();
    return;
  }
  const ac = new AbortController();
  if (msg.id !== undefined) inflight.set(msg.id, ac);
  try {
    const reply = await handle(msg, ac.signal);
    if (reply && !ac.signal.aborted) {
      await writeMessage(reply);
      if (msg.method === 'tools/list') hostSeesRoomTools = listedRoomTools(reply.result?.tools);
    }
  } finally {
    if (msg.id !== undefined) inflight.delete(msg.id);
  }
}

function start() {
  process.stdin.on('data', chunk => { buf = Buffer.concat([buf, chunk]); consume(); });
  process.stdin.on('end', () => Promise.allSettled([...running]).then(() => outChain).finally(() => {
    releaseClientLock();
    process.exit(0);
  }));
  process.on('exit', releaseClientLock);
}

if (require.main === module) start();
else module.exports = { roomUrl, roomTarget, safeSpaceId, safeKey, insideDir };
