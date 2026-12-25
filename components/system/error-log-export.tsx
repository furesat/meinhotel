"use client";

import { useAppLanguage } from "@/components/i18n/language-context";
import { formatHotelDateTime } from "@/lib/dates/format";
import { systemHealthStrings } from "@/lib/system-health-i18n";

type ErrorLogRow = {
  id: string;
  user_id: string | null;
  error_type: string;
  message: string;
  stack_trace: string | null;
  component_context: string | null;
  page_url: string | null;
  route_path: string | null;
  menu_context: string | null;
  user_agent: string | null;
  created_at: string;
};

type Props = {
  rows: ErrorLogRow[];
  timezone: string;
};

const PREVIEW = 8;

function csvCell(value: string | null) {
  // A leading = + - @ would run as a formula when the file is opened in Excel.
  const text = String(value ?? "").replace(/^(?=[=+\-@\t\r])/, "'");
  return `"${text.replaceAll('"', '""')}"`;
}

export function ErrorLogExport({ rows, timezone }: Props) {
  const language = useAppLanguage();
  const t = systemHealthStrings[language];
  function exportCsv() {
    const headers = ["created_at", "error_type", "menu_context", "route_path", "page_url", "component_context", "user_id", "message", "stack_trace", "user_agent"];
    const lines = [
      headers.map(csvCell).join(","),
      ...rows.map((row) => headers.map((key) => csvCell(row[key as keyof ErrorLogRow] ?? null)).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `meinhotel-error-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="rounded-3xl border border-neutral-800 bg-neutral-900 p-6 text-neutral-100 shadow-2xl shadow-black/20">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-white">{t.title}</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-400">{t.intro}</p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!rows.length}
        >{t.export}</button>
      </div>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800 [-webkit-overflow-scrolling:touch]" aria-label={t.table}>
        <table className="w-full min-w-[1280px] text-left text-sm">
          <thead className="bg-neutral-950 text-xs uppercase tracking-[0.2em] text-neutral-400">
            <tr>{Object.values(t.columns).map((label) => <th key={label} className="p-3">{label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-neutral-800 bg-neutral-900">
            {rows.slice(0, PREVIEW).map((row) => (
              <tr key={row.id} className="text-neutral-300">
                <td className="p-3 text-xs text-neutral-400">{formatHotelDateTime(row.created_at, timezone, language)}</td>
                <td className="p-3"><span className="rounded-full border border-neutral-700 px-2 py-1 text-xs text-neutral-200">{row.error_type}</span></td>
                <td className="max-w-[180px] p-3 font-medium text-neutral-300">{row.menu_context ?? "—"}</td>
                <td className="max-w-[260px] break-words p-3 text-xs text-neutral-400">{row.route_path ?? row.page_url ?? "—"}</td>
                <td className="max-w-[220px] p-3 text-neutral-400">{row.component_context ?? "—"}</td>
                <td className="max-w-sm whitespace-normal p-3 leading-5">{row.message}</td>
                <td className="max-w-md whitespace-pre-wrap p-3 text-xs leading-5 text-neutral-400">{row.stack_trace ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? <p className="p-4 text-sm text-neutral-400">{t.empty}</p> : null}
        {rows.length > PREVIEW ? <p className="p-4 text-sm text-neutral-400">{t.latest.replace("{{count}}", String(PREVIEW))}</p> : null}
      </div>
    </div>
  );
}
