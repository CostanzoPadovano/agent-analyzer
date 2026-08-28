import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { defineTool, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { lookup as lookupMime } from "mime-types";
import type { AnalysisArtifact, AnalysisRunDetails, ArtifactKind, RuntimeEnvironment } from "../shared/contracts.js";
import { PYTHON_CAPTURE_SCRIPT } from "./pythonCapture.js";

const MAX_CAPTURED_OUTPUT = 160_000;
const MAX_UPDATE_OUTPUT = 12_000;

export interface AnalysisRuntimeState {
  workspace: string;
  outputRoot: string;
  environments: RuntimeEnvironment[];
  condaExecutable?: string;
  selectedEnvironment: string;
  setSelectedEnvironment(id: string): void;
  onArtifacts?(artifacts: AnalysisArtifact[]): void;
}

interface ProcessResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  status: AnalysisRunDetails["status"];
}

function capOutput(current: string, chunk: string): string {
  const combined = current + chunk;
  return combined.length <= MAX_CAPTURED_OUTPUT
    ? combined
    : `[output precedente omesso: ${combined.length - MAX_CAPTURED_OUTPUT} caratteri]\n${combined.slice(-MAX_CAPTURED_OUTPUT)}`;
}

function commandFor(
  language: "python" | "r" | "shell",
  environmentId: string,
  runtime: AnalysisRuntimeState,
  sourcePath: string,
  wrapperPath?: string,
): { command: string; args: string[]; display: string } {
  const environment = runtime.environments.find((candidate) => candidate.id === environmentId);
  if (!environment || !environment.available) {
    throw new Error(`Ambiente non disponibile: ${environmentId}`);
  }

  const base = language === "python"
    ? [environment.kind === "venv" && environment.python ? environment.python : "python3", ...(wrapperPath ? [wrapperPath, sourcePath] : [sourcePath])]
    : language === "r"
      ? ["Rscript", sourcePath]
      : ["bash", sourcePath];

  if (environment.kind === "conda") {
    if (!runtime.condaExecutable) throw new Error("Conda non è disponibile.");
    const executable = language === "python" ? "python" : language === "r" ? "Rscript" : "bash";
    const payload = language === "python" && wrapperPath ? [wrapperPath, sourcePath] : [sourcePath];
    const args = ["run", "--no-capture-output", "-n", environment.name, executable, ...payload];
    return {
      command: runtime.condaExecutable,
      args,
      display: `conda run -n ${environment.name} ${executable} ${payload.map((part) => path.basename(part)).join(" ")}`,
    };
  }

  return {
    command: base[0]!,
    args: base.slice(1),
    display: `${path.basename(base[0]!)} ${base.slice(1).map((part) => path.basename(part)).join(" ")}`,
  };
}

function runProcess(options: {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  signal?: AbortSignal;
  onUpdate?: (stdout: string, stderr: string) => void;
}): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(options.command, options.args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
      detached: false,
    });
    let stdout = "";
    let stderr = "";
    let status: AnalysisRunDetails["status"] = "running";
    let settled = false;

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      if (status === "running") status = exitCode === 0 ? "completed" : "failed";
      resolve({ exitCode, stdout, stderr, status });
    };
    const terminate = (reason: "aborted" | "timeout") => {
      status = reason;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 1500).unref();
    };
    const abort = () => terminate("aborted");
    const timer = setTimeout(() => terminate("timeout"), options.timeoutMs);
    options.signal?.addEventListener("abort", abort, { once: true });

    child.stdout.on("data", (chunk) => {
      stdout = capOutput(stdout, String(chunk));
      options.onUpdate?.(stdout, stderr);
    });
    child.stderr.on("data", (chunk) => {
      stderr = capOutput(stderr, String(chunk));
      options.onUpdate?.(stdout, stderr);
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", finish);
  });
}

function artifactKind(extension: string, mimeType: string): ArtifactKind {
  if (mimeType.startsWith("image/") || extension === ".svg") return "image";
  if (extension === ".html" || extension === ".htm") return "html";
  if ([".csv", ".tsv", ".parquet", ".feather"].includes(extension)) return "table";
  if ([".json", ".jsonl", ".geojson"].includes(extension)) return "json";
  if ([".txt", ".md", ".log"].includes(extension)) return "text";
  if (extension === ".pdf") return "pdf";
  return "file";
}

async function discoverArtifacts(runId: string, runDirectory: string): Promise<AnalysisArtifact[]> {
  const ignored = new Set(["analysis.py", "analysis.R", "analysis.sh", "_pi_capture.py", "run.json"]);
  const artifacts: AnalysisArtifact[] = [];

  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(absolute);
        continue;
      }
      if (!entry.isFile() || ignored.has(entry.name)) continue;
      const metadata = await stat(absolute);
      const relativePath = path.relative(runDirectory, absolute).replaceAll("\\", "/");
      const extension = path.extname(entry.name).toLowerCase();
      const mimeType = lookupMime(entry.name) || "application/octet-stream";
      const encoded = relativePath.split("/").map(encodeURIComponent).join("/");
      artifacts.push({
        id: `${runId}:${relativePath}`,
        runId,
        name: entry.name,
        relativePath,
        url: `/api/artifacts/${encodeURIComponent(runId)}/${encoded}`,
        kind: artifactKind(extension, mimeType),
        mimeType,
        size: metadata.size,
        modifiedAt: metadata.mtime.toISOString(),
      });
    }
  }

  await visit(runDirectory);
  return artifacts.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listAllArtifacts(outputRoot: string): Promise<AnalysisArtifact[]> {
  try {
    const runs = await readdir(outputRoot, { withFileTypes: true });
    const artifacts = await Promise.all(
      runs.filter((entry) => entry.isDirectory()).map((entry) => discoverArtifacts(entry.name, path.join(outputRoot, entry.name))),
    );
    return artifacts.flat().sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  } catch {
    return [];
  }
}

