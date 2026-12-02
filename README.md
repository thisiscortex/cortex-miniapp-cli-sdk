# @cortex/miniapp-cli-sdk

Open `docs.html` for the self-contained developer and coding-agent reference.

Standalone Mini Apps can call a locally installed agent CLI without launching
or authenticating through Cortex. Version **0.3.0** provides one normalized
contract for Codex and Claude.

| Provider | Native stream | Qualified authority | Ephemeral provider session |
| --- | --- | --- | --- |
| `codex` | `codex exec --json` | read-only, workspace-write | yes |
| `claude` | Claude `stream-json` | restricted read-only, file-edit workspace-write | yes |

`listCliProviders()` returns this static capability catalog without launching a
CLI. `agent.status()` resolves the chosen executable and reports its real
version and capabilities. Authentication remains owned by that CLI.

## Process-side core

Use this only in an Electron main process, Node/Bun sidecar, worker, or other
trusted native process:

```js
import { createCliAgent } from '@cortex/miniapp-cli-sdk';

const agent = createCliAgent({
  provider: 'claude',
  cwd: appProjectDirectory,
  sandbox: 'read-only', // or workspace-write after your own native approval
  persistSession: true,
  // sessionId: savedSessionId, // restore after an app relaunch
});

const result = await agent.run(
  { prompt: 'Summarize the current project.' },
  { signal, onEvent: event => nativeWindow.send('miniapp-cli:event', event) },
);
console.log(result.text);
console.log(agent.session()); // provider-owned ID for app persistence
```

The SDK resolves the user's existing provider executable and uses that CLI's own
login. It does not need Cortex, a Cortex token, or the Cortex App SDK. Prompts
go through stdin/NDJSON, never argv. The default is `read-only`; adapters disable
or narrow custom tools, MCPs, memory and imported compatibility configuration
where the provider exposes such controls. It launches with no shell, bounds
prompt/output/event sizes, normalizes events, redacts errors, refuses
danger-full-access, permits one owned run at a time, and Stop terminates the
process group.

`workspace-write` is native authority. Each qualified adapter fixes its own
bounded policy: Codex sandbox review or Claude restricted file-edit tools. A Mini App
should expose write authority only after its own explicit OS-native disclosure
and bind the decision to the exact app revision/cwd. Never accept provider,
`cwd`, executable, argv, environment, or sandbox from renderer/model output.

Sessions remain ephemeral by default. `persistSession:true` omits Codex
`--ephemeral` / Claude `--no-session-persistence`, remembers the provider ID
from the first turn, and automatically resumes that same ID on later `run()`
calls. Save `result.sessionId` in app-owned native storage and pass it back as
process-side `sessionId` after relaunch. The renderer can observe an ID returned
by the provider but cannot choose which session is resumed.

Persistent turns use the provider's ordinary `~/.codex/sessions` or
`~/.claude/projects` transcript. Cortex already indexes those stores, so the
chat appears in Cortex under the same provider and cwd and can be continued
there without importing or copying history. The SDK calls no Cortex API and
writes no Cortex session state. If a running Cortex process is only keeping the
same Codex thread warm, the SDK uses its owner-only local writer-lock protocol
to request an idle handoff before resume; Cortex remains optional.
`ephemeral:true` remains the inverse compatibility option.

## Electron and Tauri

- **Electron:** import the process core in main, fix the provider and authority
  there, then expose only `status`, `run`, `cancel`, and normalized events
  through a context-isolated preload.
- **Tauri:** ship `sidecar.mjs` with Node 20+ or compile it with Bun. Set fixed
  `MINIAPP_CLI_PROVIDER`, `MINIAPP_CLI_CWD`, and `MINIAPP_CLI_SANDBOX` from Rust.
  Set `MINIAPP_CLI_PERSIST_SESSION=1` and optionally
  `MINIAPP_CLI_SESSION_ID=<provider-id>` for a resumable session,
  then exchange newline-delimited JSON over stdio. The page never receives the
  child process, executable path, environment, or provider auth.

Sidecar requests are:

```json
{"id":"run-1","method":"status","params":{}}
{"id":"run-2","method":"run","params":{"prompt":"Reply briefly."}}
{"id":"cancel-1","method":"cancel","params":{"requestId":"run-2"}}
```

Events arrive as `{"id":"run-2","type":"event","event":{...}}`, followed by
one `ok:true` result or bounded `ok:false` error.

## Browser client

`@cortex/miniapp-cli-sdk/browser` is Node-free. Give it an app-owned transport
implemented by Electron preload or Tauri commands:

```js
import { connectCli } from '@cortex/miniapp-cli-sdk/browser';

const cli = connectCli(window.miniAppCli);
if (!cli) throw new Error('Native CLI bridge unavailable');
const result = await cli.run({ prompt: 'Reply exactly OK.' }, { onEvent });
```

The browser contract rejects native-only fields, including a renderer-supplied
provider. The SDK never invokes a Cortex API or silently falls back to a Cortex
bridge; its only optional coordination is the local Codex writer-lock handoff.
