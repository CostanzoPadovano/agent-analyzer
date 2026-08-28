import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Bot, Braces, Check, ChevronDown, CircleStop, FileChartColumn, Play, Send, Sparkles, TerminalSquare, User } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { AnalysisArtifact, AnalysisRunDetails, RuntimeEnvironment } from "../../shared/contracts";
import { ArtifactViewer } from "./ArtifactViewer";

type PiContent = { type?: string; text?: string; name?: string; toolName?: string; arguments?: any; args?: any };
type PiMessage = { role?: string; content?: string | PiContent[]; toolName?: string; details?: AnalysisRunDetails; isError?: boolean; stopReason?: string; errorMessage?: string; timestamp?: number };

function extractText(content: PiMessage["content"], types = ["text"]): string {
  if (typeof content === "string") return content;
  return (content ?? []).filter((item) => types.includes(item.type ?? "")).map((item) => item.text ?? "").join("\n");
}

function findRunArtifacts(message: PiMessage, allArtifacts: AnalysisArtifact[]): AnalysisArtifact[] {
  const direct = message.details?.artifacts;
  if (direct?.length) return direct;
  const runId = message.details?.runId;
  return runId ? allArtifacts.filter((artifact) => artifact.runId === runId) : [];
}

function CodeBlock({ code, language = "python" }: { code: string; language?: string }) {
  return (
    <details className="code-disclosure">
      <summary><Braces size={14} /><span>Codice {language}</span><ChevronDown size={14} /></summary>
      <pre><code>{code}</code></pre>
    </details>
  );
}

function ToolCall({ item }: { item: PiContent }) {
  const args = item.arguments ?? item.args ?? {};
  const name = item.name ?? item.toolName ?? "tool";
  return (
    <div className="tool-call">
      <div className="tool-call-head"><TerminalSquare size={14} /><strong>{name === "run_analysis" ? "Analisi richiesta" : name}</strong><span>tool</span></div>
      {typeof args.code === "string" ? <CodeBlock code={args.code} language={args.language} /> : <pre>{JSON.stringify(args, null, 2)}</pre>}
    </div>
  );
}

function MessageView({ message, artifacts, onArtifact }: { message: PiMessage; artifacts: AnalysisArtifact[]; onArtifact(artifact: AnalysisArtifact): void }) {
  if (message.role === "user") {
    return <div className="message user-message"><div className="avatar user"><User size={14} /></div><div className="message-body"><ReactMarkdown remarkPlugins={[remarkGfm]}>{extractText(message.content, ["text", "input_text"])}</ReactMarkdown></div></div>;
  }
  if (message.role === "toolResult" || message.role === "tool") {
    const runArtifacts = findRunArtifacts(message, artifacts);
    const details = message.details;
    return (
      <div className={`run-result ${message.isError || details?.status === "failed" ? "has-error" : ""}`}>
        <div className="run-result-head">
          <span className="run-status"><Check size={13} /> {details?.title || message.toolName || "Esecuzione completata"}</span>
          <span>{details ? `${(details.durationMs / 1000).toFixed(1)} s · ${details.environment}` : "risultato tool"}</span>
        </div>
        {details?.code && <CodeBlock code={details.code} language={details.language} />}
        {runArtifacts.length > 0 && (
          <div className="inline-artifact">
            <button className="inline-artifact-head" onClick={() => onArtifact(runArtifacts[0]!)}>
              <FileChartColumn size={14} /><span>{runArtifacts[0]!.name}</span><small>{runArtifacts.length} artefatt{runArtifacts.length === 1 ? "o" : "i"}</small>
            </button>
            <ArtifactViewer artifact={runArtifacts[0]!} compact />
          </div>
        )}
        {runArtifacts.length === 0 && <pre className="tool-output">{extractText(message.content)}</pre>}
      </div>
    );
  }

  const content = Array.isArray(message.content) ? message.content : [];
  const text = extractText(message.content);
  const thinking = extractText(message.content, ["thinking", "reasoning"]);
  const calls = content.filter((item) => item.type === "toolCall" || item.type === "tool_call");
  return (
    <div className="message assistant-message">
      <div className="avatar assistant"><Bot size={15} /></div>
      <div className="message-body">
        {thinking && <details className="thinking"><summary><Sparkles size={13} /> Ragionamento</summary><p>{thinking}</p></details>}
        {text && <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>}
        {message.errorMessage && <div className="provider-error"><strong>Il modello non ha risposto</strong><span>{message.errorMessage}</span></div>}
        {calls.map((item, index) => <ToolCall key={index} item={item} />)}
      </div>
    </div>
  );
}

