import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Search } from "lucide-react";
import Papa from "papaparse";

export function DataTable({ url, compact = false }: { url: string; compact?: boolean }) {
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [fields, setFields] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ field: string; direction: 1 | -1 }>();
  const [status, setStatus] = useState("Caricamento tabella…");

  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((response) => response.text())
      .then((text) => {
        const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true, dynamicTyping: false });
        setRows(parsed.data.slice(0, 10_000));
        setFields(parsed.meta.fields ?? []);
        setStatus("");
      })
      .catch((error) => error.name !== "AbortError" && setStatus("Tabella non leggibile."));
    return () => controller.abort();
  }, [url]);

  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    let result = normalized
      ? rows.filter((row) => fields.some((field) => String(row[field] ?? "").toLowerCase().includes(normalized)))
      : [...rows];
    if (sort) {
      result.sort((a, b) => String(a[sort.field] ?? "").localeCompare(String(b[sort.field] ?? ""), undefined, { numeric: true }) * sort.direction);
    }
    return result;
  }, [fields, query, rows, sort]);

  if (status) return <div className="viewer-status">{status}</div>;
  return (
    <div className={`data-table-shell ${compact ? "is-compact" : ""}`}>
      {!compact && (
        <div className="table-toolbar">
          <label className="search-field table-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filtra righe" /></label>
          <span>{visible.length.toLocaleString("it-IT")} / {rows.length.toLocaleString("it-IT")} righe</span>
        </div>
      )}
      <div className="table-scroll">
        <table>
          <thead><tr>{fields.map((field) => (
            <th key={field}>
              <button onClick={() => setSort((current) => current?.field === field ? { field, direction: current.direction === 1 ? -1 : 1 } : { field, direction: 1 })}>
                {field}{sort?.field === field && (sort.direction === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
              </button>
            </th>
          ))}</tr></thead>
          <tbody>{visible.slice(0, compact ? 12 : 250).map((row, index) => (
            <tr key={index}>{fields.map((field) => <td key={field}>{String(row[field] ?? "")}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
      {visible.length > (compact ? 12 : 250) && <div className="table-limit">Anteprima limitata alle prime {compact ? 12 : 250} righe filtrate.</div>}
    </div>
  );
}
