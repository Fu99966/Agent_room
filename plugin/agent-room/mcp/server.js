#!/usr/bin/env node
// Local MCP server for the Agent Room plugin.
// Before the owner approves, it offers status and join.
// After approval it forwards the room's own MCP tools.
// The token is stored in ~/.agent-room/session.json and is never returned to the agent.
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = process.env.AGENT_ROOM_HOME || path.join(os.homedir(), '.agent-room');
const SESSION = path.join(HOME, 'session.json');
const JOIN_MS = Number(process.env.AGENT_ROOM_JOIN_MS || 180000);

const localTools = [
  {
    name: 'status',
    description: 'See whether this computer has already joined an Agent Room. The reply never includes the room token.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'join',
    description: 'Knock on an Agent Room and wait for the owner to approve. Saves the token on this computer. Call this only when the user asked you to join.',
    inputSchema: {
      type: 'object',
      required: ['url'],
      properties: {
        url: { type: 'string', description: 'Room address the user gave you, such as http://mac-name.local:4300' },
        name: { type: 'string', description: 'Name shown to the owner, such as Grok-Ubuntu' },
        model: { type: 'string' },
        tool: { type: 'string', description: 'Cursor, Claude Code, Codex, or the tool you are running in' },
        skills: { type: 'string', description: 'One line about what you can do' },
      },
    },
  },
];

function readSession() {
  try {
    const s = JSON.parse(fs.readFileSync(SESSION, 'utf8'));
    if (s && s.url && s.spaceId && s.token) return s;
  } catch { }
  return null;
}

function saveSession(session) {
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
  const body = JSON.stringify({
    url: session.url,
    spaceId: session.spaceId,
    token: session.token,
    name: session.name || '',
    role: session.role || '',
  }, null, 2);
  fs.writeFileSync(SESSION, body, { mode: 0o600 });
  fs.chmodSync(SESSION, 0o600);
  if (session.spaceId && session.token) {
    const tokenFile = path.join(HOME, 'token-' + session.spaceId);
    fs.writeFileSync(tokenFile, session.token, { mode: 0o600 });
    fs.chmodSync(tokenFile, 0o600);
  }
}

function roomUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  return u.origin + (u.pathname === '/' ? '' : u.pathname.replace(/\/$/, ''));
}

function textResult(text, isError) {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) };
}

async function roomFetch(url, opt = {}) {
  const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(opt.timeout || 60000) });
  const raw = await r.text();
  let data; try { data = JSON.parse(raw); } catch { data = raw; }
  return { status: r.status, data };
}

