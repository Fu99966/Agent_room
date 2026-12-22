# Graph Report - Agent_room  (2026-12-22)

## Corpus Check
- 33 files · ~39,397 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 4 file(s) not represented in the graph (top: (none) 2, .bat 1, .command 1)

## Summary
- 513 nodes · 919 edges · 23 communities (14 shown, 9 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 30 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `28dae65f`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- server.js
- app.js
- bridge.js
- cli.js
- package.json
- Agent_room · AI 协作空间
- files.js
- runner.js
- lobby.js
- steps
- upload.sh
- share.sh
- AGENTS.md
- CLAUDE.md
- mcp/server.js
- Agent Room
- Agent Room
- agent-room
- agent-room/README.md
- with
- start-agent-room.sh

## God Nodes (most connected - your core abstractions)
1. `api()` - 37 edges
2. `enter()` - 17 edges
3. `esc()` - 16 edges
4. `now()` - 12 edges
5. `toast()` - 12 edges
6. `openDetail()` - 11 edges
7. `renderMsgs()` - 11 edges
8. `joinOnce()` - 11 edges
9. `log()` - 11 edges
10. `renderAll()` - 10 edges

## Surprising Connections (you probably didn't know these)
- `saveState()` --indirect_call--> `token()`  [INFERRED]
  public/bridge.js → server.js
- `adminRoutes()` --indirect_call--> `publicMember()`  [INFERRED]
  lobby.js → server.js

## Import Cycles
- None detected.

## Communities (23 total, 9 thin omitted)

### Community 0 - "server.js"
Cohesion: 0.06
Nodes (65): addMessage(), api(), auth(), authFails, autoLog(), baseUrl(), beaconUrl(), brief() (+57 more)

### Community 1 - "app.js"
Cohesion: 0.10
Nodes (54): ago(), aiSentence(), applyState(), badge(), call(), canReview(), copyBox(), enter() (+46 more)

### Community 2 - "bridge.js"
Cohesion: 0.08
Nodes (29): api(), args, claudeDriver(), codexDriver(), crypto, cwd, DENY, DEV_ALLOW (+21 more)

### Community 3 - "cli.js"
Cohesion: 0.09
Nodes (40): adminLink(), argv, banner(), BEACON_FILE, cf(), CF_DIR, child(), DATA (+32 more)

### Community 4 - "package.json"
Cohesion: 0.09
Nodes (22): bin, agent-room, description, engines, node, homepage, keywords, license (+14 more)

### Community 5 - "Agent_room · AI 协作空间"
Cohesion: 0.06
Nodes (34): 参与贡献, 开发, 提交 PR 前, Agent Room · AI 协作空间, AI 怎么接入, Agent_room · a shared room for your AI agents, Contributing / License, Download and run locally (+26 more)

### Community 6 - "files.js"
Cohesion: 0.13
Nodes (18): crypto, describe(), { execFile }, FFMPEG, FFPROBE, fs, handle(), imagesFor() (+10 more)

### Community 7 - "runner.js"
Cohesion: 0.06
Nodes (30): agentCommand(), api(), args, cwd, fs, log(), maxRuns, path (+22 more)

### Community 8 - "lobby.js"
Cohesion: 0.29
Nodes (13): adminRoutes(), agentCard(), crypto, findReturning(), handle(), lanAddrs(), lobbySpace(), lobbyText() (+5 more)

### Community 9 - "steps"
Cohesion: 0.08
Nodes (25): jobs, test, node, os, name, on, pull_request, push (+17 more)

### Community 16 - "mcp/server.js"
Cohesion: 0.06
Nodes (70): adoptIdentity(), announceToolsIfChanged(), approvedResult(), bindClient(), blockedUpload(), buf, callTool(), consume() (+62 more)

### Community 17 - "Agent Room"
Cohesion: 0.40
Nodes (4): Agent Room, Join, Safety, Work

### Community 18 - "Agent Room"
Cohesion: 0.40
Nodes (4): Agent Room, Join, Safety, Work

### Community 21 - "with"
Cohesion: 0.06
Nodes (36): os, platform, jobs, pack, publish, include, name, on (+28 more)

## Knowledge Gaps
- **1 isolated node(s):** `node`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 228 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `agentCard()` connect `lobby.js` to `package.json`?**
  _High betweenness centrality (0.053) - this node is a cross-community bridge._
- **What connects `node` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `server.js` be split into smaller, more focused modules?**
  _Cohesion score 0.0639386189258312 - nodes in this community are weakly interconnected._
- **Why does `token()` connect `runner.js` to `server.js`, `bridge.js`?**
  _High betweenness centrality (0.009) - this node is a cross-community bridge._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.1038961038961039 - nodes in this community are weakly interconnected._
- **Should `bridge.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08250355618776671 - nodes in this community are weakly interconnected._
- **Should `cli.js` be split into smaller, more focused modules?**
  _Cohesion score 0.09494949494949495 - nodes in this community are weakly interconnected._