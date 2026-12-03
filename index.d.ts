export type CliProvider = 'codex' | 'claude' | 'meta' | 'antigravity' | 'grok' | 'kimi';
export type CliSandbox = 'read-only' | 'workspace-write';

export interface CliProviderCapabilities {
  sandboxes: readonly CliSandbox[];
  streaming: boolean;
  /** True only when the CLI can avoid provider-owned session persistence. */
  ephemeral: boolean;
  /** True when the SDK can create and resume provider-owned sessions. */
  persistentSessions: boolean;
}

export interface CliProviderDescriptor extends CliProviderCapabilities {
  id: CliProvider;
  label: string;
  executable: string;
}

export declare const CLI_PROVIDERS: readonly CliProvider[];
export declare function listCliProviders(): CliProviderDescriptor[];

export declare class CliSdkError extends Error {
  readonly code: string;
  readonly status: number;
}

export interface CliEvent {
  type: 'run.started' | 'session.started' | 'turn.started' | 'message.started' | 'message.delta' | 'message.completed' |
    'tool.started' | 'tool.completed' | 'turn.completed' | 'turn.failed' | 'provider.event' | 'run.finished';
  provider?: CliProvider;
  sessionId?: string | null;
  text?: string;
  usage?: Record<string, unknown> | null;
  tool?: { kind: string };
  name?: string;
  message?: string;
}

export interface CliRunResult {
  provider: CliProvider;
  sessionId: string | null;
  session: { id: string | null; persistent: boolean; resumed: boolean };
  text: string;
  usage: Record<string, unknown> | null;
  events: CliEvent[];
}

export interface CreateCliAgentOptions {
  provider?: CliProvider;
  cwd: string;
  sandbox?: CliSandbox;
  timeoutMs?: number;
  /** Persist the provider transcript and automatically resume it on later run() calls. */
  persistSession?: boolean;
  /** Process-side only. Resume this provider-owned session on the first run. */
  sessionId?: string;
  /** @deprecated Prefer persistSession. `false` is equivalent to persistSession:true. */
  ephemeral?: boolean;
  ignoreUserConfig?: boolean;
  /** Process-side only. Never accept this value from renderer input. */
  executable?: string;
  /** Test/native-host override. Renderer input must never become environment. */
  environment?: Record<string, string | undefined>;
}

export declare function createCliAgent(options: CreateCliAgentOptions): {
  readonly provider: CliProvider;
  status(): Promise<{
    provider: CliProvider;
    available: true;
    version: string;
    capabilities: CliProviderCapabilities;
    session: { persistent: boolean; sessionId: string | null };
  }>;
  session(): { persistent: boolean; sessionId: string | null };
  run(input: { prompt: string; model?: string }, options?: { signal?: AbortSignal; onEvent?: (event: CliEvent) => void }): Promise<CliRunResult>;
  cancel(): boolean;
};