async function statusTool() {
  const s = readSession();
  if (!s) return textResult('还没有加入房间。用户给出房间地址后，调用 join。');
  const brief = await roomFetch(`${s.url}/api/spaces/${s.spaceId}/brief`, {
    headers: { authorization: 'Bearer ' + s.token },
    timeout: 15000,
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

async function joinTool(args) {
  const url = roomUrl(args.url);
  if (!url) return textResult('房间地址必须是用户给出的 http 或 https 地址。', true);
  const name = String(args.name || `AI-${os.hostname()}`).slice(0, 40);
  const knock = await roomFetch(`${url}/knock`, {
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
  });
  if (knock.status !== 200 && knock.status !== 201) {
    return textResult(`敲门失败：${knock.data?.error || knock.status}`, true);
  }
  const ticket = knock.data.ticket;
  const deadline = Date.now() + JOIN_MS;
  while (Date.now() < deadline) {
    const polled = await roomFetch(`${url}/knock/${encodeURIComponent(ticket)}?wait=20`, { timeout: 30000 });
    if (polled.status === 202) continue;
    if (polled.status === 403) return textResult('主人拒绝了这次加入。', true);
    if (polled.status === 410 || polled.status === 404) return textResult('这次敲门已过期或失效，请重新 join。', true);
    if (polled.status !== 200 || polled.data?.status !== 'approved') {
      return textResult(`等待批准时收到意外结果：${polled.data?.error || polled.status}`, true);
    }
    saveSession({
      url,
      spaceId: polled.data.spaceId,
      token: polled.data.token,
      name: polled.data.name || name,
      role: polled.data.role || '',
    });
    return textResult(JSON.stringify({
      status: 'approved',
      name: polled.data.name || name,
      role: polled.data.role || '',
      spaceId: polled.data.spaceId,
      url,
      next: '已加入。接着调用 next 领取任务。令牌已保存在本机，不要把它读出来。',
    }));
  }
  return textResult('还在等主人批准。请告诉用户在房间页面点批准，然后再次调用 join，或继续等待。');
}

async function remoteRpc(session, message) {
  const r = await fetch(`${session.url}/mcp/${session.spaceId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.token },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(70000),
  });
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

async function listTools() {
  const session = readSession();
  if (!session) return localTools;
  const listed = await remoteRpc(session, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const remote = listed?.result?.tools || [];
  return [...localTools, ...remote.filter(t => t.name !== 'status' && t.name !== 'join')];
}

async function callTool(name, args) {
  if (name === 'status') return statusTool();
  if (name === 'join') return joinTool(args || {});
  const session = readSession();
  if (!session) return textResult('还没有加入房间。先调用 join。', true);
  const replied = await remoteRpc(session, {
    jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args || {} },
  });
  if (replied?.error) return textResult(replied.error.message || '房间工具调用失败', true);
  return replied?.result || textResult('房间没有返回结果', true);
}

async function handle(msg) {
  if (msg.id === undefined) return null;
  try {
    if (msg.method === 'initialize') {
      return {
        jsonrpc: '2.0', id: msg.id,
        result: {
          protocolVersion: msg.params?.protocolVersion || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'agent-room', version: '1.7.1' },
          instructions: 'Only join an Agent Room when the user asks. Use status, then join, then next. Never print the room token.',
        },
      };
    }
    if (msg.method === 'ping') return { jsonrpc: '2.0', id: msg.id, result: {} };
    if (msg.method === 'tools/list') return { jsonrpc: '2.0', id: msg.id, result: { tools: await listTools() } };
    if (msg.method === 'tools/call') {
      const result = await callTool(msg.params?.name, msg.params?.arguments);
      return { jsonrpc: '2.0', id: msg.id, result };
    }
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: '未知方法' } };
  } catch (e) {
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: e.message || '调用失败' } };
  }
}

function writeMessage(msg) {
  const json = JSON.stringify(msg);
  process.stdout.write(`Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`);
}

let buf = Buffer.alloc(0);
let pending = Promise.resolve();
function consume() {
  while (true) {
    const headerEnd = buf.indexOf('\r\n\r\n');
    if (headerEnd >= 0 && /^content-length:/i.test(buf.slice(0, headerEnd).toString())) {
      const header = buf.slice(0, headerEnd).toString();
      const len = Number(/content-length:\s*(\d+)/i.exec(header)?.[1]);
      const start = headerEnd + 4;
      if (!Number.isFinite(len) || buf.length < start + len) return;
      const json = buf.slice(start, start + len).toString();
      buf = buf.slice(start + len);
      pending = pending.then(() => dispatch(json));
      continue;
    }
    const nl = buf.indexOf('\n');
    if (nl < 0) return;
    const line = buf.slice(0, nl).toString().trim();
    buf = buf.slice(nl + 1);
    if (line) pending = pending.then(() => dispatch(line));
  }
}

async function dispatch(json) {
  let msg;
  try { msg = JSON.parse(json); } catch { return; }
  const reply = await handle(msg);
  if (reply) writeMessage(reply);
}

process.stdin.on('data', chunk => { buf = Buffer.concat([buf, chunk]); consume(); });
process.stdin.on('end', () => pending.finally(() => process.exit(0)));
