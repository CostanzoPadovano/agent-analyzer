# Agent Analyzer — MVP architecture

Agent Analyzer is a local-first analysis harness powered by Pi. It is intentionally not a notebook document model: the durable unit is an agent conversation plus the code, environment and artifacts produced by each tool run.

## Boundaries

- **Pi SDK** owns model access, persistent sessions, streaming, tool calls and thinking levels.
- **Workspace server** owns safe project-relative file access, Conda discovery, process execution and artifact indexing.
- **React shell** owns navigation, layout, session state, the selected environment and synchronized artifact/file selection.
- **Artifact viewers** own rendering only: images/SVG, sandboxed HTML, CSV tables, JSON/text and PDF.

The server binds to `127.0.0.1` only. Analysis code executes with the permissions of the current WSL user; selecting and running code is therefore an explicit local trust boundary.

## Persistence

- Conversations stay in Pi's native per-workspace JSONL session store.
- Outputs live under `<workspace>/.pi-analysis/runs/<run-id>/`.
- Every run records language, environment, exact code, command, timestamps, stdout/stderr and discovered artifacts.
- UI layout preferences are browser-local. Shareable artifact selection is URL-backed.

## Runtime adapters

The MVP ships Python, R and shell adapters. Python automatically captures Matplotlib figures, Plotly/Altair HTML, pandas/Polars tables and PIL images. Every adapter also exposes `PI_ANALYSIS_OUTPUT_DIR`, so any library can write a supported artifact directly.

The adapter interface is deliberately general: Julia, DuckDB, remote kernels and containerized runtimes can be added without changing Pi or the UI message model.
