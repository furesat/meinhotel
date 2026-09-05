"use client";

import { useRef, useState } from "react";

/**
 * Makes the per-section search box on the definitions screen actually filter.
 *
 * The box used to be a decoration: an input with no value, no handler and no
 * name, sitting above lists that can hold hundreds of rows. Sections are
 * server-rendered, so instead of lifting all that data into the client this
 * filters the rendered rows by their SUMMARY text (code / name / type), which
 * is what an operator scans for. Matching the collapsed body too would make
 * every row hit on common field labels.
 */
export function DefinitionFilter({
  placeholder,
  noMatchLabel,
  children,
}: {
  placeholder: string;
  noMatchLabel: string;
  children: React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<number | null>(null);

  function applyFilter(next: string) {
    setQuery(next);
    const root = containerRef.current;
    if (!root) return;
    // Turkish casing: "İSTANBUL" must match "istanbul" (dotted/dotless i).
    const needle = next.trim().toLocaleLowerCase("tr");
    const rows = Array.from(root.querySelectorAll<HTMLElement>(":scope > details"));
    let shown = 0;
    for (const row of rows) {
      const summary = row.querySelector("summary")?.textContent ?? "";
      const hit = !needle || summary.toLocaleLowerCase("tr").includes(needle);
      row.hidden = !hit;
      if (hit) shown += 1;
    }
    setMatches(needle ? shown : null);
  }

  return (
    <>
      <input
        type="search"
        value={query}
        onChange={(event) => applyFilter(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-10 w-full max-w-sm rounded-xl border px-3 text-sm"
      />
      <div ref={containerRef} className="space-y-3">
        {children}
      </div>
      {matches === 0 ? (
        <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">{noMatchLabel}</p>
      ) : null}
    </>
  );
}
