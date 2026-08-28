import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, File, FileArchive, FileChartColumn, FileCode2, Folder, FolderOpen, Search } from "lucide-react";
import type { WorkspaceFile } from "../../shared/contracts";

interface Props {
  files: WorkspaceFile[];
  activePath?: string;
  onSelect(file: WorkspaceFile): void;
}
function fileIcon(name: string) {
  const extension = name.split(".").pop()?.toLowerCase();
  if (["csv", "tsv", "parquet", "xlsx", "h5", "hdf5", "h5ad"].includes(extension ?? "")) return FileChartColumn;
  if (["py", "r", "jl", "sql", "js", "ts", "tsx", "ipynb"].includes(extension ?? "")) return FileCode2;
  if (["zip", "gz", "tar", "bz2"].includes(extension ?? "")) return FileArchive;
  return File;
}

function TreeNode({ node, level, activePath, onSelect, forceOpen }: {
  node: WorkspaceFile;
  level: number;
  activePath?: string;
  onSelect(file: WorkspaceFile): void;
  forceOpen?: boolean;
}) {
  const [open, setOpen] = useState(level < 1);
  const expanded = forceOpen || open;
  if (node.kind === "directory") {
    const FolderIcon = expanded ? FolderOpen : Folder;
    return (
      <div className="tree-branch">
        <button className="tree-row" style={{ paddingLeft: 10 + level * 14 }} onClick={() => setOpen((value) => !value)}>
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <FolderIcon size={15} />
          <span>{node.name}</span>
        </button>
        {expanded && node.children?.map((child) => (
          <TreeNode key={child.path} node={child} level={level + 1} activePath={activePath} onSelect={onSelect} forceOpen={forceOpen} />
        ))}
      </div>
    );
  }
  const Icon = fileIcon(node.name);
  return (
    <button
      className={`tree-row tree-file ${activePath === node.path ? "is-active" : ""}`}
      style={{ paddingLeft: 26 + level * 14 }}
      onClick={() => onSelect(node)}
      title={node.path}
    >
      <Icon size={14} />
      <span>{node.name}</span>
    </button>
  );
}

function matches(node: WorkspaceFile, query: string): WorkspaceFile | undefined {
  if (node.name.toLowerCase().includes(query)) return node;
  if (node.kind === "directory") {
    const children = node.children?.map((child) => matches(child, query)).filter(Boolean) as WorkspaceFile[];
    if (children.length) return { ...node, children };
  }
  return undefined;
}

export function FileTree({ files, activePath, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return files;
    return files.map((file) => matches(file, normalized)).filter(Boolean) as WorkspaceFile[];
  }, [files, query]);

  return (
    <section className="sidebar-section file-section">
      <div className="section-label"><span>File</span><span className="section-count">{files.length}</span></div>
      <label className="search-field">
        <Search size={14} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cerca nel progetto" />
      </label>
      <div className="file-tree" role="tree">
        {visible.map((node) => (
          <TreeNode key={node.path} node={node} level={0} activePath={activePath} onSelect={onSelect} forceOpen={Boolean(query)} />
        ))}
        {visible.length === 0 && <p className="empty-note">Nessun file corrisponde.</p>}
      </div>
    </section>
  );
}