export function createAnalysisTool(runtime: AnalysisRuntimeState): ToolDefinition {
  return defineTool({
    name: "run_analysis",
    label: "Run analysis",
    description:
      "Execute Python, R, or shell analysis in a selected local runtime. It captures figures, interactive HTML and tables as visual artifacts with full provenance.",
    promptSnippet: "Run Python/R/shell analysis and publish tables, figures, HTML and files to the visual workspace.",
    promptGuidelines: [
      "Use run_analysis for computations and visualizations so outputs appear in the user's artifact inspector.",
      "Prefer the selected environment unless the required dependency is demonstrably available in another one.",
      "Keep exact analysis code reproducible and explain data assumptions instead of hiding them.",
    ],
    executionMode: "sequential",
    parameters: Type.Object({
      language: Type.Union([Type.Literal("python"), Type.Literal("r"), Type.Literal("shell")]),
      code: Type.String({ description: "Complete executable analysis code." }),
      title: Type.Optional(Type.String({ description: "Short human-readable run title." })),
      environment: Type.Optional(Type.String({ description: "Runtime id such as system, conda:my-env, or venv:/path." })),
      timeout_seconds: Type.Optional(Type.Number({ minimum: 1, maximum: 900 })),
    }),
    execute: async (_toolCallId, params, signal, onUpdate) => {
      const started = Date.now();
      const startedAt = new Date(started).toISOString();
      const runId = `${new Date(started).toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
      const runDirectory = path.join(runtime.outputRoot, runId);
      await mkdir(runDirectory, { recursive: true });

      const extension = params.language === "python" ? ".py" : params.language === "r" ? ".R" : ".sh";
      const sourcePath = path.join(runDirectory, `analysis${extension}`);
      const wrapperPath = params.language === "python" ? path.join(runDirectory, "_pi_capture.py") : undefined;
      await writeFile(sourcePath, params.code, "utf8");
      if (wrapperPath) await writeFile(wrapperPath, PYTHON_CAPTURE_SCRIPT, "utf8");

      const environment = params.environment ?? runtime.selectedEnvironment;
      const command = commandFor(params.language, environment, runtime, sourcePath, wrapperPath);
      const title = params.title?.trim() || `Analisi ${params.language}`;
      const env = {
        ...process.env,
        PI_ANALYSIS_OUTPUT_DIR: runDirectory,
        PI_ANALYSIS_PROJECT_DIR: runtime.workspace,
        MPLBACKEND: "Agg",
        PYTHONUNBUFFERED: "1",
      };

      let lastUpdate = 0;
      const result = await runProcess({
        command: command.command,
        args: command.args,
        cwd: runtime.workspace,
        env,
        timeoutMs: Math.round((params.timeout_seconds ?? 180) * 1000),
        signal,
        onUpdate: (stdout, stderr) => {
          const now = Date.now();
          if (!onUpdate || now - lastUpdate < 250) return;
          lastUpdate = now;
          const preview = [stdout, stderr].filter(Boolean).join("\n").slice(-MAX_UPDATE_OUTPUT);
          onUpdate({
            content: [{ type: "text", text: preview || `Esecuzione di ${title}…` }],
            details: { runId, title, status: "running" },
          });
        },
      });

      const artifacts = await discoverArtifacts(runId, runDirectory);
      const details: AnalysisRunDetails = {
        runId,
        title,
        language: params.language,
        environment,
        code: params.code,
        command: command.display,
        status: result.status,
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
        durationMs: Date.now() - started,
        startedAt,
        artifacts,
      };
      await writeFile(path.join(runDirectory, "run.json"), JSON.stringify(details, null, 2), "utf8");
      runtime.onArtifacts?.(artifacts);

      const summary = [
        `${title}: ${details.status} (${(details.durationMs / 1000).toFixed(1)} s)`,
        artifacts.length ? `Artefatti pubblicati: ${artifacts.map((artifact) => artifact.name).join(", ")}` : "Nessun artefatto pubblicato.",
        result.stdout.trim() ? `stdout:\n${result.stdout.trim()}` : "",
        result.stderr.trim() ? `stderr:\n${result.stderr.trim()}` : "",
      ].filter(Boolean).join("\n\n");

      return {
        content: [{ type: "text", text: summary }],
        details,
        isError: details.status !== "completed",
      };
    },
  });
}

export async function readRunDetails(outputRoot: string, runId: string): Promise<AnalysisRunDetails | undefined> {
  if (!/^[A-Za-z0-9._-]+$/.test(runId)) return undefined;
  try {
    return JSON.parse(await readFile(path.join(outputRoot, runId, "run.json"), "utf8")) as AnalysisRunDetails;
  } catch {
    return undefined;
  }
}
