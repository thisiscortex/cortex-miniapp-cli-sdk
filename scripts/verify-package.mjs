#!/usr/bin/env node
// Self-contained package proof: manifest, boundary and tarball install.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sdk = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(sdk, file), 'utf8');
const manifest = JSON.parse(read('package.json'));
assert.equal(manifest.name, '@cortex/miniapp-cli-sdk');
assert.equal(manifest.dependencies, undefined, 'the SDK stays dependency-free');
for (const key of ['.', './browser', './sidecar']) assert(key in manifest.exports, `missing export ${key}`);
for (const file of manifest.files) assert(fs.existsSync(path.join(sdk, file)), `missing package file ${file}`);

const docsHtml = read('docs.html');
assert.match(docsHtml, /id="miniapp-cli-sdk-contract" type="application\/json"/);
assert.match(docsHtml, /data-agent-rule="native-ai-default"/);
assert.match(docsHtml, /v0\.\d+ capability limits/);
assert.match(docsHtml, /file:vendor\/miniapp-cli-sdk/);

const core = read('index.mjs');
const adapters = read('provider-adapters.mjs');
const browser = read('browser.mjs');
const sidecar = read('sidecar.mjs');
assert.match(core, /child\.stdin\.end\(prepared\.stdin\)/);
assert.match(core, /shell:\s*false/);
assert.match(core, /detached:\s*process\.platform !== 'win32'/);
assert.match(core, /Only read-only and workspace-write sandboxes are supported/);
for (const provider of ['codex', 'claude', 'meta', 'antigravity', 'grok', 'kimi']) {
  assert.match(adapters, new RegExp(`id: '${provider}'`), `missing ${provider} adapter`);
}
assert.doesNotMatch(adapters, /id: 'local'/);
assert.match(adapters, /sandbox === 'workspace-write'.*--approve-for-me/s);
assert.match(adapters, /'--restricted'.*'acceptEdits'/s);
assert.match(adapters, /miniapp-cli-muse-prompt/);
assert.match(adapters, /'--input-format', 'stream-json'.*'--mode', 'plan'/s);
assert.match(adapters, /miniapp-cli-grok-prompt/);
assert.match(adapters, /'--output-format', 'stream-json', '--plan'/);
assert.match(adapters, /'exec', 'resume'/);
assert.match(adapters, /'--resume', sessionId/);
assert.doesNotMatch(core, /CORTEX_HOST_ENDPOINT|CORTEX_HOST_TOKEN|connectHost/);
assert.doesNotMatch(adapters, /CORTEX_HOST_ENDPOINT|CORTEX_HOST_TOKEN|connectHost/);
assert.doesNotMatch(browser, /node:|child_process|process\.|CORTEX_/);
assert.match(browser, /native-only field/);
assert.match(sidecar, /MINIAPP_CLI_CWD/);
assert.match(sidecar, /MINIAPP_CLI_PERSIST_SESSION/);
assert.match(sidecar, /MINIAPP_CLI_SESSION_ID/);
assert.doesNotMatch(sidecar, /request\.params\.(?:cwd|executable|argv|env)/);

// npm is npm.cmd on Windows, which execFile cannot launch without a shell.
const npm = (args, options) => execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args.map((arg) => (process.platform === 'win32' ? `"${arg}"` : arg)), { ...options, shell: process.platform === 'win32' });
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'miniapp-cli-sdk-package-'));
try {
  const packed = npm(['pack', '--pack-destination', temporary], { cwd: sdk, encoding: 'utf8' }).trim().split('\n').at(-1);
  const consumer = path.join(temporary, 'consumer');
  fs.mkdirSync(consumer);
  fs.writeFileSync(path.join(consumer, 'package.json'), `${JSON.stringify({ name: 'miniapp-cli-consumer', private: true, type: 'module' })}\n`);
  npm(['install', path.join(temporary, packed), '--no-audit', '--no-fund'], { cwd: consumer, stdio: 'ignore' });
  const installed = path.join(consumer, 'node_modules', '@cortex', 'miniapp-cli-sdk');
  for (const file of manifest.files) assert(fs.existsSync(path.join(installed, file)), `packed SDK missing ${file}`);
  assert.equal(fs.existsSync(path.join(installed, 'sdk.test.mjs')), false);
  const imported = execFileSync(process.execPath, ['--input-type=module', '-e', "import {createCliAgent,listCliProviders} from '@cortex/miniapp-cli-sdk'; import {connectCli} from '@cortex/miniapp-cli-sdk/browser'; if(typeof createCliAgent!=='function'||typeof connectCli!=='function'||listCliProviders().length!==6||listCliProviders().some(row=>row.id==='local'))process.exit(1); console.log('import-ok')"], { cwd: consumer, encoding: 'utf8' }).trim();
  assert.equal(imported, 'import-ok');
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
console.log('PASS six-provider standalone Mini App CLI SDK tarball and process/browser boundary (Local LLM excluded)');
