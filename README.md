<p align="center">
  <img src="assets/agent-analyzer-logo.png" alt="Agent Analyzer logo" width="156" />
</p>

<h1 align="center">Agent Analyzer</h1>

<p align="center">
  A local-first, agentic visual workspace for reproducible data analysis.<br />
  Chat with your coding agent, run against the real project, and inspect figures, tables, interactive HTML, and provenance in one place.
</p>

Agent Analyzer is powered by the [Pi coding-agent SDK](https://github.com/badlogic/pi-mono). It is designed as a visual alternative to notebook-first analysis: the durable object is an analysis conversation backed by executable evidence, rather than an ordered stack of mutable cells.

![Agent Analyzer desktop interface](docs/concepts/desktop-implementation.png)

## Highlights

- Real project workspace: the directory where you launch the app is the agent's actual working directory.
- Visual results: PNG/JPEG/SVG, sandboxed interactive HTML, CSV/TSV, JSON, text, and PDF render inline or in the inspector.
- Multiple runtimes: automatic discovery of Conda environments and project `.venv`, `venv`, and `env` folders.
- Reproducible execution: Python, R, and shell runs preserve exact code, runtime, command, logs, duration, and artifacts.
- Automatic capture: Matplotlib, Plotly, Altair, pandas, Polars, and PIL outputs are collected without notebook glue code.
- Pi-native sessions: model selection, streaming, persistent conversations, and qualitative thinking modes from `off` through `xhigh`.
- Local by default: the server binds only to `127.0.0.1`.

## Requirements

- Linux or WSL2
- Node.js 22 or newer
- A working Pi model/provider configuration
- Optional: Conda, R, and project virtual environments for additional analysis runtimes

## Install

```bash
git clone https://github.com/CostanzoPadovano/agent-analyzer.git
cd agent-analyzer
npm ci
npm run build
npm pack --pack-destination /tmp
npm install -g /tmp/agent-analyzer-0.1.0.tgz
```

## Run from any project

Launch it from the project you want to analyze, just as you would launch JupyterLab:

```bash
cd /path/to/my-project
agent-analyzer
```

The existing `pi-workspace` command remains available as an alias.

The server stays attached to the visible terminal and opens the browser automatically. Press `Ctrl+C` or close that terminal window to stop it. Closing only the browser tab does not stop the server.

```text
SERVER ATTIVO          Agent Analyzer
Server                 http://127.0.0.1:4312
Workspace              /path/to/my-project
Arresto                Ctrl+C oppure chiudi questa finestra
```

Useful options:

```bash
agent-analyzer --no-open
agent-analyzer --port 4313
agent-analyzer --workspace /path/to/project
```

## Development

```bash
npm ci
npm run dev
```

The API runs on port `4312`; Vite runs on `5173` and proxies API and WebSocket traffic. Before submitting changes:

```bash
npm run check
npm test
npm run build
```

## Artifact contract

Every analysis receives:

```text
PI_ANALYSIS_PROJECT_DIR=/absolute/project/path
PI_ANALYSIS_OUTPUT_DIR=/absolute/project/path/.pi-analysis/runs/<run-id>
```

Any library can publish an artifact by writing it to `PI_ANALYSIS_OUTPUT_DIR`. Run metadata is stored beside the outputs in `run.json`.

## Security and trust

Agent Analyzer is local-only, but it is not a sandbox. Pi and the `run_analysis` tool execute with the permissions of the current operating-system user. Review destructive or externally consequential commands before allowing them to run.

See [the architecture notes](docs/architecture.md) for component and persistence boundaries.

## License

[MIT](LICENSE) © 2026 Costanzo Padovano
