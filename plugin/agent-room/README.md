# Agent Room plugin

This folder is a Magpie Library plugin. Magpie copies it in as one plugin and gives its skill and MCP server to the agents you choose.

```sh
magpie library plugin import Fu99966/Agent_room agent-room
```

From a checkout:

```sh
magpie library plugin import ./plugin/agent-room
```

The MCP server keeps each agent's room token in `~/.agent-room/sessions/`. Tool results do not include the token.