const STARTERS = [
  "Esplora il progetto e dimmi quali dataset contiene",
  "Crea un profilo visivo del dataset principale",
  "Trova anomalie, valori mancanti e distribuzioni sospette",
];

export function ChatPane({
  messages,
  artifacts,
  environments,
  selectedEnvironment,
  isStreaming,
  connection,
  onPrompt,
  onAbort,
  onArtifact,
  onClearSelection,
}: {
  messages: unknown[];
  artifacts: AnalysisArtifact[];
  environments: RuntimeEnvironment[];
  selectedEnvironment: string;
  isStreaming: boolean;
  connection: "connecting" | "live" | "offline";
  onPrompt(text: string): void;
  onAbort(): void;
  onArtifact(artifact: AnalysisArtifact): void;
  onClearSelection(): void;
}) {
  const [draft, setDraft] = useState("");
  const [runtimeOpen, setRuntimeOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const parsedMessages = messages as PiMessage[];
  const visibleMessages = useMemo(() => {
    const seenErrors = new Set<string>();
    return parsedMessages.filter((message) => {
      if (!message.errorMessage) return true;
      if (seenErrors.has(message.errorMessage)) return false;
      seenErrors.add(message.errorMessage);
      return true;
    });
  }, [messages]);
  const currentEnvironment = useMemo(() => environments.find((environment) => environment.id === selectedEnvironment), [environments, selectedEnvironment]);

  useEffect(() => {
    const surface = scrollRef.current;
    if (!surface) return;
    const nearBottom = surface.scrollHeight - surface.scrollTop - surface.clientHeight < 240;
    if (nearBottom) surface.scrollTo({ top: surface.scrollHeight, behavior: "smooth" });
  }, [messages]);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onPrompt(text);
    setDraft("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  }

  return (
    <main className="chat-pane">
      <div className="conversation-context">
        <span>Analysis thread</span>
        <span className={`connection ${connection}`}><i />{connection === "live" ? "Pi connesso" : connection === "connecting" ? "Connessione…" : "Offline"}</span>
      </div>
      <div className="message-scroll" ref={scrollRef} onClick={(event) => event.target === event.currentTarget && onClearSelection()}>
        {visibleMessages.length === 0 ? (
          <div className="welcome-state">
            <div className="welcome-mark"><Sparkles size={24} /></div>
            <p className="eyebrow">Workspace pronto</p>
            <h1>Indaga i dati.<br />Mantieni le prove visibili.</h1>
            <p>Pi può leggere questa cartella, eseguire analisi nell’ambiente che scegli e riportare figure, tabelle e HTML interattivi direttamente qui.</p>
            <div className="starter-list">
              {STARTERS.map((starter) => <button key={starter} onClick={() => { setDraft(starter); textareaRef.current?.focus(); }}><Play size={13} />{starter}</button>)}
            </div>
          </div>
        ) : visibleMessages.map((message, index) => (
          <MessageView key={`${message.role}-${index}`} message={message} artifacts={artifacts} onArtifact={onArtifact} />
        ))}
        {isStreaming && <div className="agent-working"><i /><span>Pi sta lavorando nel progetto</span></div>}
      </div>
      <form className="composer" onSubmit={submit}>
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            event.target.style.height = "auto";
            event.target.style.height = `${Math.min(180, event.target.scrollHeight)}px`;
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); submit(); }
          }}
          placeholder="Chiedi a Pi di esplorare, calcolare o visualizzare…"
          rows={1}
        />
        <div className="composer-footer">
          <button type="button" className="runtime-chip" onClick={() => setRuntimeOpen((value) => !value)}>
            <span className="runtime-dot" />{currentEnvironment?.name || selectedEnvironment}<ChevronDown size={13} />
          </button>
          {runtimeOpen && <div className="composer-popover"><strong>Runtime attivo</strong><p>Si cambia dalla barra superiore. Pi userà questo ambiente per <code>run_analysis</code>.</p></div>}
          <span className="composer-hint">Invio per eseguire · Shift+Invio nuova riga</span>
          {isStreaming ? (
            <button type="button" className="send-button stop" onClick={onAbort} aria-label="Interrompi"><CircleStop size={17} /></button>
          ) : (
            <button className="send-button" disabled={!draft.trim() || connection !== "live"} aria-label="Invia"><Send size={17} /></button>
          )}
        </div>
      </form>
    </main>
  );
}
