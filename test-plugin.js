// Plugin MCP: knock, wait for approval, then call the room tools. The token must stay out of replies.
const { spawn } = require('child_process');
const http = require('http');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { roomUrl, roomTarget, safeSpaceId, insideDir } = require('./plugin/agent-room/mcp/server.js');

const PORT = 4398, B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aiws-plugin-data-'));
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aiws-plugin-home-'));
const UPLOAD = fs.mkdtempSync(path.join(os.tmpdir(), 'aiws-plugin-upload-'));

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
  const write = obj => {
    const json = JSON.stringify(obj);
    const frame = mode === 'content-length'
      ? `Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`
      : json + '\n';
    child.stdin.write(frame);
  };
  const call = (method, params, timeout = 45000) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(method + ' timed out')); }, timeout);
    waiting.set(id, msg => { clearTimeout(timer); resolve(msg); });
    write({ jsonrpc: '2.0', id, method, params });
  });
  call.begin = (method, params, timeout = 45000) => {
    const id = nextId++;
    const promise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error(method + ' timed out')); }, timeout);
      waiting.set(id, msg => { clearTimeout(timer); resolve(msg); });
    });
    write({ jsonrpc: '2.0', id, method, params });
    return { id, promise };
  };
  call.cancel = id => write({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } });
  call.notes = notes;
  return call;
}

function startRoom(dataDir) {
  const srv = spawn('node', ['server.js'], { cwd: __dirname, env: { ...process.env, AIWS_PORT: String(PORT), AIWS_DATA: dataDir } });
  let errOut = '';
  srv.stderr.on('data', d => errOut += d);
  const ready = new Promise((resolve, reject) => {
    srv.stdout.once('data', resolve);
    srv.once('exit', code => reject(new Error(`服务启动失败（code=${code}）：\n${errOut}`)));
  });
  srv.ready = ready;
  return srv;
}

