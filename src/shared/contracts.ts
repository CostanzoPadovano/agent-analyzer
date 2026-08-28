export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

export interface WorkspaceFile {
  name: string;
  path: string;
  kind: "file" | "directory";
  size?: number;
  modifiedAt?: string;
  children?: WorkspaceFile[];
}

export interface RuntimeEnvironment {
  id: string;
  name: string;
  kind: "system" | "conda" | "venv";
  prefix?: string;
  python?: string;
  available: boolean;
}

export interface ModelSummary {
  provider: string;
  id: string;
  name: string;
  reasoning: boolean;
  contextWindow?: number;
  maxTokens?: number;
}

export interface SessionSummary {
  id: string;
  name?: string;
  firstMessage: string;
  messageCount: number;
  created: string;
  modified: string;
}

export type ArtifactKind = "image" | "html" | "table" | "json" | "text" | "pdf" | "file";

export interface AnalysisArtifact {
  id: string;
  runId: string;
  name: string;
  relativePath: string;
  url: string;
  kind: ArtifactKind;
  mimeType: string;
  size: number;
  modifiedAt: string;
}

export interface AnalysisRunDetails {
  runId: string;
  title: string;
  language: "python" | "r" | "shell";
  environment: string;
  code: string;
  command: string;
  status: "running" | "completed" | "failed" | "aborted" | "timeout";
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  startedAt: string;
  artifacts: AnalysisArtifact[];
}

export interface BootstrapPayload {
  appVersion: string;
  workspace: {
    name: string;
    path: string;
    platform: string;
  };
  files: WorkspaceFile[];
  environments: RuntimeEnvironment[];
  models: ModelSummary[];
  sessions: SessionSummary[];
  agent: {
    sessionId: string;
    model?: ModelSummary;
    thinkingLevel: ThinkingLevel;
    availableThinkingLevels: ThinkingLevel[];
    messages: unknown[];
    isStreaming: boolean;
  };
  selectedEnvironment: string;
  artifacts: AnalysisArtifact[];
}

export type ClientCommand =
  | { type: "prompt"; text: string; environment?: string }
  | { type: "abort" }
  | { type: "set_environment"; environment: string }
  | { type: "set_thinking"; level: ThinkingLevel }
  | { type: "set_model"; provider: string; id: string }
  | { type: "new_session" }
  | { type: "open_session"; sessionId: string };

export type ServerEvent =
  | { type: "ready"; data: BootstrapPayload }
  | { type: "agent_event"; event: unknown }
  | { type: "state"; data: BootstrapPayload["agent"] }
  | { type: "artifacts"; artifacts: AnalysisArtifact[] }
  | { type: "environment"; environment: string }
  | { type: "sessions"; sessions: SessionSummary[] }
  | { type: "error"; message: string };
