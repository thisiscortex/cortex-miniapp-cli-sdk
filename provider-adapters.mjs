import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PROVIDER_ORDER = ['codex', 'claude'];
const CORTEX_CODEX_PEER_DIR = path.join(os.tmpdir(), 'cortex-codex-held-threads');
const CODEX_THREAD_ID = /^[0-9a-z-]{8,80}$/i;

function processAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error?.code === 'EPERM'; }
}

function liveCortexHolderMarkers(sessionId) {
  let names;
  try { names = fs.readdirSync(CORTEX_CODEX_PEER_DIR); }
  catch { return []; }
  const prefix = `${sessionId}.`;
  const markers = [];
  for (const name of names) {
    if (!name.startsWith(prefix) || !name.endsWith('.held')) continue;
    const pid = Number(name.slice(prefix.length, -'.held'.length));
    const file = path.join(CORTEX_CODEX_PEER_DIR, name);
    if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && processAlive(pid)) markers.push(file);
    else { try { fs.unlinkSync(file); } catch { /* stale marker already gone */ } }
  }
  return markers;
}

async function requestIdleCortexWriterRelease(sessionId, signal) {
  if (!CODEX_THREAD_ID.test(sessionId) || !liveCortexHolderMarkers(sessionId).length) return;
  const request = path.join(CORTEX_CODEX_PEER_DIR, `${sessionId}.release`);
  try { fs.writeFileSync(request, String(process.pid), { mode: 0o600 }); }
  catch { return; }
  try {
    for (let waited = 0; waited < 8_000; waited += 100) {
      if (signal?.aborted) return;
      await new Promise(resolve => setTimeout(resolve, 100));
      if (!liveCortexHolderMarkers(sessionId).length) return;
      if (!fs.existsSync(request)) return;
    }
  } finally {
    try { fs.unlinkSync(request); } catch { /* holder already cleared it */ }
  }
}

function providerEvent(name) {
  return { type: 'provider.event', name: String(name || 'unknown').slice(0, 120) };
}

function startMessage(state, emit) {
  if (state.messageStarted) return;
  state.messageStarted = true;
  emit({ type: 'message.started' });
}

function completeMessage(state, emit, value = state.text) {
  if (typeof value === 'string') state.text = value;
  if (!state.messageStarted && !state.text) return;
  startMessage(state, emit);
  emit({ type: 'message.completed', text: state.text });
  state.messageStarted = false;
}

function toolEvent(phase, kind) {
  return {
    type: phase === 'started' ? 'tool.started' : 'tool.completed',
    tool: { kind: String(kind || 'unknown').slice(0, 80) },
  };
}

function usageObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function textContent(value) {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value.map(part => {
    if (typeof part === 'string') return part;
    if (!part || typeof part !== 'object') return '';
    if (typeof part.text === 'string') return part.text;
    if (typeof part.content === 'string') return part.content;
    return '';
  }).join('');
}

const codex = {
  id: 'codex',
  label: 'Codex',
  executable: 'codex',
  sandboxes: ['read-only', 'workspace-write'],
  ephemeral: true,
  beforeRun({ sessionId, signal }) {
    return sessionId ? requestIdleCortexWriterRelease(sessionId, signal) : undefined;
  },
  args({ sandbox, model, ignoreUserConfig, ephemeral, sessionId }) {
    if (sessionId) {
      const args = ['exec', 'resume', '--json', '--skip-git-repo-check'];
      if (ignoreUserConfig) args.push('--ignore-user-config', '--ignore-rules');
      args.push(
        '-c', `sandbox_mode="${sandbox}"`,
        '-c', 'approval_policy="never"',
      );
      if (model) args.push('--model', model);
      args.push(sessionId, '-');
      return args;
    }
    const args = ['exec', '--json', '--color', 'never', '--skip-git-repo-check'];
    if (sandbox === 'workspace-write') args.push('--approve-for-me');
    else args.push('--sandbox', 'read-only');
    if (ignoreUserConfig) args.push('--ignore-user-config', '--ignore-rules');
    if (ephemeral) args.push('--ephemeral');
    if (model) args.push('--model', model);
    args.push('-');
    return args;
  },
  stdin(prompt) { return prompt; },
  exitError(code, stderr) {
    if (/thread(?:-store)? conflict:[\s\S]*already has an active writer/i.test(stderr)) {
      const error = new Error('This Codex session is active in Cortex or another Codex client. Wait for its turn to finish, then retry.');
      error.code = 'session_busy';
      error.status = 409;
      return error;
    }
    return null;
  },
  normalize(raw, state, emit, redact) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.type !== 'string') return;
    if (raw.type === 'thread.started') {
      state.sessionId = typeof raw.thread_id === 'string' ? raw.thread_id : null;
      emit({ type: 'session.started', sessionId: state.sessionId });
      return;
    }
    if (raw.type === 'turn.started') { emit({ type: 'turn.started' }); return; }
    if (raw.type === 'turn.completed') {
      state.usage = usageObject(raw.usage);
      state.completed = true;
      emit({ type: 'turn.completed', usage: state.usage });
      return;
    }
    if (raw.type === 'turn.failed' || raw.type === 'error') {
      emit({ type: 'turn.failed', message: redact(raw.message || raw.error?.message || 'The Codex turn failed.').slice(0, 4000) });
      return;
    }
    const item = raw.item && typeof raw.item === 'object' && !Array.isArray(raw.item) ? raw.item : null;
    if ((raw.type === 'item.started' || raw.type === 'item.completed') && item) {
      if (item.type === 'agent_message') {
        if (raw.type === 'item.started') startMessage(state, emit);
        else completeMessage(state, emit, typeof item.text === 'string' ? item.text : state.text);
      } else emit(toolEvent(raw.type === 'item.started' ? 'started' : 'completed', item.type));
      return;
    }
    emit(providerEvent(raw.type));
  },
};

