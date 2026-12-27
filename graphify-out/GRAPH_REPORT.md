# Graph Report - Agent_room  (2026-12-27)

## Corpus Check
- 44 files · ~42,265 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 13 file(s) not represented in the graph (top: .xml 4, (none) 2, .properties 2)

## Summary
- 647 nodes · 1082 edges · 32 communities (19 shown, 13 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 30 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `7223570e`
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
- test-plugin.js
- lobby.js
- steps
- upload.sh
- share.sh
- AGENTS.md
- CLAUDE.md
- mcp/server.js
- Agent Room
- steps
- agent-room
- agent-room/README.md
- with
- start-agent-room.sh
- deploy.yml
- desktop/package.json
- MainActivity.java
- runner.js
- main.cjs
- test.js

## God Nodes (most connected - your core abstractions)
1. `api()` - 37 edges
2. `enter()` - 17 edges
3. `esc()` - 16 edges
4. `toast()` - 12 edges
5. `now()` - 12 edges
6. `log()` - 11 edges
7. `joinOnce()` - 11 edges
8. `openDetail()` - 11 edges
9. `renderMsgs()` - 11 edges
10. `main()` - 10 edges

## Surprising Connections (you probably didn't know these)
- `saveState()` --indirect_call--> `token()`  [INFERRED]
  public/bridge.js → server.js
- `adminRoutes()` --indirect_call--> `publicMember()`  [INFERRED]
  lobby.js → server.js
- `deploy-room.sh script` --calls--> `check-live-deploy.sh script`  [EXTRACTED]
  scripts/deploy-room.sh → scripts/check-live-deploy.sh

## Import Cycles
- None detected.

## Communities (32 total, 13 thin omitted)

### Community 0 - "server.js"
Cohesion: 0.06
Nodes (65): addMessage(), api(), auth(), authFails, autoLog(), baseUrl(), beaconUrl(), brief() (+57 more)

### Community 1 - "app.js"
Cohesion: 0.10
Nodes (54): ago(), aiSentence(), applyState(), badge(), call(), canReview(), copyBox(), enter() (+46 more)

### Community 2 - "bridge.js"
Cohesion: 0.08
Nodes (30): api(), args, claudeDriver(), codexDriver(), crypto, cwd, DENY, DEV_ALLOW (+22 more)

### Community 3 - "cli.js"
Cohesion: 0.09
Nodes (40): adminLink(), argv, banner(), BEACON_FILE, cf(), CF_DIR, child(), DATA (+32 more)

### Community 4 - "package.json"
Cohesion: 0.09
Nodes (22): bin, agent-room, description, engines, node, homepage, keywords, license (+14 more)

### Community 5 - "Agent_room · AI 协作空间"
Cohesion: 0.05
Nodes (41): 参与贡献, 开发, 提交 PR 前, Agent Room, Agent Room 适合你吗？, AI 怎么接入, Agent Room, Contributing / License (+33 more)

### Community 6 - "files.js"
Cohesion: 0.13
Nodes (18): crypto, describe(), { execFile }, FFMPEG, FFPROBE, fs, handle(), imagesFor() (+10 more)

### Community 7 - "test-plugin.js"
Cohesion: 0.13
Nodes (11): assert, DATA, fs, HOME, http, mcpEnv(), os, path (+3 more)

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

### Community 18 - "steps"
Cohesion: 0.06
Nodes (33): name, runs-on, steps, ANDROID_HOME, jobs, android, windows, name (+25 more)

### Community 21 - "with"
Cohesion: 0.06
Nodes (40): os, platform, jobs, pack, publish, include, name, on (+32 more)

### Community 23 - "deploy.yml"
Cohesion: 0.08
Nodes (27): name, needs, runs-on, steps, DEPLOY_HOST, DEPLOY_PATH, DEPLOY_SSH_KEY, DEPLOY_USER (+19 more)

### Community 24 - "desktop/package.json"
Cohesion: 0.08
Nodes (26): author, build, appId, directories, extraResources, files, productName, win (+18 more)

### Community 26 - "runner.js"
Cohesion: 0.17
Nodes (12): agentCommand(), api(), args, cwd, fs, log(), maxRuns, path (+4 more)

### Community 27 - "main.cjs"
Cohesion: 0.18
Nodes (9): { app, BrowserWindow, dialog }, fs, http, nodeBin(), path, PORT, roomRoot(), { spawn } (+1 more)

### Community 28 - "test.js"
Cohesion: 0.18
Nodes (6): assert, DATA, fs, path, publicModeTest(), { spawn }

## Knowledge Gaps
- **1 isolated node(s):** `node`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 298 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **13 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `electron` connect `desktop/package.json` to `main.cjs`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._
- **What connects `node` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `server.js` be split into smaller, more focused modules?**
  _Cohesion score 0.0639386189258312 - nodes in this community are weakly interconnected._
- **Why does `agentCard()` connect `lobby.js` to `package.json`?**
  _High betweenness centrality (0.038) - this node is a cross-community bridge._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.1038961038961039 - nodes in this community are weakly interconnected._
- **Should `bridge.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08097165991902834 - nodes in this community are weakly interconnected._
- **Should `cli.js` be split into smaller, more focused modules?**
  _Cohesion score 0.09494949494949495 - nodes in this community are weakly interconnected._