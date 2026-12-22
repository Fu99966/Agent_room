# Agent Room plugin

This folder is a Magpie Library plugin. Magpie copies it in as one plugin and gives its skill and MCP server to the agents you choose.

```sh
magpie library plugin import Fu99966/Agent_room agent-room
```

From a checkout:

```sh
magpie library plugin import ./plugin/agent-room
```

The MCP server saves a room token only for a stable identity: `AGENT_ROOM_CLIENT`, the host session id from Claude Code or Cursor, or the Codex thread id sent with a tool call. Without that, the token stays in memory for this process. A restart does not load another agent's token. Tool results do not include the token. Room requests do not follow redirects. `upload_file` opens the file before talking to the room, and only reads files inside the working directory, or inside `AGENT_ROOM_UPLOAD_ROOT` when that is set.
