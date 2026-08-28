import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { WorkspaceFile } from "../shared/contracts.js";

const IGNORED_NAMES = new Set([
  ".git",
  ".hg",
  ".svn",
  ".idea",
  ".vscode",
  ".pi-analysis",
  "node_modules",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
]);

const TEXT_EXTENSIONS = new Set([
  ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".jsonl", ".yaml", ".yml",
  ".toml", ".ini", ".cfg", ".conf", ".xml", ".html", ".htm", ".css", ".scss",
  ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".py", ".r", ".rmd", ".qmd",
  ".jl", ".sql", ".sh", ".bash", ".zsh", ".ps1", ".bat", ".java", ".c", ".h",
  ".cpp", ".hpp", ".rs", ".go", ".log", ".env", ".gitignore",
]);

export interface FilePreview {
  path: string;
  name: string;
  size: number;
  modifiedAt: string;
  kind: "text" | "image" | "pdf" | "binary";
  content?: string;
  truncated?: boolean;
  url?: string;
}
export function resolveInside(root: string, requestedPath: string): string {
  const normalized = requestedPath.replaceAll("\\", "/").replace(/^\/+/, "");
  const target = path.resolve(root, normalized);
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Il percorso richiesto esce dal workspace.");
  }
  return target;
}

export async function buildFileTree(
  root: string,
  options: { maxDepth?: number; maxEntries?: number } = {},
): Promise<WorkspaceFile[]> {
  const maxDepth = options.maxDepth ?? 5;
  const maxEntries = options.maxEntries ?? 1800;
  let seen = 0;

  async function visit(directory: string, relativeDirectory: string, depth: number): Promise<WorkspaceFile[]> {
    if (depth > maxDepth || seen >= maxEntries) return [];
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return [];
    }

    const visible = entries
      .filter((entry) => !IGNORED_NAMES.has(entry.name))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));

    const nodes: WorkspaceFile[] = [];
    for (const entry of visible) {
      if (seen >= maxEntries) break;
      seen += 1;
      const absolute = path.join(directory, entry.name);
      const relative = path.posix.join(relativeDirectory.replaceAll("\\", "/"), entry.name);
      if (entry.isDirectory()) {
        nodes.push({
          name: entry.name,
          path: relative,
          kind: "directory",
          children: await visit(absolute, relative, depth + 1),
        });
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        const metadata = await stat(absolute);
        nodes.push({
          name: entry.name,
          path: relative,
          kind: "file",
          size: metadata.size,
          modifiedAt: metadata.mtime.toISOString(),
        });
      } catch {
        nodes.push({ name: entry.name, path: relative, kind: "file" });
      }
    }
    return nodes;
  }

  return visit(root, "", 0);
}

export async function previewFile(root: string, requestedPath: string): Promise<FilePreview> {
  const absolute = resolveInside(root, requestedPath);
  const metadata = await stat(absolute);
  if (!metadata.isFile()) throw new Error("Il percorso non indica un file.");
  const extension = path.extname(absolute).toLowerCase();
  const base = {
    path: requestedPath,
    name: path.basename(absolute),
    size: metadata.size,
    modifiedAt: metadata.mtime.toISOString(),
  };

  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"].includes(extension)) {
    return { ...base, kind: "image", url: `/api/raw-file?path=${encodeURIComponent(requestedPath)}` };
  }
  if (extension === ".pdf") {
    return { ...base, kind: "pdf", url: `/api/raw-file?path=${encodeURIComponent(requestedPath)}` };
  }
  if (TEXT_EXTENSIONS.has(extension) || metadata.size < 64 * 1024) {
    const limit = 1024 * 1024;
    const buffer = await readFile(absolute);
    const sliced = buffer.subarray(0, limit);
    if (!sliced.includes(0)) {
      return {
        ...base,
        kind: "text",
        content: sliced.toString("utf8"),
        truncated: metadata.size > limit,
      };
    }
  }
  return { ...base, kind: "binary" };
}

export function streamWorkspaceFile(root: string, requestedPath: string) {
  return createReadStream(resolveInside(root, requestedPath));
}
