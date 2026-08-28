import { access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import type { RuntimeEnvironment } from "../shared/contracts.js";

export interface EnvironmentCatalog {
  environments: RuntimeEnvironment[];
  condaExecutable?: string;
}
async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function findConda(): Promise<string | undefined> {
  const candidates = [
    process.env.CONDA_EXE,
    path.join(os.homedir(), "miniforge3", "bin", "conda"),
    path.join(os.homedir(), "mambaforge", "bin", "conda"),
    path.join(os.homedir(), "miniconda3", "bin", "conda"),
    "/opt/conda/bin/conda",
  ].filter((candidate): candidate is string => Boolean(candidate));
  for (const candidate of candidates) {
    if (await exists(candidate)) return candidate;
  }
  return new Promise((resolve) => {
    const child = spawn("bash", ["-lc", "command -v conda"], { stdio: ["ignore", "pipe", "ignore"] });
    let output = "";
    child.stdout.on("data", (chunk) => (output += String(chunk)));
    child.once("close", (code) => resolve(code === 0 && output.trim() ? output.trim() : undefined));
    child.once("error", () => resolve(undefined));
  });
}

function runJson(command: string, args: string[], timeoutMs = 6000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Timeout durante il rilevamento degli ambienti."));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.once("error", reject);
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(stderr.trim() || `Comando terminato con codice ${code}`));
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(error);
      }
    });
  });
}

export async function discoverEnvironments(workspace: string): Promise<EnvironmentCatalog> {
  const result: RuntimeEnvironment[] = [
    { id: "system", name: "Sistema WSL", kind: "system", available: true },
  ];

  for (const localName of [".venv", "venv", "env"]) {
    const prefix = path.join(workspace, localName);
    const python = path.join(prefix, "bin", "python");
    if (await exists(python)) {
      result.push({
        id: `venv:${prefix}`,
        name: `${localName} (progetto)`,
        kind: "venv",
        prefix,
        python,
        available: true,
      });
    }
  }

  const condaExecutable = await findConda();
  if (!condaExecutable) return { environments: result };

  try {
    const payload = (await runJson(condaExecutable, ["env", "list", "--json"])) as { envs?: string[] };
    const envs = payload.envs ?? [];
    for (const prefix of envs) {
      const name = prefix === path.dirname(path.dirname(condaExecutable)) ? "base" : path.basename(prefix);
      result.push({
        id: `conda:${name}`,
        name,
        kind: "conda",
        prefix,
        python: path.join(prefix, "bin", "python"),
        available: true,
      });
    }
  } catch {
    // The system runtime remains useful even when Conda is temporarily unavailable.
  }

  const unique = new Map(result.map((environment) => [environment.id, environment]));
  return {
    environments: [...unique.values()].sort((a, b) => {
      if (a.kind === "system") return -1;
      if (b.kind === "system") return 1;
      return a.name.localeCompare(b.name);
    }),
    condaExecutable,
  };
}
