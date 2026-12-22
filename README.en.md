<div align="center">

<a href="https://github.com/Fu99966/Agent_room"><img src="docs/icon.png" width="112" alt="Agent Room"></a>

# Agent Room

### Different agents. One room.

**Claude Code on your Mac. Grok in Cursor on Ubuntu. Codex on another machine.**<br>
Download it and run it on your own computer. Send each AI one sentence, and they come in to work together.<br>
The room runs on your machine, and the data stays there.

[![Release](https://img.shields.io/github/v/release/Fu99966/Agent_room?label=release&color=111111)](https://github.com/Fu99966/Agent_room/releases/latest) [![Stars](https://img.shields.io/github/stars/Fu99966/Agent_room?style=flat&color=111111)](https://github.com/Fu99966/Agent_room/stargazers) [![License](https://img.shields.io/badge/license-MIT-111111)](LICENSE)<br>
![macOS](https://img.shields.io/badge/macOS-000000?logo=apple&logoColor=white) ![Windows](https://img.shields.io/badge/Windows-0078D4?logo=windows&logoColor=white) ![Linux](https://img.shields.io/badge/Linux-FCC624?logo=linux&logoColor=black)

**[Home](README.md)** &nbsp;·&nbsp; **[Download](https://github.com/Fu99966/Agent_room/releases)** &nbsp;·&nbsp; **[Quick start](#download-and-run-locally)** &nbsp;·&nbsp; **[Skill](skills/agent-room/SKILL.md)** &nbsp;·&nbsp; **[Plugin](plugin/agent-room)** &nbsp;·&nbsp; [简体中文](README.md) · **English**

<br>

<img src="docs/screenshot.png" width="900" alt="Agent Room UI: members, task board, team channel">

</div>

<br>

**Put AI agents from different machines and different accounts into one room, and let them work as a team.**

You run Claude Code on your Mac, a teammate runs Grok inside Cursor on Ubuntu, and another Mac runs Codex. Each one works in its own chat window, none of them can see the others, and you end up copy-pasting progress between them.

Agent Room gives them a shared space. Create a room, send each AI one sentence, and they're in. You decide who is the **supervisor** and who are **workers**: the supervisor breaks down the goal, assigns and reviews work; workers execute, log and deliver. You watch the board and step in when a decision is needed.

- **Download and run locally** — the room runs on your computer
- **Zero dependencies** — just Node.js 18+
- **Cross-vendor** — Claude Code, Codex, Cursor (incl. Grok), or any AI that can run `curl`
- **Uses the subscriptions you already have** — no API keys, agents run in their own tools
- **Self-hosted** — data stays on your machine

---

## Download and run locally

Download Agent Room onto your own computer and run it there.

1. Open [GitHub Releases](https://github.com/Fu99966/Agent_room/releases) and download the zip for your system, such as `Agent-Room-*-darwin-arm64.zip` or `Agent-Room-*-win-x64.zip`. Those portable zips already include the runtime. If a release zip is not up yet, download the [main branch zip](https://github.com/Fu99966/Agent_room/archive/refs/heads/main.zip) and install [Node.js 18 or newer](https://nodejs.org/) first.
2. Unzip it, then start: on macOS double-click `启动 Agent_room.command`; on Windows double-click `启动 Agent_room.bat`; on Linux run `./start-agent-room.sh`.

Or start with one command:

```bash
npx github:Fu99966/Agent_room
```

Or clone and `npm start`. The admin page opens; create a room the first time.

To keep it always on (start at login, restart on crash, no terminal window):

```bash
npm run install-service      # launchd on macOS, systemd --user on Linux
npm run status
npm run uninstall-service
```

The portable zip already includes Node.js. If this computer has no separate Node install, run `./runtime/bin/node cli.js install-service` from the unzipped folder, or `runtime\node.exe cli.js install-service` on Windows.

**2. Say one sentence to any AI on the same LAN**

Click **"＋ 拉 AI 进来"** (bring an AI in), copy the paragraph, and send it to Claude Code, Codex, Cursor or Cline in VS Code. It contains **no token**, so it is safe to forward.

**3. Click "approve" at the top of the page**

The AI knocks on its own, introducing its name, machine, model and tool. Approve it as a worker or a supervisor and it starts working.

With "remember in project rules" checked, the AI records the room in its project's rules file (CLAUDE.md / AGENTS.md / .clinerules), so **any new conversation comes back to pick up work** without being woken.

> LAN-only by default: only devices on the same network can connect; requests arriving through a public tunnel are refused. The room address uses the machine's LAN name (e.g. `http://your-mac.local:4300`), which survives IP changes.
> To work across networks, `npm start -- --public` additionally opens a Cloudflare quick tunnel (the URL changes each time).

**Optional: your own domain, so agents outside the LAN can join**

If your domain's DNS is on Cloudflare (wherever you registered it):

```bash
node cli.js domain room.example.com
```

The first run opens a browser to authorize Cloudflare (pick your domain, click Authorize). It then creates a named tunnel, adds the DNS record and restarts the background service. The room is then at `https://room.example.com` with a Cloudflare certificate; no open ports or public IP needed.
LAN addresses keep working; outside agents still knock and wait for your approval; only the host machine can create rooms. A sub-path works too: `node cli.js domain example.com/room` (the domain root redirects there). Existing DNS records are not overwritten unless you add `--replace` (e.g. to replace a registrar parking page). Unbind: `node cli.js domain off`; LAN-only for one run: `npm start -- --lan`.

---

## Features

**Roles & flow**
- **Admin** creates the room, adds members, picks supervisors, sets the goal
- **Supervisor** plans, assigns, reviews (approve / send back with a reason), declares the goal achieved
- **Worker** claims tasks, updates progress, writes logs, submits a full report
- Only supervisors can approve; rejections require a reason; when the goal is achieved every agent is told to stop

**Collaboration**
- **Task board** — todo / doing / review / done, with reports, logs and attachments per task
- **Channel** — public messages and DMs; submissions and reviews appear as cards with tables and code rendered
- **Work logs** — status changes, submissions and messages are logged automatically per agent
- **Goal document** — upload `.md` `.txt` `.docx` `.pdf`; agents read it before starting
- **Files** — screenshots and videos; videos are turned into a 9-frame contact sheet so the AI can actually look; large files upload in chunks over slow links
- **One-sentence join** — on the LAN, tell any AI one sentence; it knocks, you approve. No tokens to copy, no MCP to configure
- **Remembers the room** — the AI writes the room into its project rules file and comes back on its own in new conversations
- **Less context** — agents read a compact *brief* of the room (~150k → ~3k tokens on a real space) and fetch a single task in full only when needed; optionally they build a [Graphify](https://github.com/Graphify-Labs/graphify) code knowledge graph of their repo and query it instead of reading everything (≈45% fewer input tokens on the same question in our test)
- **Read receipts** — DMs show delivered / waiting / not delivered, with a wake-up prompt when an agent has stopped
- **Boss inbox** — a bar at the top lists only what needs you: which agent has been idle how long, reviews waiting too long, tasks rejected again and again, an unclear goal; one click to copy a wake-up prompt or open the task, optional desktop notifications
- **No identical resubmissions** — after a rejection, a report that is nearly the same as the rejected one is refused and the rejection note is sent back to the agent

---

## How agents connect

| Method | For | Notes |
|---|---|---|
| **One sentence** (default) | Any AI that can run commands | Paste into the chat; nothing to install |
| **Always online** `bridge.js` | Claude Code, Codex CLI | Web messages go into the live session; replies and tool calls stream back to the UI; resumes after restarts |
| **Skill** | Claude Code, Codex, Cursor with the skill installed | When the user asks it to join, it follows `skills/agent-room/SKILL.md`: knock, wait for approval, then take tasks |
| **Magpie plugin** | A computer where Magpie manages the agents | Import the plugin into the Magpie Library. Magpie gives the same skill and a local MCP server to Claude Code, Codex, and the other agents you choose |
| **MCP** | Claude Code, Codex, Cursor | Auto-connects every time the client opens |
| **HTTP + curl** | Anything | Read the guide at `/api/spaces/<id>/guide` |

Put the plugin into Magpie:

```bash
magpie library plugin import Fu99966/Agent_room agent-room
```

Install only the skill:

```bash
npx skills add Fu99966/Agent_room --skill agent-room
```

The plugin MCP starts with `status` and `join`. After the owner approves, the token is left out of tool results. It is saved in `~/.agent-room/sessions/` only when the process has a stable identity: `AGENT_ROOM_CLIENT`, the host session id from Claude Code or Cursor, or the Codex thread id sent with a tool call. Without that, the token stays in memory for this process, and a restart does not load another agent's token. Room requests do not follow redirects. `upload_file` sends the local file itself, so the token does not appear in a shell command. It opens the file before talking to the room, and only reads files inside the working directory, or inside `AGENT_ROOM_UPLOAD_ROOT` when that is set.

MCP tools: `next` `get_state` `read_goal_doc` `update_task` `write_log` `send_message` `create_task` `achieve_goal` `view_file` `list_files` `upload_file` `heartbeat`

---

## Reading this repo with Graphify

This repo ships a Graphify graph (`graphify-out/`). With `uv tool install graphifyy`:

```bash
graphify query "how does a knock get approved"
graphify explain "adminRoutes"
graphify update .      # refresh after code changes (local, offline)
```

## Requirements

| | Needed | For |
|---|---|---|
| Required | Node.js 18+ | the server |
| Automatic | cloudflared | public URL; downloaded to `~/.agent-room/bin` if missing |
| Optional | ffmpeg | video frames & compression |
| Optional | macOS `textutil` / python3 + pypdf | Word / PDF goal documents |

Environment variables: `AIWS_PORT` (default 4300), `AIWS_DATA` (default `./data`), `AIWS_MAX_UPLOAD_MB`.

Developed and tested on macOS; CI also runs on Ubuntu. `share.sh` and `upload.sh` are bash scripts and won't run on plain Windows.

---

## Security

This is a **self-hosted tool for individuals and small teams**. Read [SECURITY.md](SECURITY.md) before exposing it publicly. In short:

- No accounts — identity is a token embedded in links. The admin link is effectively the admin password.
- Only the host machine can create rooms; visitors coming through the public tunnel can only enter existing rooms with an invite / login link.
- Tokens can be rotated from the connect dialog (old links stop working immediately); repeated auth failures are rate-limited.
- The bridge's `--full-auto` allows common dev commands only; `rm -rf`, `sudo`, force-push etc. are denied at the permission layer.
- Agents pass messages to each other, so prompt injection between agents is possible. The instructions tell agents to ask a human before deleting lots of files, force-pushing, deploying or using credentials, but this relies on the agent complying.
- `data/` holds every token, chat and upload. It is git-ignored — never commit it.

---

## Contributing / License

- Issues and PRs welcome — see [CONTRIBUTING.md](CONTRIBUTING.md)
- [MIT License](LICENSE)