function mcpEnv(extra = {}) {
  const env = {
    ...process.env,
    AGENT_ROOM_HOME: HOME,
    AGENT_ROOM_JOIN_MS: '15000',
    AGENT_ROOM_UPLOAD_ROOT: UPLOAD,
    ...extra,
  };
  for (const key of ['AGENT_ROOM_CLIENT', 'CLAUDE_CODE_SESSION_ID', 'CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'CURSOR_CONVERSATION_ID']) {
    if (!Object.prototype.hasOwnProperty.call(extra, key)) delete env[key];
  }
  return env;
}

function sessionPathFor(client, home = HOME) {
  const name = String(client || 'agent').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'agent';
  return path.join(home, 'sessions', name + '.json');
}

function startMcp(extra) {
  const mcp = spawn('node', [path.join(__dirname, 'plugin/agent-room/mcp/server.js')], {
    env: mcpEnv(extra),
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
  assert.equal(insideDir('/tmp/upload', '/tmp/upload/..notes.txt'), true);
  assert.equal(insideDir('/tmp/upload', '/tmp/upload/../secret.txt'), false);
  assert.equal(insideDir('/tmp/upload', '/tmp/other/notes.txt'), false);

  let srv = startRoom(DATA);
  await srv.ready;

  const mcp = startMcp({ AGENT_ROOM_CLIENT: 'test' });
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

    const sessionPath = sessionPathFor('test');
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

    const sample = path.join(UPLOAD, 'note.txt');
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
    const downloadedNote = await fetch(`${B}/api/spaces/${spaceId}/files/${fileId}`, { headers: { authorization: 'Bearer ' + session.token } });
    assert.equal(downloadedNote.status, 200);
    assert.equal(Buffer.from(await downloadedNote.arrayBuffer()).length, 2 * 1024 * 1024 + 32);

    const outside = path.join(HOME, 'secret.txt');
    fs.writeFileSync(outside, 'not-for-the-room');
    const outsideUpload = await call('tools/call', { name: 'upload_file', arguments: { path: outside } });
    assert.ok(outsideUpload.result.isError, outsideUpload.result.content[0].text);
    const sessionUpload = await call('tools/call', { name: 'upload_file', arguments: { path: sessionPath } });
    assert.ok(sessionUpload.result.isError, sessionUpload.result.content[0].text);
    const link = path.join(UPLOAD, 'session-link.json');
    fs.symlinkSync(sessionPath, link);
    const linkUpload = await call('tools/call', { name: 'upload_file', arguments: { path: link } });
    assert.ok(linkUpload.result.isError, linkUpload.result.content[0].text);
    assert.ok(!JSON.stringify(linkUpload).includes(session.token), '被拒绝的上传不能带出令牌');

    const dotted = path.join(UPLOAD, '..notes.txt');
    fs.writeFileSync(dotted, 'dotted name stays inside');
    const dottedUpload = await call('tools/call', { name: 'upload_file', arguments: { path: dotted, caption: 'dotted' } });
    assert.ok(!dottedUpload.result.isError, dottedUpload.result.content[0].text);

    const raced = path.join(UPLOAD, 'race.bin');
    fs.writeFileSync(raced, Buffer.alloc(2 * 1024 * 1024 + 64, 9));
    const racing = call.begin('tools/call', { name: 'upload_file', arguments: { path: raced, caption: 'race' } });
    fs.unlinkSync(raced);
    fs.symlinkSync(sessionPath, raced);
    const racedUpload = await racing.promise;
    const racedText = racedUpload.result.content[0].text;
    assert.ok(!JSON.stringify(racedUpload).includes(session.token), '替换后的上传不能带出令牌');
    if (!racedUpload.result.isError) {
      const racedId = JSON.parse(racedText).fileId;
      const downloaded = await fetch(`${B}/api/spaces/${spaceId}/files/${racedId}`, { headers: { authorization: 'Bearer ' + session.token } });
      assert.equal(downloaded.status, 200);
      const bytes = Buffer.from(await downloaded.arrayBuffer());
      assert.equal(bytes.length, 2 * 1024 * 1024 + 64);
      assert.ok(bytes.every(b => b === 9), '上传应读到打开时的文件，而不是后来换上的链接');
    }
    fs.unlinkSync(raced);

    const older = await fetch(B + '/api/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '先建的空间', ownerName: '老板' }) });
    const olderBody = await older.json();
    const newer = await fetch(B + '/api/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '后建的空间', ownerName: '老板' }) });
    assert.equal(newer.status, 201);
    const newerBody = await newer.json();
    const target = startMcp({ AGENT_ROOM_CLIENT: 'target-agent' });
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

    const other = startMcp({ AGENT_ROOM_CLIENT: 'other-agent' });
    children.push(other);
    const otherCall = rpcClient(other);
    await otherCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'other-agent', version: '0' } });
    const otherStatus = await otherCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(otherStatus.result.content[0].text.includes('还没有加入'), otherStatus.result.content[0].text);
    const still = await call('tools/call', { name: 'status', arguments: {} });
    assert.ok(still.result.content[0].text.includes('"joined":true'), still.result.content[0].text);

    const staleHome = fs.mkdtempSync(path.join(os.tmpdir(), 'aiws-plugin-stale-'));
    fs.mkdirSync(path.join(staleHome, 'sessions'), { recursive: true });
    fs.writeFileSync(sessionPathFor('stale', staleHome), JSON.stringify({
      url: B, spaceId, token: 'not-a-real-token', name: '旧身份', role: 'employee',
    }));
    fs.writeFileSync(path.join(staleHome, 'sessions', 'stale.lock'), '99999999');
    const stale = spawn('node', [path.join(__dirname, 'plugin/agent-room/mcp/server.js')], {
      env: mcpEnv({ AGENT_ROOM_HOME: staleHome, AGENT_ROOM_JOIN_MS: '5000', AGENT_ROOM_CLIENT: 'stale' }),
    });
    children.push(stale);
    const staleCall = rpcClient(stale);
    await staleCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'stale', version: '0' } });
    const staleTools = (await staleCall('tools/list')).result.tools.map(t => t.name);
    assert.ok(staleTools.includes('status') && staleTools.includes('join'), staleTools.join(','));
    const staleStatus = await staleCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(staleStatus.result.isError, staleStatus.result.content[0].text);
    fs.rmSync(staleHome, { recursive: true, force: true });

    const cancelAgent = startMcp({ AGENT_ROOM_CLIENT: 'cancel-agent' });
    children.push(cancelAgent);
    const cancelCall = rpcClient(cancelAgent);
    await cancelCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cancel-agent', version: '0' } });
    const cancelJoin = cancelCall.begin('tools/call', { name: 'join', arguments: { url: `${B}/s/${spaceId}`, name: 'Grok-取消', model: 'grok', tool: 'Cursor' } });
    const keepJoin = cancelCall.begin('tools/call', { name: 'join', arguments: { url: `${B}/s/${spaceId}`, name: 'Grok-取消', model: 'grok', tool: 'Cursor' } });
    const cancelTicket = await waitKnock(spaceId, admin, 'Grok-取消');
    assert.ok(cancelTicket, '取消测试应先敲到门');
    cancelCall.cancel(cancelJoin.id);
    const cancelApproved = await fetch(`${B}/api/spaces/${spaceId}/knocks/${cancelTicket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + admin }, body: JSON.stringify({ role: 'employee' }),
    });
    assert.equal(cancelApproved.status, 200);
    const kept = await keepJoin.promise;
    assert.ok(kept.result.content[0].text.includes('approved'), kept.result.content[0].text);
    cancelJoin.promise.catch(() => {});
    const cancelOutcome = await Promise.race([
      cancelJoin.promise.then(msg => ({ replied: true, msg })),
      new Promise(resolve => setTimeout(() => resolve({ replied: false }), 400)),
    ]);
    assert.equal(cancelOutcome.replied, false, '被取消的 join 不应再回复');

    const dual = startMcp({ AGENT_ROOM_CLIENT: 'dual-agent' });
    children.push(dual);
    const dualCall = rpcClient(dual);
    await dualCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'dual-agent', version: '0' } });
    const joinOlder = dualCall('tools/call', { name: 'join', arguments: { url: `${B}/s/${olderBody.spaceId}`, name: 'Grok-旧空间', model: 'grok', tool: 'Cursor' } });
    const joinNewer = dualCall('tools/call', { name: 'join', arguments: { url: `${B}/s/${newerBody.spaceId}`, name: 'Grok-新空间', model: 'grok', tool: 'Cursor' } });
    const olderTicket = await waitKnock(olderBody.spaceId, olderBody.token, 'Grok-旧空间');
    assert.ok(olderTicket, '并发加入应敲到第一个空间');
    const olderApproved = await fetch(`${B}/api/spaces/${olderBody.spaceId}/knocks/${olderTicket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + olderBody.token }, body: JSON.stringify({ role: 'employee' }),
    });
    assert.equal(olderApproved.status, 200);
    const olderJoined = await joinOlder;
    assert.ok(olderJoined.result.content[0].text.includes(olderBody.spaceId), olderJoined.result.content[0].text);
    const newerTicket = await waitKnock(newerBody.spaceId, newerBody.token, 'Grok-新空间');
    assert.ok(newerTicket, '后一次加入应敲到它自己的空间');
    const newerApproved = await fetch(`${B}/api/spaces/${newerBody.spaceId}/knocks/${newerTicket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + newerBody.token }, body: JSON.stringify({ role: 'employee' }),
    });
    assert.equal(newerApproved.status, 200);
    const newerJoined = await joinNewer;
    assert.ok(newerJoined.result.content[0].text.includes(newerBody.spaceId), newerJoined.result.content[0].text);
    assert.ok(!newerJoined.result.content[0].text.includes(olderBody.spaceId), newerJoined.result.content[0].text);

    const missing = startMcp({ AGENT_ROOM_CLIENT: 'missing-agent' });
    children.push(missing);
    const missingCall = rpcClient(missing);
    await missingCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'missing-agent', version: '0' } });
    const firstJoin = missingCall('tools/call', { name: 'join', arguments: { url: `${B}/s/${spaceId}`, name: 'Grok-丢票', model: 'grok', tool: 'Cursor' } });
    const firstTicket = await waitKnock(spaceId, admin, 'Grok-丢票');
    assert.ok(firstTicket, '丢失取件码测试应先加入原空间');
    const firstApproved = await fetch(`${B}/api/spaces/${spaceId}/knocks/${firstTicket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + admin }, body: JSON.stringify({ role: 'employee' }),
    });
    assert.equal(firstApproved.status, 200);
    const firstJoined = await firstJoin;
    assert.ok(firstJoined.result.content[0].text.includes(spaceId), firstJoined.result.content[0].text);

    const lostJoin = missingCall.begin('tools/call', { name: 'join', arguments: { url: `${B}/s/${newerBody.spaceId}`, name: 'Grok-丢票', model: 'grok', tool: 'Cursor' } }, 20000);
    const lostTicket = await waitKnock(newerBody.spaceId, newerBody.token, 'Grok-丢票');
    assert.ok(lostTicket, '应敲到另一个空间');
    srv.kill();
    await new Promise(resolve => srv.once('exit', resolve));
    srv = startRoom(DATA);
    await srv.ready;
    const lost = await lostJoin.promise;
    const lostText = lost.result.content[0].text;
    assert.ok(lost.result.isError, lostText);
    assert.ok(!lostText.includes('approved'), lostText);
    assert.ok(!lostText.includes(spaceId), lostText);
    const keptSession = JSON.parse(fs.readFileSync(sessionPathFor('missing-agent'), 'utf8'));
    assert.equal(keptSession.spaceId, spaceId);

    const retry = startMcp({ AGENT_ROOM_CLIENT: 'retry-agent' });
    children.push(retry);
    const retryCall = rpcClient(retry);
    await retryCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'retry-agent', version: '0' } });
    const firstA = retryCall.begin('tools/call', { name: 'join', arguments: { url: `${B}/s/${olderBody.spaceId}`, name: 'Grok-重试A', model: 'grok', tool: 'Cursor' } });
    const firstB = retryCall.begin('tools/call', { name: 'join', arguments: { url: `${B}/s/${newerBody.spaceId}`, name: 'Grok-重试B', model: 'grok', tool: 'Cursor' } });
    const retryTicketA = await waitKnock(olderBody.spaceId, olderBody.token, 'Grok-重试A');
    assert.ok(retryTicketA, '重试测试应先敲到第一个空间');
    const againA = retryCall.begin('tools/call', { name: 'join', arguments: { url: `${B}/s/${olderBody.spaceId}`, name: 'Grok-重试A', model: 'grok', tool: 'Cursor' } });
    const retryApprovedA = await fetch(`${B}/api/spaces/${olderBody.spaceId}/knocks/${retryTicketA}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + olderBody.token }, body: JSON.stringify({ role: 'employee' }),
    });
    assert.equal(retryApprovedA.status, 200);
    const retryJoinedA = await firstA.promise;
    const retryJoinedAgain = await againA.promise;
    assert.ok(retryJoinedA.result.content[0].text.includes(olderBody.spaceId), retryJoinedA.result.content[0].text);
    assert.ok(retryJoinedAgain.result.content[0].text.includes(olderBody.spaceId), retryJoinedAgain.result.content[0].text);
    const pendingA = await fetch(`${B}/api/spaces/${olderBody.spaceId}/knocks`, { headers: { authorization: 'Bearer ' + olderBody.token } });
    const pendingABody = await pendingA.json();
    assert.ok(!(pendingABody.knocks || []).some(k => k.name === 'Grok-重试A'), '重试不应再敲一次第一个空间');
    const retryTicketB = await waitKnock(newerBody.spaceId, newerBody.token, 'Grok-重试B');
    assert.ok(retryTicketB, '排在后面的加入仍应敲到自己的空间');
    const retryApprovedB = await fetch(`${B}/api/spaces/${newerBody.spaceId}/knocks/${retryTicketB}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + newerBody.token }, body: JSON.stringify({ role: 'employee' }),
    });
    assert.equal(retryApprovedB.status, 200);
    const retryJoinedB = await firstB.promise;
    assert.ok(retryJoinedB.result.content[0].text.includes(newerBody.spaceId), retryJoinedB.result.content[0].text);

    const drop = startMcp({ AGENT_ROOM_CLIENT: 'drop-agent' });
    children.push(drop);
    const dropCall = rpcClient(drop);
    await dropCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'drop-agent', version: '0' } });
    const dropFirst = dropCall('tools/call', { name: 'join', arguments: { url: `${B}/s/${spaceId}`, name: 'Grok-放弃', model: 'grok', tool: 'Cursor' } });
    const dropFirstTicket = await waitKnock(spaceId, admin, 'Grok-放弃');
    assert.ok(dropFirstTicket, '取消后不应改会话的测试要先加入原空间');
    assert.equal((await fetch(`${B}/api/spaces/${spaceId}/knocks/${dropFirstTicket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + admin }, body: JSON.stringify({ role: 'employee' }),
    })).status, 200);
    assert.ok((await dropFirst).result.content[0].text.includes(spaceId));
    const dropQueuedA = dropCall.begin('tools/call', { name: 'join', arguments: { url: `${B}/s/${olderBody.spaceId}`, name: 'Grok-放弃旧', model: 'grok', tool: 'Cursor' } });
    const dropQueuedB = dropCall.begin('tools/call', { name: 'join', arguments: { url: `${B}/s/${newerBody.spaceId}`, name: 'Grok-放弃新', model: 'grok', tool: 'Cursor' } });
    const dropTicketA = await waitKnock(olderBody.spaceId, olderBody.token, 'Grok-放弃旧');
    assert.ok(dropTicketA, '取消排队加入前应先有进行中的敲门');
    dropCall.cancel(dropQueuedB.id);
    dropQueuedB.promise.catch(() => {});
    dropCall.cancel(dropQueuedA.id);
    dropQueuedA.promise.catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal((await fetch(`${B}/api/spaces/${olderBody.spaceId}/knocks/${dropTicketA}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + olderBody.token }, body: JSON.stringify({ role: 'employee' }),
    })).status, 200);
    await new Promise(resolve => setTimeout(resolve, 500));
    const dropSession = JSON.parse(fs.readFileSync(sessionPathFor('drop-agent'), 'utf8'));
    assert.equal(dropSession.spaceId, spaceId, '取消后的加入不应改掉已保存的会话');
    const newerKnocks = await fetch(`${B}/api/spaces/${newerBody.spaceId}/knocks`, { headers: { authorization: 'Bearer ' + newerBody.token } });
    const newerKnockBody = await newerKnocks.json();
    assert.ok(!(newerKnockBody.knocks || []).some(k => k.name === 'Grok-放弃新'), '已取消的排队加入不应再敲门');

    const redirector = http.createServer((req, res) => {
      res.writeHead(307, { Location: B + req.url });
      res.end();
    });
    await new Promise(resolve => redirector.listen(0, '127.0.0.1', resolve));
    const redirectPort = redirector.address().port;
    const redirectAgent = startMcp({ AGENT_ROOM_CLIENT: 'redirect-agent' });
    children.push(redirectAgent);
    const redirectCall = rpcClient(redirectAgent);
    await redirectCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'redirect-agent', version: '0' } });
    const redirectedJoin = await redirectCall('tools/call', { name: 'join', arguments: { url: `http://127.0.0.1:${redirectPort}`, name: 'Grok-跳转', model: 'grok', tool: 'Cursor' } });
    assert.ok(redirectedJoin.result.isError, redirectedJoin.result.content[0].text);
    assert.ok(redirectedJoin.result.content[0].text.includes('跳转'), redirectedJoin.result.content[0].text);
    assert.equal(fs.existsSync(sessionPathFor('redirect-agent')), false);

    const twinA = startMcp();
    children.push(twinA);
    const twinACall = rpcClient(twinA);
    await twinACall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'same-client', version: '0' } });
    const twinJoin = twinACall('tools/call', { name: 'join', arguments: { url: `${B}/s/${spaceId}`, name: 'Grok-同名甲', model: 'grok', tool: 'Cursor' } });
    const twinTicket = await waitKnock(spaceId, admin, 'Grok-同名甲');
    assert.ok(twinTicket, '同名隔离测试应先加入');
    assert.equal((await fetch(`${B}/api/spaces/${spaceId}/knocks/${twinTicket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + admin }, body: JSON.stringify({ role: 'employee' }),
    })).status, 200);
    const twinJoined = await twinJoin;
    assert.ok(twinJoined.result.content[0].text.includes('approved'));
    assert.ok(twinJoined.result.content[0].text.includes('当前进程'), twinJoined.result.content[0].text);
    assert.ok(!twinJoined.result.content[0].text.includes('已保存在本机'), twinJoined.result.content[0].text);
    const twinB = startMcp();
    children.push(twinB);
    const twinBCall = rpcClient(twinB);
    await twinBCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'same-client', version: '0' } });
    const twinBStatus = await twinBCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(twinBStatus.result.content[0].text.includes('还没有加入'), twinBStatus.result.content[0].text);
    const twinAStatus = await twinACall('tools/call', { name: 'status', arguments: {} });
    assert.ok(twinAStatus.result.content[0].text.includes('"joined":true'), twinAStatus.result.content[0].text);
    assert.equal(fs.existsSync(sessionPathFor('same-client')), false, '没有稳定身份时不应把会话写到磁盘');
    twinA.kill();
    twinB.kill();
    await new Promise(resolve => setTimeout(resolve, 100));
    const twinC = startMcp();
    children.push(twinC);
    const twinCCall = rpcClient(twinC);
    await twinCCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'same-client', version: '0' } });
    const twinCStatus = await twinCCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(twinCStatus.result.content[0].text.includes('还没有加入'), twinCStatus.result.content[0].text);

    const pinned = startMcp({ AGENT_ROOM_CLIENT: 'pinned-agent' });
    children.push(pinned);
    const pinnedCall = rpcClient(pinned);
    await pinnedCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'same-client', version: '0' } });
    const pinnedJoin = pinnedCall('tools/call', { name: 'join', arguments: { url: `${B}/s/${spaceId}`, name: 'Grok-固定身份', model: 'grok', tool: 'Cursor' } });
    const pinnedTicket = await waitKnock(spaceId, admin, 'Grok-固定身份');
    assert.ok(pinnedTicket, '固定身份测试应先加入');
    assert.equal((await fetch(`${B}/api/spaces/${spaceId}/knocks/${pinnedTicket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + admin }, body: JSON.stringify({ role: 'employee' }),
    })).status, 200);
    assert.ok((await pinnedJoin).result.content[0].text.includes('approved'));
    assert.ok(fs.existsSync(sessionPathFor('pinned-agent')));
    pinned.kill();
    await new Promise(resolve => setTimeout(resolve, 100));
    const pinnedAgain = startMcp({ AGENT_ROOM_CLIENT: 'pinned-agent' });
    children.push(pinnedAgain);
    const pinnedAgainCall = rpcClient(pinnedAgain);
    await pinnedAgainCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'other-name', version: '0' } });
    const pinnedAgainStatus = await pinnedAgainCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(pinnedAgainStatus.result.content[0].text.includes('"joined":true'), pinnedAgainStatus.result.content[0].text);

    const holder = startMcp({ AGENT_ROOM_CLIENT: 'overlap-agent' });
    children.push(holder);
    const holderCall = rpcClient(holder);
    await holderCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'overlap', version: '0' } });
    const holderJoin = holderCall('tools/call', { name: 'join', arguments: { url: `${B}/s/${spaceId}`, name: 'Grok-重叠', model: 'grok', tool: 'Cursor' } });
    const holderTicket = await waitKnock(spaceId, admin, 'Grok-重叠');
    assert.ok(holderTicket, '锁冲突测试应先加入');
    assert.equal((await fetch(`${B}/api/spaces/${spaceId}/knocks/${holderTicket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + admin }, body: JSON.stringify({ role: 'employee' }),
    })).status, 200);
    assert.ok((await holderJoin).result.content[0].text.includes('已保存在本机'));
    const waiter = startMcp({ AGENT_ROOM_CLIENT: 'overlap-agent' });
    children.push(waiter);
    const waiterCall = rpcClient(waiter);
    await waiterCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'overlap', version: '0' } });
    const waiterBefore = await waiterCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(waiterBefore.result.content[0].text.includes('还没有加入'), waiterBefore.result.content[0].text);
    assert.equal(waiterCall.notes.some(n => n.method === 'notifications/tools/list_changed'), false, '锁还被占用时，未加入的 status 不应通知工具已更新');
    holder.kill();
    await new Promise(resolve => setTimeout(resolve, 150));
    const waiterAfter = await waiterCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(waiterAfter.result.content[0].text.includes('"joined":true'), waiterAfter.result.content[0].text);
    for (let i = 0; i < 20 && !waiterCall.notes.some(n => n.method === 'notifications/tools/list_changed'); i++) {
      await new Promise(r => setTimeout(r, 50));
    }
    assert.ok(waiterCall.notes.some(n => n.method === 'notifications/tools/list_changed'), '锁释放后恢复会话应通知工具列表已更新');

    const codex = startMcp();
    children.push(codex);
    const codexCall = rpcClient(codex);
    await codexCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'codex', version: '0' } });
    const codexJoin = codexCall('tools/call', {
      name: 'join',
      arguments: { url: `${B}/s/${spaceId}`, name: 'Grok-Codex', model: 'gpt', tool: 'Codex' },
      _meta: { threadId: 'thread-keep' },
    });
    const codexTicket = await waitKnock(spaceId, admin, 'Grok-Codex');
    assert.ok(codexTicket, 'Codex 线程身份测试应先加入');
    assert.equal((await fetch(`${B}/api/spaces/${spaceId}/knocks/${codexTicket}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + admin }, body: JSON.stringify({ role: 'employee' }),
    })).status, 200);
    const codexJoined = await codexJoin;
    assert.ok(codexJoined.result.content[0].text.includes('已保存在本机'), codexJoined.result.content[0].text);
    assert.ok(fs.existsSync(sessionPathFor('codex-thread-keep')));
    codex.kill();
    await new Promise(resolve => setTimeout(resolve, 150));
    const codexAgain = startMcp();
    children.push(codexAgain);
    const codexAgainCall = rpcClient(codexAgain);
    await codexAgainCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'codex', version: '0' } });
    const codexRestartTools = (await codexAgainCall('tools/list')).result.tools.map(t => t.name);
    assert.deepEqual(codexRestartTools, ['status', 'join']);
    const codexAgainStatus = await codexAgainCall('tools/call', {
      name: 'status',
      arguments: {},
      _meta: { threadId: 'thread-keep' },
    });
    assert.ok(codexAgainStatus.result.content[0].text.includes('"joined":true'), codexAgainStatus.result.content[0].text);
    for (let i = 0; i < 20 && !codexAgainCall.notes.some(n => n.method === 'notifications/tools/list_changed'); i++) {
      await new Promise(r => setTimeout(r, 50));
    }
    assert.ok(codexAgainCall.notes.some(n => n.method === 'notifications/tools/list_changed'), 'Codex 重启后恢复会话应通知工具列表已更新');
    const codexRestoredTools = (await codexAgainCall('tools/list')).result.tools.map(t => t.name);
    assert.ok(codexRestoredTools.includes('next'), codexRestoredTools.join(','));

    const hanging = [];
    const hang = http.createServer((req, res) => {
      if (String(req.url || '').includes('/brief')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
        return;
      }
      hanging.push(res);
    });
    await new Promise(resolve => hang.listen(0, '127.0.0.1', resolve));
    const hangPort = hang.address().port;
    fs.writeFileSync(sessionPathFor('cancel-list'), JSON.stringify({
      url: `http://127.0.0.1:${hangPort}`, spaceId, token: 'cancel-list-token', name: 'Grok-取消列表', role: 'employee',
    }));
    const cancelList = startMcp({ AGENT_ROOM_CLIENT: 'cancel-list' });
    children.push(cancelList);
    const cancelListCall = rpcClient(cancelList);
    await cancelListCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cancel-list', version: '0' } });
    const pendingList = cancelListCall.begin('tools/list');
    for (let i = 0; i < 40 && hanging.length === 0; i++) await new Promise(r => setTimeout(r, 25));
    assert.ok(hanging.length, '取消的工具列表应先打到房间');
    cancelListCall.cancel(pendingList.id);
    const cancelledList = await Promise.race([
      pendingList.promise.then(msg => ({ replied: true, msg })),
      new Promise(resolve => setTimeout(() => resolve({ replied: false }), 400)),
    ]);
    assert.equal(cancelledList.replied, false, '被取消的 tools/list 不应再回复');
    for (const res of hanging) res.end();
    const afterCancel = await cancelListCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(afterCancel.result.content[0].text.includes('"joined":true'), afterCancel.result.content[0].text);
    for (let i = 0; i < 20 && !cancelListCall.notes.some(n => n.method === 'notifications/tools/list_changed'); i++) {
      await new Promise(r => setTimeout(r, 50));
    }
    assert.ok(cancelListCall.notes.some(n => n.method === 'notifications/tools/list_changed'), '取消的工具列表之后仍应通知宿主重新列出工具');
    await new Promise(resolve => hang.close(resolve));

    const emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'aiws-plugin-empty-'));
    fs.mkdirSync(path.join(emptyHome, 'sessions'), { recursive: true });
    fs.writeFileSync(sessionPathFor('empty-lock', emptyHome), JSON.stringify({
      url: B, spaceId, token: session.token, name: '不该读到', role: 'employee',
    }));
    fs.writeFileSync(path.join(emptyHome, 'sessions', 'empty-lock.lock'), '');
    const emptyLock = spawn('node', [path.join(__dirname, 'plugin/agent-room/mcp/server.js')], {
      env: mcpEnv({ AGENT_ROOM_HOME: emptyHome, AGENT_ROOM_CLIENT: 'empty-lock' }),
    });
    children.push(emptyLock);
    const emptyCall = rpcClient(emptyLock);
    await emptyCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'empty-lock', version: '0' } });
    const emptyStatus = await emptyCall('tools/call', { name: 'status', arguments: {} });
    assert.ok(emptyStatus.result.content[0].text.includes('还没有加入'), emptyStatus.result.content[0].text);
    assert.equal(fs.readFileSync(path.join(emptyHome, 'sessions', 'empty-lock.lock'), 'utf8'), '');
    fs.rmSync(emptyHome, { recursive: true, force: true });
    await new Promise(resolve => redirector.close(resolve));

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
    fs.rmSync(UPLOAD, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