const claude = {
  id: 'claude',
  label: 'Claude',
  executable: 'claude',
  sandboxes: ['read-only', 'workspace-write'],
  ephemeral: true,
  args({ sandbox, model, ignoreUserConfig, ephemeral, sessionId }) {
    const args = [
      '-p', ...(sessionId ? ['--resume', sessionId] : []),
      '--input-format', 'text', '--output-format', 'stream-json', '--verbose',
      '--permission-prompts', 'none', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--no-chrome', '--restricted', '--permission-mode', sandbox === 'read-only' ? 'plan' : 'acceptEdits',
      '--tools', sandbox === 'read-only' ? 'Read,Glob,Grep' : 'Read,Glob,Grep,Edit,Write',
    ];
    if (ignoreUserConfig) args.push('--safe-mode');
    if (ephemeral) args.push('--no-session-persistence');
    if (model) args.push('--model', model);
    return args;
  },
  stdin(prompt) { return prompt; },
  normalize(raw, state, emit, redact) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.type !== 'string') return;
    if (raw.type === 'system' && raw.subtype === 'init') {
      state.sessionId = typeof raw.session_id === 'string' ? raw.session_id : null;
      emit({ type: 'session.started', sessionId: state.sessionId });
      emit({ type: 'turn.started' });
      return;
    }
    if (raw.type === 'assistant') {
      const content = Array.isArray(raw.message?.content) ? raw.message.content : [];
      const text = textContent(content.filter(part => part?.type === 'text'));
      for (const part of content) if (part?.type === 'tool_use') emit(toolEvent('started', part.name || 'tool'));
      if (text) completeMessage(state, emit, text);
      return;
    }
    if (raw.type === 'result') {
      if (typeof raw.session_id === 'string') state.sessionId = raw.session_id;
      state.usage = usageObject(raw.usage);
      if (raw.is_error === true || raw.subtype === 'error' || raw.terminal_reason === 'api_error') {
        emit({ type: 'turn.failed', message: redact(raw.result || raw.error || 'The Claude turn failed.').slice(0, 4000) });
        return;
      }
      if (typeof raw.result === 'string') completeMessage(state, emit, raw.result);
      state.completed = true;
      emit({ type: 'turn.completed', usage: state.usage });
      return;
    }
    emit(providerEvent(`${raw.type}${raw.subtype ? `.${raw.subtype}` : ''}`));
  },
};

const adapters = Object.freeze({ codex, claude });

export const CLI_PROVIDERS = Object.freeze([...PROVIDER_ORDER]);

export function providerAdapter(provider) {
  return adapters[provider] || null;
}

export function providerCatalog() {
  return PROVIDER_ORDER.map(id => {
    const adapter = adapters[id];
    return Object.freeze({
      id,
      label: adapter.label,
      executable: adapter.executable,
      sandboxes: Object.freeze([...adapter.sandboxes]),
      ephemeral: adapter.ephemeral,
      persistentSessions: true,
      streaming: true,
    });
  });
}
