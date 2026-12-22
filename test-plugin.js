// Plugin MCP: knock, wait for approval, then call the room tools. The token must stay out of replies.
const { spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { roomUrl, roomTarget, safeSpaceId } = require('./plugin/agent-room/mcp/server.js');

const PORT = 4398, B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aiws-plugin-data-'));
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aiws-plugin-home-'));

function rpcClient(child, mode = 'ndjson') {
  let buf = Buffer.alloc(0);
  const waiting = new Map();
  const notes = [];
  child.stdout.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (true) {
      let msg = null;
      if (mode === 'content-length') {
        const headerEnd = buf.indexOf('\r\n\r\n');
        if (headerEnd < 0) return;
        const len = Number(/content-length:\s*(\d+)/i.exec(buf.slice(0, headerEnd).toString())?.[1]);
        const start = headerEnd + 4;
        if (!Number.isFinite(len) || buf.length < start + len) return;
        msg = JSON.parse(buf.slice(start, start + len).toString());
        buf = buf.slice(start + len);
      } else {
        const nl = buf.indexOf('\n');
        if (nl < 0) return;
        const line = buf.slice(0, nl).toString().trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        msg = JSON.parse(line);
      }
      if (msg.id === undefined) { notes.push(msg); continue; }
      const waiter = waiting.get(msg.id);
      if (waiter) { waiting.delete(msg.id); waiter(msg); }
    }
  });
  let nextId = 1;
  const call = (method, params, timeout = 45000) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(method + ' timed out')); }, timeout);
    waiting.set(id, msg => { clearTimeout(timer); resolve(msg); });
    const json = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    const frame = mode === 'content-length'
      ? `Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`
      : json + '\n';
    child.stdin.write(frame);
  });
  call.notes = notes;
  return call;
}

function startMcp() {
  const mcp = spawn('node', [path.join(__dirname, 'plugin/agent-room/mcp/server.js')], {
    env: { ...process.env, AGENT_ROOM_HOME: HOME, AGENT_ROOM_JOIN_MS: '15000' },
  });
  let mcpErr = '';
  mcp.stderr.on('data', d => mcpErr += d);
  mcp.errors = () => mcpErr;
  return mcp;
}

async function waitKnock(spaceId, admin, name) {
  for (let i = 0; i < 40; i++) {
    const knocks = await fetch(`${B}/api/spaces/${spaceId}/knocks`, { headers: { authorization: 'Bearer ' + admin } });
    const body = await knocks.json();
    const hit = (body.knocks || []).find(k => !name || k.name === name);
    if (hit?.ticket) return hit.ticket;
    await new Promise(r => setTimeout(r, 100));
  }
  return '';
}

