import path from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSession,
  type AgentSessionEvent,
} from "@earendil-works/pi-coding-agent";
import type {
  BootstrapPayload,
  ModelSummary,
  ServerEvent,
  SessionSummary,
  ThinkingLevel,
} from "../shared/contracts.js";
import { createAnalysisTool, listAllArtifacts, type AnalysisRuntimeState } from "./analysisTool.js";
import { discoverEnvironments, type EnvironmentCatalog } from "./environments.js";
import { buildFileTree } from "./workspace.js";

const APPEND_SYSTEM_PROMPT = `You are Agent Analyzer, a generalist local data-analysis agent embedded in a visual workspace and powered by Pi.

The current working directory is the user's real project. Inspect its files before making claims about what exists. Never substitute knowledge-base search for local project inspection.

For computation, data profiling, statistics and visualization, use run_analysis so the browser can display results. It runs Python, R or shell code in the user's selected environment and preserves exact code, environment, logs and artifacts. Prefer reproducible code and non-destructive reads. Write figures, interactive HTML, tables or other useful outputs to PI_ANALYSIS_OUTPUT_DIR; Python figures and common table/chart objects are also captured automatically.

When reporting an analysis, separate observed evidence from interpretation, mention important assumptions, and refer to published artifact names. Ask before destructive or high-impact changes. This is a general analytical workspace: adapt to bioinformatics, finance, scientific computing, operations, geospatial work and other domains without assuming one field.`;

type Listener = (event: ServerEvent) => void;

function modelSummary(model: any): ModelSummary {
  return {
    provider: String(model.provider),
    id: String(model.id),
    name: String(model.name || model.id),
    reasoning: Boolean(model.reasoning),
    contextWindow: typeof model.contextWindow === "number" ? model.contextWindow : undefined,
    maxTokens: typeof model.maxTokens === "number" ? model.maxTokens : undefined,
  };
}

function safeJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class AgentBridge {
  readonly workspace: string;
  readonly outputRoot: string;
  private modelRuntime!: ModelRuntime;
  private session!: AgentSession;
  private environmentCatalog!: EnvironmentCatalog;
  private selectedEnvironment = "system";
  private listeners = new Set<Listener>();
  private unsubscribeSession?: () => void;
  private stateTimer?: NodeJS.Timeout;
  private sessionOptions?: { model?: any; thinkingLevel?: ThinkingLevel };

  private constructor(workspace: string) {
    this.workspace = path.resolve(workspace);
    this.outputRoot = path.join(this.workspace, ".pi-analysis", "runs");
  }

  static async create(workspace: string): Promise<AgentBridge> {
    const bridge = new AgentBridge(workspace);
    await bridge.initialize();
    return bridge;
  }

  private async initialize(): Promise<void> {
    this.environmentCatalog = await discoverEnvironments(this.workspace);
    this.selectedEnvironment = "system";
    this.modelRuntime = await ModelRuntime.create({ refreshOnCreate: false });
    const settings = SettingsManager.create(this.workspace, getAgentDir());
    const manager = SessionManager.continueRecent(this.workspace);
    const restored = manager.buildSessionContext();
    const provider = restored.model?.provider ?? settings.getDefaultProvider();
    const modelId = restored.model?.modelId ?? settings.getDefaultModel();
    const preferredModel = provider && modelId ? this.modelRuntime.getModel(provider, modelId) : undefined;
    this.sessionOptions = {
      model: preferredModel,
      thinkingLevel: (restored.messages.length > 0 ? restored.thinkingLevel : settings.getDefaultThinkingLevel()) as ThinkingLevel | undefined,
    };
    await this.attachSession(manager);
  }

  private runtimeState(): AnalysisRuntimeState {
    const bridge = this;
    return {
      workspace: this.workspace,
      outputRoot: this.outputRoot,
      environments: this.environmentCatalog.environments,
      condaExecutable: this.environmentCatalog.condaExecutable,
      get selectedEnvironment() {
        return bridge.selectedEnvironment;
      },
      setSelectedEnvironment: (id) => this.setEnvironment(id),
      onArtifacts: (artifacts) => this.emit({ type: "artifacts", artifacts }),
    };
  }

  private async attachSession(sessionManager: SessionManager): Promise<void> {
    const resourceLoader = new DefaultResourceLoader({
      cwd: this.workspace,
      agentDir: getAgentDir(),
      noExtensions: true,
      appendSystemPrompt: [APPEND_SYSTEM_PROMPT],
    });
    await resourceLoader.reload();
    const created = await createAgentSession({
      cwd: this.workspace,
      modelRuntime: this.modelRuntime,
      model: this.sessionOptions?.model,
      thinkingLevel: this.sessionOptions?.thinkingLevel,
      sessionManager,
      resourceLoader,
      customTools: [createAnalysisTool(this.runtimeState())],
      tools: ["read", "bash", "edit", "write", "grep", "find", "ls", "run_analysis"],
    });
    this.session = created.session;
    this.unsubscribeSession = this.session.subscribe((event) => this.onSessionEvent(event));
  }

  private onSessionEvent(event: AgentSessionEvent): void {
    const compactEvent = event.type === "message_update"
      ? { type: event.type, assistantMessageEvent: event.assistantMessageEvent }
      : event;
    this.emit({ type: "agent_event", event: safeJson(compactEvent) });
    this.scheduleState();
    if (event.type === "message_end" || event.type === "session_info_changed") {
      void this.listSessions().then((sessions) => this.emit({ type: "sessions", sessions }));
    }
  }

  private scheduleState(): void {
    if (this.stateTimer) return;
    this.stateTimer = setTimeout(() => {
      this.stateTimer = undefined;
      this.emit({ type: "state", data: this.agentState() });
    }, 80);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: ServerEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private agentState(): BootstrapPayload["agent"] {
    return {
      sessionId: this.session.sessionId,
      model: this.session.model ? modelSummary(this.session.model) : undefined,
      thinkingLevel: this.session.thinkingLevel as ThinkingLevel,
      availableThinkingLevels: this.session.getAvailableThinkingLevels() as ThinkingLevel[],
      messages: safeJson(this.session.messages),
      isStreaming: this.session.isStreaming,
    };
  }

  async availableModels(): Promise<ModelSummary[]> {
    const snapshot = this.modelRuntime.getAvailableSnapshot();
    const models = [
      ...snapshot,
      ...this.modelRuntime.getModels().filter((model) => model.provider.startsWith("local-")),
    ];
    const unique = new Map(models.map((model) => [`${model.provider}:${model.id}`, modelSummary(model)]));
    if (this.session.model) unique.set(`${this.session.model.provider}:${this.session.model.id}`, modelSummary(this.session.model));
    return [...unique.values()].sort((a, b) => a.provider.localeCompare(b.provider) || a.name.localeCompare(b.name));
  }

  async listSessions(): Promise<SessionSummary[]> {
    const sessions = await SessionManager.list(this.workspace);
    return sessions.map((session) => ({
      id: session.id,
      name: session.name,
      firstMessage: session.firstMessage,
      messageCount: session.messageCount,
      created: session.created.toISOString(),
      modified: session.modified.toISOString(),
    }));
  }

  async bootstrap(): Promise<BootstrapPayload> {
    const [files, models, sessions, artifacts] = await Promise.all([
      buildFileTree(this.workspace),
      this.availableModels(),
      this.listSessions(),
      listAllArtifacts(this.outputRoot),
    ]);
    return {
      appVersion: "0.1.0",
      workspace: {
        name: path.basename(this.workspace),
        path: this.workspace,
        platform: `${process.platform} ${process.arch}`,
      },
      files,
      environments: this.environmentCatalog.environments,
      models,
      sessions,
      agent: this.agentState(),
      selectedEnvironment: this.selectedEnvironment,
      artifacts,
    };
  }

  async prompt(text: string, environment?: string): Promise<void> {
    if (environment) this.setEnvironment(environment);
    await this.session.prompt(text, {
      streamingBehavior: this.session.isStreaming ? "followUp" : undefined,
      source: "interactive",
    });
  }

  async abort(): Promise<void> {
    await this.session.abort();
  }

  async shutdown(): Promise<void> {
    if (this.stateTimer) clearTimeout(this.stateTimer);
    if (this.session.isStreaming) await this.session.abort();
    this.unsubscribeSession?.();
    this.session.dispose();
    this.listeners.clear();
  }

  setEnvironment(environmentId: string): void {
    if (!this.environmentCatalog.environments.some((environment) => environment.id === environmentId && environment.available)) {
      throw new Error(`Ambiente sconosciuto: ${environmentId}`);
    }
    this.selectedEnvironment = environmentId;
    this.emit({ type: "environment", environment: environmentId });
  }

  setThinking(level: ThinkingLevel): void {
    this.session.setThinkingLevel(level);
    this.scheduleState();
  }

  async setModel(provider: string, id: string): Promise<void> {
    const model = this.modelRuntime.getModel(provider, id);
    if (!model) throw new Error(`Modello non trovato: ${provider}/${id}`);
    await this.session.setModel(model);
    this.scheduleState();
  }

  private async replaceSession(manager: SessionManager): Promise<void> {
    if (this.session.isStreaming) await this.session.abort();
    this.sessionOptions = {
      model: this.session.model,
      thinkingLevel: this.session.thinkingLevel as ThinkingLevel,
    };
    this.unsubscribeSession?.();
    this.session.dispose();
    await this.attachSession(manager);
    this.emit({ type: "state", data: this.agentState() });
    this.emit({ type: "sessions", sessions: await this.listSessions() });
  }

  async newSession(): Promise<void> {
    await this.replaceSession(SessionManager.create(this.workspace));
  }

  async openSession(sessionId: string): Promise<void> {
    const sessions = await SessionManager.list(this.workspace);
    const target = sessions.find((session) => session.id === sessionId);
    if (!target) throw new Error("Sessione non trovata per questo workspace.");
    await this.replaceSession(SessionManager.open(target.path));
  }
}
