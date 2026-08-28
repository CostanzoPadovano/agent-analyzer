import { useCallback, useEffect, useRef, useState } from "react";
import type { BootstrapPayload, ClientCommand, ServerEvent } from "../../shared/contracts";

export interface WorkspaceConnection {
  data?: BootstrapPayload;
  connection: "connecting" | "live" | "offline";
  error?: string;
  send(command: ClientCommand): void;
  clearError(): void;
}

function mergeArtifacts(current: BootstrapPayload, incoming: BootstrapPayload["artifacts"]): BootstrapPayload {
  const artifacts = new Map(current.artifacts.map((artifact) => [artifact.id, artifact]));
  for (const artifact of incoming) artifacts.set(artifact.id, artifact);
  return {
    ...current,
    artifacts: [...artifacts.values()].sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt)),
  };
}

export function useWorkspace(): WorkspaceConnection {
  const [data, setData] = useState<BootstrapPayload>();
  const [connection, setConnection] = useState<WorkspaceConnection["connection"]>("connecting");
  const [error, setError] = useState<string>();
  const socketRef = useRef<WebSocket | undefined>(undefined);
  const reconnectRef = useRef<number | undefined>(undefined);
  const attemptRef = useRef(0);

  useEffect(() => {
    let disposed = false;

    fetch("/api/bootstrap")
      .then(async (response) => {
        if (!response.ok) throw new Error((await response.json()).error || "Bootstrap non riuscito.");
        return response.json() as Promise<BootstrapPayload>;
      })
      .then((payload) => !disposed && setData(payload))
      .catch((reason) => !disposed && setError(reason instanceof Error ? reason.message : String(reason)));

    function connect() {
      if (disposed) return;
      setConnection("connecting");
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(`${protocol}//${location.host}/api/events`);
      socketRef.current = socket;

      socket.addEventListener("open", () => {
        attemptRef.current = 0;
        setConnection("live");
      });
      socket.addEventListener("message", (message) => {
        const event = JSON.parse(String(message.data)) as ServerEvent;
        if (event.type === "ready") setData(event.data);
        else if (event.type === "state") setData((current) => current ? { ...current, agent: event.data } : current);
        else if (event.type === "artifacts") setData((current) => current ? mergeArtifacts(current, event.artifacts) : current);
        else if (event.type === "environment") setData((current) => current ? { ...current, selectedEnvironment: event.environment } : current);
        else if (event.type === "sessions") setData((current) => current ? { ...current, sessions: event.sessions } : current);
        else if (event.type === "error") setError(event.message);
      });
      socket.addEventListener("close", () => {
        if (disposed) return;
        setConnection("offline");
        const timeout = Math.min(8_000, 700 * 2 ** attemptRef.current++);
        reconnectRef.current = window.setTimeout(connect, timeout);
      });
      socket.addEventListener("error", () => socket.close());
    }

    connect();
    return () => {
      disposed = true;
      if (reconnectRef.current) window.clearTimeout(reconnectRef.current);
      socketRef.current?.close();
    };
  }, []);

  const send = useCallback((command: ClientCommand) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setError("Il server non è connesso. Riprovo automaticamente.");
      return;
    }
    socket.send(JSON.stringify(command));
  }, []);

  return { data, connection, error, send, clearError: () => setError(undefined) };
}
