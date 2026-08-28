import { MessageSquareText, Plus } from "lucide-react";
import type { SessionSummary } from "../../shared/contracts";

export function SessionList({ sessions, activeId, onOpen, onNew }: {
  sessions: SessionSummary[];
  activeId: string;
  onOpen(id: string): void;
  onNew(): void;
}) {
  return (
    <section className="sidebar-section session-section">
      <div className="section-label">
        <span>Sessioni</span>
        <button className="icon-button compact" onClick={onNew} aria-label="Nuova sessione"><Plus size={15} /></button>
      </div>
      <div className="session-list">
        {sessions.slice(0, 12).map((session) => (
          <button key={session.id} className={`session-row ${activeId === session.id ? "is-active" : ""}`} onClick={() => onOpen(session.id)}>
            <MessageSquareText size={14} />
            <span>
              <strong>{session.name || session.firstMessage || "Nuova analisi"}</strong>
              <small>{session.messageCount} messaggi · {new Date(session.modified).toLocaleDateString("it-IT")}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