(async () => {
  assert.equal(roomUrl(`${B}/s/abc123#key=secret`), B);
  assert.equal(roomUrl('http://room.example/room/s/abc123'), 'http://room.example/room');
  assert.equal(roomUrl('http://room.example/join'), 'http://room.example');
  assert.equal(roomUrl('http://room.example/room'), 'http://room.example/room');
  assert.equal(roomUrl('http://room.example/api'), 'http://room.example/api');
  assert.equal(roomUrl('http://room.example/api/s/abc123'), 'http://room.example/api');
  assert.equal(roomTarget('http://room.example/s/abc123#key=secret').spaceId, 'abc123');
  assert.equal(roomTarget('http://room.example/?space=abc123').spaceId, 'abc123');
  assert.equal(safeSpaceId('../etc/passwd'), false);
  assert.equal(safeSpaceId('abc123'), true);

  const srv = spawn('node', ['server.js'], { cwd: __dirname, env: { ...process.env, AIWS_PORT: String(PORT), AIWS_DATA: DATA } });
  let errOut = '';
  srv.stderr.on('data', d => errOut += d);
  await new Promise((resolve, reject) => {
    srv.stdout.once('data', resolve);
    srv.once('exit', code => reject(new Error(`服务启动失败（code=${code}）：\n${errOut}`)));
  });

  const mcp = startMcp();
  const call = rpcClient(mcp);
  const children = [mcp];

  try {
    const created = await fetch(B + '/api/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '插件测试', ownerName: '老板' }) });
    assert.equal(created.status, 201);
    const { spaceId, token: admin } = await created.json();

    const framed = startMcp();
    children.push(framed);
    const framedCall = rpcClient(framed, 'content-length');
    const framedInit = await framedCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'framed', version: '0' } });
    assert.equal(framedInit.result.serverInfo.name, 'agent-room');
    framed.kill();

    const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
    assert.equal(init.result.serverInfo.name, 'agent-room');
    assert.equal(init.result.capabilities.tools.listChanged, true);

    const before = (await call('tools/list')).result.tools.map(t => t.name);
    assert.deepEqual(before, ['status', 'join']);

    const idle = await call('tools/call', { name: 'status', arguments: {} });
    assert.ok(idle.result.content[0].text.includes('还没有加入'));

    const joining = call('tools/call', { name: 'join', arguments: { url: `${B}/s/${spaceId}`, name: 'Grok-插件', model: 'grok', tool: 'Cursor' } });
    const joiningAgain = call('tools/call', { name: 'join', arguments: { url: `${B}/s/${spaceId}`, name: 'Grok-插件', model: 'grok', tool: 'Cursor' } });
    const ticket = await waitKnock(spaceId, admin, 'Grok-插件');
    assert.ok(ticket, '敲门应出现在管理员列表里');

    const pingStarted = Date.now();
    const pong = await call('ping', {}, 5000);
    assert.deepEqual(pong.result, {});
    assert.ok(Date.now() - pingStarted < 4000, 'join 等待期间 ping 应马上返回');

    const approved = await fetch(`${B}/api/spaces/${spaceId}/knocks/${ticket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + admin }, body: JSON.stringify({ role: 'employee' }),
    });
    assert.equal(approved.status, 200);

    const joined = await joining;
    const joinedAgain = await joiningAgain;
    const joinedText = joined.result.content[0].text;
    assert.ok(joinedText.includes('approved'), joinedText);
    assert.ok(joinedAgain.result.content[0].text.includes('approved'), joinedAgain.result.content[0].text);
    assert.ok(!joinedText.includes(admin), '回复里不能出现管理员令牌');

    const sessionPath = path.join(HOME, 'sessions', 'test.json');
    const session = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
    assert.equal(session.spaceId, spaceId);
    assert.ok(session.token && session.token !== admin);
    assert.ok(!joinedText.includes(session.token), '回复里不能出现房间令牌');
    assert.equal(fs.statSync(sessionPath).mode & 0o777, 0o600);
    assert.equal(fs.existsSync(path.join(HOME, 'session.json')), false);
    assert.equal(fs.existsSync(path.join(HOME, 'token-' + spaceId)), false);

    for (let i = 0; i < 20 && !call.notes.some(n => n.method === 'notifications/tools/list_changed'); i++) {
      await new Promise(r => setTimeout(r, 50));
    }
    assert.ok(call.notes.some(n => n.method === 'notifications/tools/list_changed'), '加入后应通知工具列表已更新');

    const after = (await call('tools/list')).result.tools.map(t => t.name);
    assert.ok(after.includes('status') && after.includes('next') && after.includes('write_log') && after.includes('upload_file'), after.join(','));
    const uploadDesc = (await call('tools/list')).result.tools.find(t => t.name === 'upload_file').description;
    assert.ok(!/curl|AI_SPACE_TOKEN/i.test(uploadDesc), uploadDesc);

    const next = await call('tools/call', { name: 'next', arguments: { wait: 0 } });
    assert.ok(!next.result.isError, JSON.stringify(next.result));
    assert.ok(!JSON.stringify(next).includes(session.token), '任务结果里不能出现令牌');

    const sample = path.join(HOME, 'note.txt');
    fs.writeFileSync(sample, Buffer.alloc(2 * 1024 * 1024 + 32, 7));
    const uploaded = await call('tools/call', { name: 'upload_file', arguments: { path: sample, caption: 'note' } });
    const uploadedText = uploaded.result.content[0].text;
    assert.ok(!uploaded.result.isError, uploadedText);
    assert.ok(!uploadedText.includes(session.token), '上传结果里不能出现令牌');
    assert.ok(!/AI_SPACE_TOKEN|curl/.test(uploadedText), uploadedText);
    const fileId = JSON.parse(uploadedText).fileId;
    assert.ok(fileId, uploadedText);
    const listed = await call('tools/call', { name: 'list_files', arguments: {} });
    assert.ok(listed.result.content[0].text.includes(fileId), listed.result.content[0].text);

    const older = await fetch(B + '/api/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '先建的空间', ownerName: '老板' }) });
    const olderBody = await older.json();
    const newer = await fetch(B + '/api/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '后建的空间', ownerName: '老板' }) });
    assert.equal(newer.status, 201);
    const target = startMcp();
    children.push(target);
    const targetCall = rpcClient(target);
    await targetCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'target-agent', version: '0' } });
    const targeting = targetCall('tools/call', { name: 'join', arguments: { url: `${B}/s/${olderBody.spaceId}`, name: 'Grok-指定空间', model: 'grok', tool: 'Cursor' } });
    const targetTicket = await waitKnock(olderBody.spaceId, olderBody.token, 'Grok-指定空间');
    assert.ok(targetTicket, '应敲到链接里的空间，而不是最近活跃的空间');
    const targetApproved = await fetch(`${B}/api/spaces/${olderBody.spaceId}/knocks/${targetTicket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + olderBody.token }, body: JSON.stringify({ role: 'employee' }),
    });
    assert.equal(targetApproved.status, 200);
    const targeted = await targeting;
    assert.ok(targeted.result.content[0].text.includes(olderBody.spaceId), targeted.result.content[0].text);

    const other = startMcp();
    children.push(other);
    const otherCall = rpcClient(other);
    await otherCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'other-agent', version: '0' } });
    const otherStatus = await otherCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(otherStatus.result.content[0].text.includes('还没有加入'), otherStatus.result.content[0].text);
    const still = await call('tools/call', { name: 'status', arguments: {} });
    assert.ok(still.result.content[0].text.includes('"joined":true'), still.result.content[0].text);

    const staleHome = fs.mkdtempSync(path.join(os.tmpdir(), 'aiws-plugin-stale-'));
    fs.mkdirSync(path.join(staleHome, 'sessions'), { recursive: true });
    fs.writeFileSync(path.join(staleHome, 'sessions', 'stale.json'), JSON.stringify({
      url: B, spaceId, token: 'not-a-real-token', name: '旧身份', role: 'employee',
    }));
    const stale = spawn('node', [path.join(__dirname, 'plugin/agent-room/mcp/server.js')], {
      env: { ...process.env, AGENT_ROOM_HOME: staleHome, AGENT_ROOM_JOIN_MS: '5000' },
    });
    children.push(stale);
    const staleCall = rpcClient(stale);
    await staleCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'stale', version: '0' } });
    const staleTools = (await staleCall('tools/list')).result.tools.map(t => t.name);
    assert.ok(staleTools.includes('status') && staleTools.includes('join'), staleTools.join(','));
    const staleStatus = await staleCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(staleStatus.result.isError, staleStatus.result.content[0].text);
    fs.rmSync(staleHome, { recursive: true, force: true });

    const skill = fs.readFileSync(path.join(__dirname, 'skills/agent-room/SKILL.md'), 'utf8');
    const packed = fs.readFileSync(path.join(__dirname, 'plugin/agent-room/skills/agent-room/SKILL.md'), 'utf8');
    assert.equal(skill, packed, '插件里的 Skill 应与仓库 Skill 一致');
    const market = JSON.parse(fs.readFileSync(path.join(__dirname, '.claude-plugin/marketplace.json'), 'utf8'));
    assert.equal(market.plugins[0].source, './plugin/agent-room');

    console.log('plugin mcp ok');
  } catch (e) {
    console.error(mcp.errors());
    throw e;
  } finally {
    for (const child of children) child.kill();
    srv.kill();
    fs.rmSync(DATA, { recursive: true, force: true });
    fs.rmSync(HOME, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
