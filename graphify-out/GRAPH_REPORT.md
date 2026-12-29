# Graph Report - Agent_room  (2026-12-29)

## Corpus Check
- 44 files · ~44,694 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 13 file(s) not represented in the graph (top: .xml 4, (none) 2, .properties 2)

## Summary
- 710 nodes · 1193 edges · 33 communities (21 shown, 12 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 29 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `c6f5f43b`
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
- steps
- agent-room
- agent-room/README.md
- with
- start-agent-room.sh
- deploy.yml
- desktop/package.json
- MainActivity.java
- test-plugin.js
- main.cjs
- test.js
- pack-release.sh

## God Nodes (most connected - your core abstractions)
1. `api()` - 37 edges
2. `enter()` - 17 edges
3. `MainActivity` - 16 edges
4. `esc()` - 16 edges
5. `now()` - 12 edges
6. `toast()` - 12 edges
7. `with` - 12 edges
8. `openDetail()` - 11 edges
9. `renderMsgs()` - 11 edges
10. `joinOnce()` - 11 edges

## Surprising Connections (you probably didn't know these)
- `saveState()` --indirect_call--> `token()`  [INFERRED]
  public/bridge.js → server.js
- `adminRoutes()` --indirect_call--> `publicMember()`  [INFERRED]
  lobby.js → server.js
- `deploy-room.sh script` --calls--> `check-live-deploy.sh script`  [EXTRACTED]
  scripts/deploy-room.sh → scripts/check-live-deploy.sh

## Import Cycles
- None detected.

## Communities (33 total, 12 thin omitted)

### Community 0 - "server.js"
Cohesion: 0.06
Nodes (66): addMessage(), api(), auth(), authFails, autoLog(), baseUrl(), beaconUrl(), brief() (+58 more)

### Community 1 - "app.js"
Cohesion: 0.10
Nodes (54): ago(), aiSentence(), applyState(), badge(), call(), canReview(), copyBox(), enter() (+46 more)

### Community 2 - "bridge.js"
Cohesion: 0.08
Nodes (29): api(), args, claudeDriver(), codexDriver(), crypto, cwd, DENY, DEV_ALLOW (+21 more)

### Community 3 - "cli.js"
Cohesion: 0.09
Nodes (41): adminLink(), argv, banner(), BEACON_FILE, BEHIND_PROXY, cf(), CF_DIR, child() (+33 more)

### Community 4 - "package.json"
Cohesion: 0.09
Nodes (22): bin, agent-room, description, engines, node, homepage, keywords, license (+14 more)

### Community 5 - "Agent_room · AI 协作空间"
Cohesion: 0.05
Nodes (41): 参与贡献, 开发, 提交 PR 前, Agent Room, Agent Room 适合你吗？, AI 怎么接入, Agent Room, Contributing / License (+33 more)

### Community 6 - "files.js"
Cohesion: 0.14
Nodes (18): crypto, describe(), { execFile }, FFMPEG, FFPROBE, fs, handle(), imagesFor() (+10 more)

### Community 7 - "runner.js"
Cohesion: 0.16
Nodes (13): agentCommand(), api(), args, cwd, fs, log(), maxRuns, path (+5 more)

### Community 8 - "lobby.js"
Cohesion: 0.26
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
Cohesion: 0.11
Nodes (22): name, runs-on, steps, ANDROID_HOME, jobs, android, windows, env (+14 more)

### Community 21 - "with"
Cohesion: 0.06
Nodes (44): name, runs-on, steps, ANDROID_HOME, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD, ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD (+36 more)

### Community 23 - "deploy.yml"
Cohesion: 0.06
Nodes (31): concurrency, cancel-in-progress, group, name, needs, runs-on, steps, DEPLOY_HOST (+23 more)

### Community 24 - "desktop/package.json"
Cohesion: 0.08
Nodes (26): author, build, appId, directories, extraResources, files, productName, win (+18 more)

### Community 25 - "MainActivity.java"
Cohesion: 0.06
Nodes (4): MainActivity, WebChromeClient, WebViewClient, WebViewClient

### Community 26 - "test-plugin.js"
Cohesion: 0.13
Nodes (11): assert, DATA, fs, HOME, http, mcpEnv(), os, path (+3 more)

### Community 27 - "main.cjs"
Cohesion: 0.16
Nodes (13): { app, BrowserWindow, dialog }, findExistingRoom(), fs, gotLock, http, nodeBin(), path, probeRoom() (+5 more)

### Community 28 - "test.js"
Cohesion: 0.17
Nodes (6): assert, DATA, fs, path, publicModeTest(), { spawn }

### Community 32 - "pack-release.sh"
Cohesion: 0.10
Nodes (21): name, on, pull_request, push, workflow_dispatch, permissions, contents, branches (+13 more)

## Knowledge Gaps
- **1 isolated node(s):** `node`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 322 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **12 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `electron` connect `desktop/package.json` to `main.cjs`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **What connects `node` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `server.js` be split into smaller, more focused modules?**
  _Cohesion score 0.0629399585921325 - nodes in this community are weakly interconnected._
- **Why does `agentCard()` connect `lobby.js` to `package.json`?**
  _High betweenness centrality (0.032) - this node is a cross-community bridge._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.1038961038961039 - nodes in this community are weakly interconnected._
- **Should `bridge.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08250355618776671 - nodes in this community are weakly interconnected._
- **Should `cli.js` be split into smaller, more focused modules?**
  _Cohesion score 0.0927536231884058 - nodes in this community are weakly interconnected._