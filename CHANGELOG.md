# Changelog

Versions follow semver (0.x: a minor bump may break; the CHANGELOG says so).
A published tag is immutable. Cortex pins exactly one tag.

## 0.5.0

Computer use (additive; no existing export or event changed).

- New export `./computer-use`: `cuaDriverStatus`, `ensureCuaDriver`, `removeCuaDriver`,
  `checkComputerPermissions`, `listRunningApps`, `openComputerPermissionSettings`.
- `createCliAgent({ computerUse })` attaches a host-brokered `computer_use` MCP tool
  (Codex and Claude). New `capabilities.computerUse`, `status().computerUse`,
  `agent.stopComputer()` and the arg-free `computer.action` event.
- Sidecar: `MINIAPP_CLI_COMPUTER_USE`, `MINIAPP_CLI_COMPUTER_DATA_DIR` and a
  `computerStop` method. Browser client: `stopComputer()` (lowers authority only).
- The driver is the pinned cua-driver-rs 0.19.3 (hash-verified, signature-checked on
  macOS), started bounded and embedded as a direct child of the host process.

## 0.4.0

First release from this repository. Content is identical to
`packages/miniapp-cli-sdk` at Cortex `6ff6b38c` (extracted with history).
Six providers (codex, claude, meta, antigravity, grok, kimi), process core,
browser transport and fixed-authority sidecar.
