import { useEffect, useState } from "react";
import { Download, ExternalLink, FileQuestion, Minus, Plus, RotateCcw } from "lucide-react";
import type { AnalysisArtifact } from "../../shared/contracts";
import { DataTable } from "./DataTable";

function TextArtifact({ url, json }: { url: string; json?: boolean }) {
  const [content, setContent] = useState("Caricamento…");
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((response) => response.text())
      .then((value) => {
        if (json) {
          try { setContent(JSON.stringify(JSON.parse(value), null, 2)); }
          catch { setContent(value); }
        } else setContent(value);
      })
      .catch((error) => error.name !== "AbortError" && setContent("Impossibile leggere l’artefatto."));
    return () => controller.abort();
  }, [json, url]);
  return <pre className="text-artifact">{content}</pre>;
}
export function ArtifactViewer({ artifact, compact = false }: { artifact: AnalysisArtifact; compact?: boolean }) {
  const [zoom, setZoom] = useState(1);
  useEffect(() => setZoom(1), [artifact.id]);

  if (artifact.kind === "image") {
    return (
      <div className={`image-viewer ${compact ? "is-compact" : ""}`}>
        {!compact && (
          <div className="viewer-floating-controls">
            <button onClick={() => setZoom((value) => Math.max(.4, value - .2))} aria-label="Riduci"><Minus size={14} /></button>
            <span>{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom((value) => Math.min(4, value + .2))} aria-label="Ingrandisci"><Plus size={14} /></button>
            <button onClick={() => setZoom(1)} aria-label="Reimposta zoom"><RotateCcw size={14} /></button>
          </div>
        )}
        <div className="image-canvas"><img src={artifact.url} alt={artifact.name} style={{ transform: `scale(${zoom})` }} /></div>
      </div>
    );
  }
  if (artifact.kind === "html") {
    return <iframe className={`html-artifact ${compact ? "is-compact" : ""}`} src={artifact.url} title={artifact.name} sandbox="allow-scripts allow-downloads" />;
  }
  if (artifact.kind === "table") return <DataTable url={artifact.url} compact={compact} />;
  if (artifact.kind === "json") return <TextArtifact url={artifact.url} json />;
  if (artifact.kind === "text") return <TextArtifact url={artifact.url} />;
  if (artifact.kind === "pdf") return <iframe className="pdf-artifact" src={artifact.url} title={artifact.name} />;
  return (
    <div className="unknown-artifact">
      <FileQuestion size={32} />
      <p>Questo formato non ha ancora un renderer integrato.</p>
      <a href={artifact.url} download><Download size={14} /> Scarica {artifact.name}</a>
    </div>
  );
}

export function ArtifactToolbar({ artifact }: { artifact: AnalysisArtifact }) {
  return (
    <div className="artifact-toolbar">
      <span>{artifact.name}</span>
      <div>
        <a href={artifact.url} target="_blank" rel="noreferrer" aria-label="Apri in una nuova scheda"><ExternalLink size={14} /></a>
        <a href={artifact.url} download aria-label="Scarica"><Download size={14} /></a>
      </div>
    </div>
  );
}
