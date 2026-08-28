import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import compression from "compression";
import express from "express";
import { WebSocket, WebSocketServer } from "ws";
import { AgentBridge } from "./agentBridge.js";
import { readRunDetails } from "./analysisTool.js";
import { previewFile, resolveInside } from "./workspace.js";
import type { ClientCommand, ServerEvent } from "../shared/contracts.js";

interface CliOptions {
  workspace: string;
  port: number;
  dev: boolean;
  open: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { workspace: process.cwd(), port: 4312, dev: false, open: true };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--workspace" && argv[index + 1]) options.workspace = path.resolve(argv[++index]!);
    else if (argument === "--port" && argv[index + 1]) options.port = Number(argv[++index]);
    else if (argument === "--dev") options.dev = true;
    else if (argument === "--no-open") options.open = false;
    else if (argument === "--help" || argument === "-h") {
      console.log(`Agent Analyzer\n\nUsage: agent-analyzer [--workspace PATH] [--port 4312] [--no-open]\nAlias: pi-workspace\n\nWithout --workspace, the current directory is used.`);
      process.exit(0);
    }
  }
  if (!Number.isInteger(options.port) || options.port < 1024 || options.port > 65535) {
    throw new Error("La porta deve essere un intero tra 1024 e 65535.");
  }
  return options;
}

function send(socket: WebSocket, event: ServerEvent): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
}

function openBrowser(url: string): void {
  try {
    if (process.platform === "win32") {
      spawn("powershell.exe", ["-NoProfile", "-Command", `Start-Process '${url}'`], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      }).unref();
      return;
    }
    if (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) {
      spawn("powershell.exe", ["-NoProfile", "-Command", `Start-Process '${url}'`], {
        detached: true,
        stdio: "ignore",
      }).unref();
      return;
    }
    spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], {
      detached: true,
      stdio: "ignore",
    }).unref();
  } catch {
    // The printed URL remains the reliable fallback.
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const workspaceInfo = await stat(options.workspace);
  if (!workspaceInfo.isDirectory()) throw new Error("Il workspace deve essere una cartella.");

  const bridge = await AgentBridge.create(options.workspace);
  const app = express();
  const server = createServer(app);
  const sockets = new WebSocketServer({ server, path: "/api/events" });

  app.disable("x-powered-by");
  app.use(compression());
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_request, response) => {
    response.json({ ok: true, workspace: options.workspace });
  });
  app.get("/api/bootstrap", async (_request, response, next) => {
    try {
      response.json(await bridge.bootstrap());
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/file", async (request, response, next) => {
    try {
      response.json(await previewFile(options.workspace, String(request.query.path ?? "")));
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/raw-file", async (request, response, next) => {
    try {
      response.sendFile(resolveInside(options.workspace, String(request.query.path ?? "")));
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/runs/:runId", async (request, response) => {
    const details = await readRunDetails(bridge.outputRoot, request.params.runId);
    if (!details) return response.status(404).json({ error: "Run non trovato." });
    response.json(details);
  });
  app.get("/api/artifacts/:runId/*splat", (request, response, next) => {
    try {
      const runId = String(request.params.runId ?? "");
      const splat = request.params.splat;
      const relative = Array.isArray(splat) ? splat.join("/") : String(splat ?? "");
      if (!/^[A-Za-z0-9._-]+$/.test(runId)) throw new Error("Run non valido.");
      response.sendFile(resolveInside(path.join(bridge.outputRoot, runId), relative), { dotfiles: "allow" });
    } catch (error) {
      next(error);
    }
  });

  if (!options.dev) {
    const clientDirectory = fileURLToPath(new URL("../client", import.meta.url));
    app.use(express.static(clientDirectory, { index: false, maxAge: "1h", dotfiles: "allow" }));
    app.get("*splat", (_request, response) => response.sendFile(path.join(clientDirectory, "index.html"), { dotfiles: "allow" }));
  }

  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    const message = error instanceof Error ? error.message : "Errore interno.";
    response.status(400).json({ error: message });
  });

  sockets.on("connection", async (socket) => {
    const unsubscribe = bridge.subscribe((event) => send(socket, event));
    try {
      send(socket, { type: "ready", data: await bridge.bootstrap() });
    } catch (error) {
      send(socket, { type: "error", message: error instanceof Error ? error.message : "Avvio fallito." });
    }

    socket.on("message", async (raw) => {
      try {
        const command = JSON.parse(String(raw)) as ClientCommand;
        if (command.type === "prompt") await bridge.prompt(command.text, command.environment);
        else if (command.type === "abort") await bridge.abort();
        else if (command.type === "set_environment") bridge.setEnvironment(command.environment);
        else if (command.type === "set_thinking") bridge.setThinking(command.level);
        else if (command.type === "set_model") await bridge.setModel(command.provider, command.id);
        else if (command.type === "new_session") await bridge.newSession();
        else if (command.type === "open_session") await bridge.openSession(command.sessionId);
      } catch (error) {
        send(socket, { type: "error", message: error instanceof Error ? error.message : "Comando non valido." });
      }
    });
    socket.once("close", unsubscribe);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", resolve);
  });

  const browserUrl = options.dev ? "http://127.0.0.1:5173" : `http://127.0.0.1:${options.port}`;
  console.log(`\n  SERVER ATTIVO          Agent Analyzer`);
  console.log(`  Server                 http://127.0.0.1:${options.port}`);
  console.log(`  Workspace              ${options.workspace}`);
  console.log(`  UI                     ${browserUrl}`);
  console.log(`  Arresto                Ctrl+C oppure chiudi questa finestra\n`);

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n  Arresto Agent Analyzer (${signal})...`);
    for (const socket of sockets.clients) socket.terminate();
    await bridge.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    console.log("  SERVER ARRESTATO\n");
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => {
      void shutdown(signal).then(() => process.exit(0), (error) => {
        console.error(error instanceof Error ? error.stack ?? error.message : error);
        process.exit(1);
      });
    });
  }

  if (options.open) openBrowser(browserUrl);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
