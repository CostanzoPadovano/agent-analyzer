import { useEffect, useMemo, useState } from "react";
import { Activity, Bot, ChevronDown, FolderTree, Menu, PanelRight, Plus, X } from "lucide-react";
import type { AnalysisArtifact, ClientCommand, ModelSummary, ThinkingLevel, WorkspaceFile } from "../shared/contracts";
import { ChatPane } from "./components/ChatPane";
import { FileTree } from "./components/FileTree";
import { Inspector } from "./components/Inspector";
import { SessionList } from "./components/SessionList";
import { useWorkspace } from "./hooks/useWorkspace";

function sendOrWarn(send: (command: ClientCommand) => void, command: ClientCommand) {
  send(command);
}

const thinkingLabels: Record<ThinkingLevel, string> = {
  off: "Off · diretto",
  minimal: "Minimal · essenziale",
  low: "Low · rapido",
  medium: "Medium · bilanciato",
  high: "High · esteso",
  xhigh: "XHigh · approfondito",
};

const thinkingDescriptions: Record<ThinkingLevel, string> = {
  off: "Nessun ragionamento esteso: risposta più diretta.",
  minimal: "Ragionamento essenziale per richieste semplici.",
  low: "Esplorazione rapida e analisi di routine.",
  medium: "Impostazione consigliata: bilancia profondità e velocità.",
  high: "Ragionamento esteso per problemi complessi.",
  xhigh: "Indagine profonda e validazione rigorosa.",
};

function ModelSelect({ models, active, onChange }: { models: ModelSummary[]; active?: ModelSummary; onChange(model: ModelSummary): void }) {
  const value = active ? `${active.provider}:${active.id}` : "";
  return (
    <label className="top-select model-select">
      <Bot size={14} />
      <select value={value} onChange={(event) => {
        const model = models.find((candidate) => `${candidate.provider}:${candidate.id}` === event.target.value);
        if (model) onChange(model);
      }}>
        {!active && <option value="">Nessun modello</option>}
        {models.map((model) => <option key={`${model.provider}:${model.id}`} value={`${model.provider}:${model.id}`}>{model.name}</option>)}
      </select>
      <ChevronDown size={12} />
    </label>
  );
}

function LoadingSurface() {
  return <div className="loading-surface"><div className="pi-loader">π</div><strong>Sto collegando Pi al workspace…</strong><span>Modelli, ambienti, sessioni e file rimangono locali.</span></div>;
}

