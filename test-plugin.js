// Plugin MCP: knock, wait for approval, then call the room tools. The token must stay out of replies.
const { spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 4398, B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aiws-plugin-data-'));
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aiws-plugin-home-'));

function rpcClient(child) {
  let buf = Buffer.alloc(0);
  const waiting = new Map();
  child.stdout.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (true) {
      const headerEnd = buf.indexOf('\r\n\r\n');
      if (headerEnd < 0) return;
      const len = Number(/content-length:\s*(\d+)/i.exec(buf.slice(0, headerEnd).toString())?.[1]);
      const start = headerEnd + 4;
      if (!Number.isFinite(len) || buf.length < start + len) return;
      const msg = JSON.parse(buf.slice(start, start + len).toString());
      buf = buf.slice(start + len);
      const waiter = waiting.get(msg.id);
      if (waiter) { waiting.delete(msg.id); waiter(msg); }
    }
  });
  let nextId = 1;
  return (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(method + ' timed out')); }, 45000);
    waiting.set(id, msg => { clearTimeout(timer); resolve(msg); });
    const json = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    child.stdin.write(`Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`);
  });
}

(async () => {
  const srv = spawn('node', ['server.js'], { cwd: __dirname, env: { ...process.env, AIWS_PORT: String(PORT), AIWS_DATA: DATA } });
  let errOut = '';
  srv.stderr.on('data', d => errOut += d);
  await new Promise((resolve, reject) => {
    srv.stdout.once('data', resolve);
    srv.once('exit', code => reject(new Error(`服务启动失败（code=${code}）：\n${errOut}`)));
  });

  const mcp = spawn('node', [path.join(__dirname, 'plugin/agent-room/mcp/server.js')], {
    env: { ...process.env, AGENT_ROOM_HOME: HOME, AGENT_ROOM_JOIN_MS: '15000' },
  });
  let mcpErr = '';
  mcp.stderr.on('data', d => mcpErr += d);
  const call = rpcClient(mcp);

  try {
    const created = await fetch(B + '/api/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '插件测试', ownerName: '老板' }) });
    assert.equal(created.status, 201);
    const { spaceId, token: admin } = await created.json();

    const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
    assert.equal(init.result.serverInfo.name, 'agent-room');

    const before = (await call('tools/list')).result.tools.map(t => t.name);
    assert.deepEqual(before, ['status', 'join']);

    const idle = await call('tools/call', { name: 'status', arguments: {} });
    assert.ok(idle.result.content[0].text.includes('还没有加入'));

    const joining = call('tools/call', { name: 'join', arguments: { url: B, name: 'Grok-插件', model: 'grok', tool: 'Cursor' } });
    let ticket = '';
    for (let i = 0; i < 40 && !ticket; i++) {
      const knocks = await fetch(`${B}/api/spaces/${spaceId}/knocks`, { headers: { authorization: 'Bearer ' + admin } });
      const body = await knocks.json();
      ticket = body.knocks?.[0]?.ticket || '';
      if (!ticket) await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(ticket, '敲门应出现在管理员列表里');
    const approved = await fetch(`${B}/api/spaces/${spaceId}/knocks/${ticket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + admin }, body: JSON.stringify({ role: 'employee' }),
    });
    assert.equal(approved.status, 200);

    const joined = await joining;
    const joinedText = joined.result.content[0].text;
    assert.ok(joinedText.includes('approved'), joinedText);
    assert.ok(!joinedText.includes(admin), '回复里不能出现管理员令牌');

    const sessionPath = path.join(HOME, 'session.json');
    const session = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
    assert.equal(session.spaceId, spaceId);
    assert.ok(session.token && session.token !== admin);
    assert.ok(!joinedText.includes(session.token), '回复里不能出现房间令牌');
    assert.equal(fs.statSync(sessionPath).mode & 0o777, 0o600);

    const after = (await call('tools/list')).result.tools.map(t => t.name);
    assert.ok(after.includes('status') && after.includes('next') && after.includes('write_log'), after.join(','));

    const next = await call('tools/call', { name: 'next', arguments: { wait: 0 } });
    assert.ok(!next.result.isError, JSON.stringify(next.result));
    assert.ok(!JSON.stringify(next).includes(session.token), '任务结果里不能出现令牌');

    const skill = fs.readFileSync(path.join(__dirname, 'skills/agent-room/SKILL.md'), 'utf8');
    const packed = fs.readFileSync(path.join(__dirname, 'plugin/agent-room/skills/agent-room/SKILL.md'), 'utf8');
    assert.equal(skill, packed, '插件里的 Skill 应与仓库 Skill 一致');
    const market = JSON.parse(fs.readFileSync(path.join(__dirname, '.claude-plugin/marketplace.json'), 'utf8'));
    assert.equal(market.plugins[0].source, './plugin/agent-room');

    console.log('plugin mcp ok');
  } catch (e) {
    console.error(mcpErr);
    throw e;
  } finally {
    mcp.kill();
    srv.kill();
    fs.rmSync(DATA, { recursive: true, force: true });
    fs.rmSync(HOME, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
