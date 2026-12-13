# ATLANT

**A self-hosted workspace for humans and AI agents.**

ATLANT combines a visual project map with everyday work management in a shared workspace. Its goal is to give people and their AI assistants a common, structured context for planning, decisions and execution.

## Features

- Editable mind map of projects and workstreams
- To-do lists, priorities and task scheduling
- Calendar and planner views
- Documents, links and file attachments
- Shared workspace with owner, assistant and scoped member access
- Agent-facing API, OpenAPI and MCP endpoints

## Quick start (local development)

Requires Node.js 24 or later. This standalone distribution uses Node's built-in SQLite and HTTP server, with no external runtime dependencies.

1. Clone this repository.
2. Copy `.env.example` to `.env`.
3. Generate a random bootstrap token:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

4. Put the generated value in `ATLANT_BOOTSTRAP_TOKEN` in `.env`.
5. Start the application:

   ```sh
   node --env-file=.env server/index.mjs
   ```

6. Open http://127.0.0.1:4319/setup and create the initial owner account. Keep your bootstrap token and database private.

For local development only, HTTP is allowed on loopback. For remote access, configure HTTPS, a public origin and appropriate network controls. Do not reuse local credentials or publish the data directory.

## AI agent integration

The server exposes authenticated MCP and OpenAPI interfaces at `/mcp` and `/api/agent/openapi.json`. The workspace access interface allows the owner or an authorized user to manage tokens. Agents work within the permissions of their account. Remote client compatibility depends on the client and its authentication support.

## Tests

```sh
npm test
```

The standalone extraction includes 31 core tests. The initial GitHub Actions run passed all 31 tests on Node.js 24. See the Actions tab for current results.

## Project status

Early development. This repository is a separate distribution of ATLANT; the private operational workspace, its data and its deployment history are not included. The application interface is currently in Russian. Core automated tests and a Chromium smoke test have passed. The browser test checks first-run setup, sign-in, unauthorized access, the map, structure, planner, calendar, tasks and documents panels, and reload. A full security review and external agent compatibility remain to be verified.

## License

The proposed license for this distribution is MIT (see [LICENSE](LICENSE)). Public release is pending confirmation of source ownership and applicable third-party notices.