export function App() {
  const { data, connection, error, send, clearError } = useWorkspace();
  const [selectedArtifact, setSelectedArtifact] = useState<AnalysisArtifact>();
  const [selectedFile, setSelectedFile] = useState<WorkspaceFile>();
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(() => !window.matchMedia("(max-width: 900px)").matches);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 900px)");
    const handleBreakpoint = (event: MediaQueryListEvent) => {
      if (event.matches) setRightOpen(false);
      else setRightOpen(true);
    };
    media.addEventListener("change", handleBreakpoint);
    return () => media.removeEventListener("change", handleBreakpoint);
  }, []);

  useEffect(() => {
    if (!data?.artifacts.length || selectedArtifact) return;
    const requested = new URLSearchParams(location.search).get("artifact");
    if (requested) setSelectedArtifact(data.artifacts.find((artifact) => artifact.id === requested));
  }, [data?.artifacts, selectedArtifact]);

  const environment = useMemo(() => data?.environments.find((item) => item.id === data.selectedEnvironment), [data]);

  function selectArtifact(artifact: AnalysisArtifact) {
    setSelectedArtifact(artifact);
    setSelectedFile(undefined);
    setRightOpen(true);
    const url = new URL(location.href);
    url.searchParams.set("artifact", artifact.id);
    history.replaceState({}, "", url);
  }

  function selectFile(file: WorkspaceFile) {
    setSelectedFile(file);
    setSelectedArtifact(undefined);
    setRightOpen(true);
    setLeftOpen(false);
    const url = new URL(location.href);
    url.searchParams.delete("artifact");
    history.replaceState({}, "", url);
  }

  function clearSelection() {
    setSelectedArtifact(undefined);
    setSelectedFile(undefined);
    const url = new URL(location.href);
    url.searchParams.delete("artifact");
    history.replaceState({}, "", url);
  }

  function openSession(sessionId: string) {
    clearSelection();
    setLeftOpen(false);
    if (window.matchMedia("(max-width: 900px)").matches) setRightOpen(false);
    send({ type: "open_session", sessionId });
  }

  function startNewAnalysis() {
    clearSelection();
    setLeftOpen(false);
    if (window.matchMedia("(max-width: 900px)").matches) setRightOpen(false);
    send({ type: "new_session" });
  }

  if (!data) return <LoadingSurface />;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <button className="mobile-menu" onClick={() => setLeftOpen(true)} aria-label="Apri file e sessioni"><Menu size={18} /></button>
          <span className="brand-mark">π</span>
          <div><strong>Agent</strong><span>Analyzer · Pi</span></div>
        </div>
        <div className="workspace-breadcrumb"><span>{data.workspace.name}</span><small>{data.workspace.path}</small></div>
        <div className="top-controls">
          <label className="top-select env-select">
            <Activity size={14} />
            <select value={data.selectedEnvironment} onChange={(event) => send({ type: "set_environment", environment: event.target.value })}>
              {data.environments.map((item) => <option key={item.id} value={item.id}>{item.kind === "conda" ? "conda · " : item.kind === "venv" ? "venv · " : ""}{item.name}</option>)}
            </select>
            <ChevronDown size={12} />
          </label>
          <ModelSelect models={data.models} active={data.agent.model} onChange={(model) => sendOrWarn(send, { type: "set_model", provider: model.provider, id: model.id })} />
          <label className="top-select thinking-select" title={thinkingDescriptions[data.agent.thinkingLevel]}>
            <span className="thinking-spark">✦</span>
            <select aria-label="Livello di thinking" value={data.agent.thinkingLevel} onChange={(event) => send({ type: "set_thinking", level: event.target.value as ThinkingLevel })}>
              {data.agent.availableThinkingLevels.map((level) => <option key={level} value={level}>Thinking · {thinkingLabels[level]}</option>)}
            </select>
            <ChevronDown size={12} />
          </label>
          <span className={`live-badge ${connection}`}><i />{connection === "live" ? "LIVE" : connection.toUpperCase()}</span>
          <button className="mobile-inspector" onClick={() => setRightOpen(true)} aria-label="Apri inspector"><PanelRight size={18} /></button>
        </div>
      </header>

      <div className="workspace-layout">
        <aside className={`left-sidebar ${leftOpen ? "mobile-open" : ""}`}>
          <div className="mobile-drawer-head"><span><FolderTree size={16} /> Workspace</span><button onClick={() => setLeftOpen(false)}><X size={17} /></button></div>
          <FileTree files={data.files} activePath={selectedFile?.path} onSelect={selectFile} />
          <SessionList sessions={data.sessions} activeId={data.agent.sessionId} onOpen={openSession} onNew={startNewAnalysis} />
          <button className="new-analysis" onClick={startNewAnalysis}><Plus size={14} />Nuova analisi</button>
        </aside>

        {(leftOpen || rightOpen) && <button className="mobile-backdrop" onClick={() => { setLeftOpen(false); setRightOpen(false); }} aria-label="Chiudi pannelli" />}

        <ChatPane
          messages={data.agent.messages}
          artifacts={data.artifacts}
          environments={data.environments}
          selectedEnvironment={data.selectedEnvironment}
          isStreaming={data.agent.isStreaming}
          connection={connection}
          onPrompt={(text) => send({ type: "prompt", text, environment: data.selectedEnvironment })}
          onAbort={() => send({ type: "abort" })}
          onArtifact={selectArtifact}
          onClearSelection={clearSelection}
        />

        <div className={`right-panel ${rightOpen ? "is-open" : "is-closed"}`}>
          <Inspector artifact={selectedArtifact} artifacts={data.artifacts} file={selectedFile} onSelectArtifact={selectArtifact} onClose={() => setRightOpen(false)} />
        </div>
      </div>

      <footer className="statusbar">
        <span><i className={`status-dot ${connection}`} /> Pi SDK 0.84.3</span>
        <span>{data.workspace.platform}</span>
        <span>{environment?.name || data.selectedEnvironment}</span>
        <span>{data.artifacts.length} artefatti</span>
      </footer>

      {error && <div className="toast" role="alert"><span>{error}</span><button onClick={clearError}><X size={15} /></button></div>}
    </div>
  );
}
