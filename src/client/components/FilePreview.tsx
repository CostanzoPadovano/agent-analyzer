import { useEffect, useState } from "react";
import { Database, FileWarning, LoaderCircle } from "lucide-react";
import type { WorkspaceFile } from "../../shared/contracts";

interface Preview {
  path: string;
  name: string;
  size: number;
  modifiedAt: string;
  kind: "text" | "image" | "pdf" | "binary";
  content?: string;
  truncated?: boolean;
  url?: string;
}
function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function FilePreview({ file }: { file: WorkspaceFile }) {
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    setPreview(undefined);
    setError(undefined);
    const controller = new AbortController();
    fetch(`/api/file?path=${encodeURIComponent(file.path)}`, { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Anteprima non disponibile.");
        return payload as Preview;
      })
      .then(setPreview)
      .catch((reason) => reason.name !== "AbortError" && setError(reason.message));
    return () => controller.abort();
  }, [file.path]);

  if (error) return <div className="unknown-artifact"><FileWarning size={28} /><p>{error}</p></div>;
  if (!preview) return <div className="viewer-status"><LoaderCircle className="spin" size={18} /> Lettura file…</div>;
  return (
    <div className="file-preview">
      <div className="file-metadata">
        <span>{formatBytes(preview.size)}</span><span>{new Date(preview.modifiedAt).toLocaleString("it-IT")}</span>
      </div>
      {preview.kind === "text" && <pre>{preview.content}{preview.truncated ? "\n\n… anteprima troncata" : ""}</pre>}
      {preview.kind === "image" && <img src={preview.url} alt={preview.name} />}
      {preview.kind === "pdf" && <iframe src={preview.url} title={preview.name} />}
      {preview.kind === "binary" && (
        <div className="binary-preview">
          <Database size={34} />
          <strong>File binario</strong>
          <p>Pi può ispezionarlo dal workspace con la libreria adatta. Per HDF5, ad esempio, può usare h5py, pandas, AnnData o l’ambiente che selezioni.</p>
        </div>
      )}
    </div>
  );
}
