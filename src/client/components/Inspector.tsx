import { useEffect, useMemo, useState } from "react";
import { Braces, ChevronDown, CircleAlert, Clock3, Database, FileChartColumn, Image, Info, Layers3, TerminalSquare, X } from "lucide-react";
import type { AnalysisArtifact, AnalysisRunDetails, WorkspaceFile } from "../../shared/contracts";
import { ArtifactToolbar, ArtifactViewer } from "./ArtifactViewer";
import { FilePreview } from "./FilePreview";

type Tab = "view" | "data" | "provenance";

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}
export function Inspector({ artifact, artifacts, file, onSelectArtifact, onClose }: {
  artifact?: AnalysisArtifact;
  artifacts: AnalysisArtifact[];
  file?: WorkspaceFile;
  onSelectArtifact(artifact: AnalysisArtifact): void;
  onClose(): void;
}) {
  const [tab, setTab] = useState<Tab>("view");
  const [run, setRun] = useState<AnalysisRunDetails>();
  const [runError, setRunError] = useState<string>();

  useEffect(() => {
    setRun(undefined);
    setRunError(undefined);
    if (!artifact || tab !== "provenance") return;
    const controller = new AbortController();
    fetch(`/api/runs/${encodeURIComponent(artifact.runId)}`, { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Provenienza non disponibile.");
        return payload as AnalysisRunDetails;
      })
      .then(setRun)
      .catch((error) => error.name !== "AbortError" && setRunError(error.message));
    return () => controller.abort();
  }, [artifact, tab]);

  useEffect(() => setTab("view"), [artifact?.id, file?.path]);

  const sameRun = useMemo(() => artifact ? artifacts.filter((candidate) => candidate.runId === artifact.runId) : [], [artifact, artifacts]);

  return (
    <aside className="inspector">
      <div className="inspector-top">
        <div className="inspector-tabs" role="tablist">
          <button className={tab === "view" ? "is-active" : ""} onClick={() => setTab("view")}><Image size={14} />Vista</button>
          <button className={tab === "data" ? "is-active" : ""} onClick={() => setTab("data")} disabled={!artifact}><Database size={14} />Dettagli</button>
          <button className={tab === "provenance" ? "is-active" : ""} onClick={() => setTab("provenance")} disabled={!artifact}><Info size={14} />Provenienza</button>
        </div>
        <button className="icon-button compact inspector-close" onClick={onClose} aria-label="Chiudi inspector"><X size={16} /></button>
      </div>

      <div className="inspector-body">
        {file && !artifact ? (
          <>
            <div className="inspector-title"><span className="eyebrow">File del progetto</span><h2>{file.name}</h2><p>{file.path}</p></div>
            <FilePreview file={file} />
          </>
        ) : artifact ? (
          <>
            <div className="inspector-title">
              <span className="eyebrow">Artefatto selezionato</span>
              <h2>{artifact.name}</h2>
              <p>{artifact.kind.toUpperCase()} · {formatBytes(artifact.size)}</p>
            </div>
            {tab === "view" && <div className="inspector-view"><ArtifactToolbar artifact={artifact} /><ArtifactViewer artifact={artifact} /></div>}
            {tab === "data" && (
              <div className="artifact-facts">
                <dl>
                  <div><dt>Tipo</dt><dd>{artifact.mimeType}</dd></div>
                  <div><dt>Dimensione</dt><dd>{formatBytes(artifact.size)}</dd></div>
                  <div><dt>Creato</dt><dd>{new Date(artifact.modifiedAt).toLocaleString("it-IT")}</dd></div>
                  <div><dt>Run</dt><dd>{artifact.runId}</dd></div>
                  <div><dt>Percorso</dt><dd>{artifact.relativePath}</dd></div>
                </dl>
                {sameRun.length > 1 && <div className="related-artifacts"><h3><Layers3 size={14} /> Stessa esecuzione</h3>{sameRun.map((item) => <button className={item.id === artifact.id ? "is-active" : ""} onClick={() => onSelectArtifact(item)} key={item.id}><FileChartColumn size={14} /><span>{item.name}</span></button>)}</div>}
              </div>
            )}
            {tab === "provenance" && (
              <div className="provenance">
                {runError && <p className="error-copy">{runError}</p>}
                {!run && !runError && <p className="viewer-status">Caricamento provenienza…</p>}
                {run && <>
                  <div className="provenance-strip"><span><TerminalSquare size={13} />{run.environment}</span><span><Clock3 size={13} />{(run.durationMs / 1000).toFixed(1)} s</span></div>
                  <details className="provenance-disclosure">
                    <summary><Braces size={14} /><span>Codice eseguito</span><ChevronDown size={14} /></summary>
                    <pre>{run.code}</pre>
                  </details>
                  <h3><TerminalSquare size={14} /> Comando</h3>
                  <code className="command-line">{run.command}</code>
                  {run.stdout && <details className="provenance-disclosure"><summary><TerminalSquare size={14} /><span>stdout</span><ChevronDown size={14} /></summary><pre>{run.stdout}</pre></details>}
                  {run.stderr && <details className="provenance-disclosure has-error"><summary><CircleAlert size={14} /><span>stderr</span><ChevronDown size={14} /></summary><pre className="stderr">{run.stderr}</pre></details>}
                </>}
              </div>
            )}
          </>
        ) : (
          <div className="inspector-empty">
            <div className="empty-orbit"><FileChartColumn size={24} /></div>
            <h2>Nessun artefatto selezionato</h2>
            <p>Apri un risultato dalla conversazione o dalla timeline per ispezionarlo senza perdere il filo dell’analisi.</p>
          </div>
        )}

        {artifacts.length > 0 && (
          <section className="artifact-timeline">
            <div className="section-label"><span>Timeline artefatti</span><span className="section-count">{artifacts.length}</span></div>
            {artifacts.slice(0, 20).map((item) => (
              <button key={item.id} className={item.id === artifact?.id ? "is-active" : ""} onClick={() => onSelectArtifact(item)}>
                <span className={`artifact-kind kind-${item.kind}`}><FileChartColumn size={14} /></span>
                <span><strong>{item.name}</strong><small>{new Date(item.modifiedAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })} · {item.kind}</small></span>
              </button>
            ))}
          </section>
        )}
      </div>
    </aside>
  );
}
