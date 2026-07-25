"use client";

// GuestPicker — ONE reusable, slot-capable guest selector used by every occupant
// slot (primary + accompanying). It is the extracted, unified foundation the
// task asked for: search existing guests, select, create, edit, clear/replace,
// open the full card in a new tab, with loading/empty states, duplicate
// protection and safe structured errors.
//
// Test seam: all server access is INJECTED via `adapters` (search/create/update/
// load). This module imports NO server action at runtime (only types, which are
// erased), so it can be mounted in a jsdom/browser harness with mock adapters.
// The real adapters live in guest-picker-adapters.ts.

import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, ExternalLink } from "@/components/ui/icons";
import { useAppLanguage } from "@/components/i18n/language-context";
import { referenceStrings } from "@/lib/reference-management/i18n";
import {
  createStaleGuard,
  filterGuests,
  guestDisplayName,
  guestSecondaryLine,
  mergeGuestResults,
  toSelectedGuest,
  type GuestSearchRow,
  type SelectedGuest,
} from "@/lib/front-office/guest-selection";
import { parseGuestName } from "@/lib/front-office/guest-name";
import type {
  CreateReceptionGuestInput,
  CreateReceptionGuestResult,
  GuestRecordResult,
  GuestSearchResult,
  ReceptionGuestRow,
  UpdateReceptionGuestInput,
  UpdateReceptionGuestResult,
} from "@/server/actions/guest-lookup";

export type GuestPickerAdapters = {
  search: (query: string) => Promise<GuestSearchResult>;
  create: (input: CreateReceptionGuestInput) => Promise<CreateReceptionGuestResult>;
  update: (input: UpdateReceptionGuestInput) => Promise<UpdateReceptionGuestResult>;
  load: (id: string) => Promise<GuestRecordResult>;
};

const FIELD =
  "h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm text-[var(--pms-text)] outline-none focus:border-[var(--pms-accent)]";

type Draft = { firstName: string; lastName: string; email: string; phone: string; nationality: string; dateOfBirth: string };
const EMPTY_DRAFT: Draft = { firstName: "", lastName: "", email: "", phone: "", nationality: "", dateOfBirth: "" };

export function GuestPicker({
  hotelId,
  value,
  onChange,
  adapters,
  initialGuests = [],
  placeholder,
  canEditProfile = true,
  fullCardHref,
  prefillNationality,
  testId,
}: {
  hotelId: string;
  value: SelectedGuest | null;
  onChange: (guest: SelectedGuest | null) => void;
  adapters: GuestPickerAdapters;
  initialGuests?: GuestSearchRow[];
  placeholder?: string;
  canEditProfile?: boolean;
  fullCardHref?: (id: string) => string;
  /** Nationality to seed a NEW guest (e.g. a child inheriting the primary's). */
  prefillNationality?: string | null;
  testId?: string;
}) {
  const strings = referenceStrings(useAppLanguage());
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<ReceptionGuestRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [mode, setMode] = useState<"idle" | "create" | "edit">("idle");
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [similar, setSimilar] = useState<ReceptionGuestRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const guard = useRef(createStaleGuard());
  const flight = useRef(false);

  const localMatches = useMemo(() => filterGuests(initialGuests, query, 8), [initialGuests, query]);
  const results = useMemo(
    () => mergeGuestResults(remote as GuestSearchRow[], localMatches).slice(0, 8),
    [remote, localMatches],
  );

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setRemote([]);
      setSearching(false);
      return;
    }
    const id = guard.current.next();
    setSearching(true);
    const timer = setTimeout(async () => {
      const outcome = await adapters.search(trimmed);
      if (!guard.current.isCurrent(id)) return; // stale-response guard
      setSearching(false);
      if (outcome.ok) setRemote(outcome.guests);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, adapters]);

  function commit(row: GuestSearchRow) {
    onChange(toSelectedGuest(row, hotelId));
    setQuery("");
    setRemote([]);
    setOpen(false);
    setMode("idle");
    setSimilar(null);
  }

  function openCreate() {
    const parsed = parseGuestName(query);
    setDraft({ ...EMPTY_DRAFT, firstName: parsed.firstName, lastName: parsed.lastName, nationality: prefillNationality ?? "" });
    setSimilar(null);
    setError(null);
    setMode("create");
    setOpen(false);
  }

  function openEdit() {
    if (!value) return;
    setDraft({ ...EMPTY_DRAFT, firstName: value.firstName ?? "", lastName: value.lastName ?? "", email: value.email ?? "", phone: value.phone ?? "" });
    setError(null);
    setMode("edit");
    setLoading(true);
    void adapters.load(value.id).then((outcome) => {
      setLoading(false);
      if (outcome.ok) {
        const g = outcome.guest;
        setDraft((current) => ({
          ...current,
          firstName: g.first_name ?? "",
          lastName: g.last_name ?? "",
          email: g.email ?? "",
          phone: g.phone ?? "",
          nationality: g.nationality ?? "",
        }));
      } else {
        setError(strings.errors[outcome.code === "cross_hotel" ? "cross_hotel" : "not_found"]);
      }
    });
  }

  async function submit(confirmDespiteSimilar: boolean) {
    if (flight.current) return; // single-flight
    if (!draft.firstName.trim() && !draft.lastName.trim()) {
      setError(strings.guestEditor.nameRequired);
      return;
    }
    flight.current = true;
    setPending(true);
    setError(null);
    try {
      if (mode === "create") {
        const outcome = await adapters.create({
          firstName: draft.firstName,
          lastName: draft.lastName,
          email: draft.email,
          phone: draft.phone,
          nationality: draft.nationality,
          dateOfBirth: draft.dateOfBirth,
          confirmDespiteSimilar,
        });
        if (outcome.ok) return commit(outcome.guest);
        if (outcome.code === "similar") {
          setSimilar(outcome.candidates);
          return;
        }
        setError(outcome.error);
      } else if (mode === "edit" && value) {
        const outcome = await adapters.update({
          id: value.id,
          firstName: draft.firstName,
          lastName: draft.lastName,
          email: draft.email,
          phone: draft.phone,
        });
        if (outcome.ok) return commit(outcome.guest);
        setError(outcome.error);
      }
    } finally {
      flight.current = false;
      setPending(false);
    }
  }

  // ── Editor (create/edit) ────────────────────────────────────────────────────
  if (mode !== "idle") {
    return (
      <div
        data-testid={testId ? `${testId}-editor` : undefined}
        className="grid gap-2 rounded-xl border border-[var(--pms-accent)] bg-[var(--pms-card2)] p-3"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            void submit(false);
          }
          if (event.key === "Escape") {
            event.stopPropagation();
            setMode("idle");
          }
        }}
      >
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold">{mode === "create" ? strings.actions.new : strings.guestEditor.title}</p>
          <button type="button" onClick={() => setMode("idle")} className="rounded-lg border border-[var(--pms-border)] px-2 py-0.5 text-xs">
            {strings.actions.cancel}
          </button>
        </div>
        {loading ? <p className="text-xs text-[var(--pms-text-dim)]">{strings.actions.loading}</p> : null}
        <div className="grid gap-2 sm:grid-cols-2">
          <input value={draft.firstName} onChange={(e) => setDraft((d) => ({ ...d, firstName: e.target.value }))} placeholder={`${strings.guestEditor.firstName} *`} className={FIELD} data-testid={testId ? `${testId}-first` : undefined} />
          <input value={draft.lastName} onChange={(e) => setDraft((d) => ({ ...d, lastName: e.target.value }))} placeholder={strings.guestEditor.lastName} className={FIELD} />
          <input value={draft.email} onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))} type="email" placeholder={strings.guestEditor.email} className={FIELD} />
          <input value={draft.phone} onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))} placeholder={strings.guestEditor.phone} className={FIELD} />
        </div>
        {similar?.length ? (
          <div className="grid gap-1.5 rounded-lg border border-[var(--pms-amber)] bg-[var(--pms-amber-soft)] p-2">
            <p className="text-xs font-semibold text-[var(--pms-amber)]">{strings.errors.duplicate}</p>
            {similar.map((candidate) => (
              <button key={candidate.id} type="button" onClick={() => commit(candidate)} className="rounded-lg bg-[var(--pms-panel)] px-2 py-1.5 text-left text-sm hover:bg-[var(--pms-card)]">
                <span className="font-semibold">{guestDisplayName(candidate)}</span>{" "}
                <span className="text-xs text-[var(--pms-text-dim)]">{guestSecondaryLine(candidate)}</span>
              </button>
            ))}
            <button type="button" disabled={pending} onClick={() => void submit(true)} className="rounded-lg border border-[var(--pms-amber)] px-2 py-1.5 text-xs font-semibold text-[var(--pms-amber)] disabled:opacity-50">
              {strings.actions.new}
            </button>
          </div>
        ) : null}
        {error ? <p role="alert" className="rounded-lg border border-[var(--pms-red)] bg-[var(--pms-red-soft)] px-2 py-1.5 text-xs text-[var(--pms-red)]">{error}</p> : null}
        <button type="button" disabled={pending} onClick={() => void submit(false)} className="h-10 rounded-xl bg-[var(--pms-accent)] font-semibold text-white disabled:opacity-50" data-testid={testId ? `${testId}-save` : undefined}>
          {pending ? strings.actions.saving : strings.actions.save}
        </button>
      </div>
    );
  }

  // ── Selected guest card ─────────────────────────────────────────────────────
  if (value) {
    const secondary = guestSecondaryLine({ email: value.email, phone: value.phone, city: value.city });
    return (
      <div data-testid={testId ? `${testId}-selected` : undefined} className="flex items-center gap-2 rounded-xl border border-[var(--pms-green)] bg-[var(--pms-green-soft)] px-3 py-2">
        <span aria-hidden className="text-[var(--pms-green)]">✓</span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{value.displayName}</div>
          {secondary ? <div className="truncate text-xs text-[var(--pms-text-dim)]">{secondary}</div> : null}
        </div>
        {canEditProfile ? (
          <button type="button" aria-label={strings.guestEditor.editThis} title={strings.guestEditor.editThis} onClick={openEdit} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--pms-border)] bg-[var(--pms-panel)]" data-testid={testId ? `${testId}-edit` : undefined}>
            <Pencil size={14} />
          </button>
        ) : null}
        {fullCardHref ? (
          <a href={fullCardHref(value.id)} target="_blank" rel="noopener noreferrer" aria-label={strings.guestEditor.fullCardAria} title={strings.guestEditor.fullCardAria} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--pms-border)] bg-[var(--pms-panel)]">
            <ExternalLink size={14} />
          </a>
        ) : null}
        <button type="button" onClick={() => onChange(null)} className="shrink-0 rounded-lg border border-[var(--pms-border)] bg-[var(--pms-panel)] px-2.5 py-1 text-xs font-semibold">
          {strings.actions.change}
        </button>
      </div>
    );
  }

  // ── Search input + results ──────────────────────────────────────────────────
  return (
    <div ref={containerRef} className="relative" onBlur={(e) => { if (!containerRef.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <input
        role="combobox"
        aria-expanded={open}
        aria-controls={`guest-picker-list-${testId ?? "x"}`}
        aria-autocomplete="list"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => { if (query.trim()) setOpen(true); }}
        placeholder={placeholder ?? strings.actions.search}
        className={FIELD}
        data-testid={testId ? `${testId}-search` : undefined}
      />
      {open && query.trim() ? (
        <div id={`guest-picker-list-${testId ?? "x"}`} role="listbox" className="absolute z-30 mt-1 w-full overflow-hidden rounded-xl border border-[var(--pms-border)] bg-[var(--pms-panel)] p-1 shadow-xl">
          {results.map((guest) => {
            const row = guest as ReceptionGuestRow;
            return (
              <button key={guest.id} type="button" role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={() => commit(guest)} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-[var(--pms-card)]" data-testid={testId ? `${testId}-result` : undefined}>
                <span className="font-semibold">{guestDisplayName(row)}</span>
                <span className="ml-2 text-xs text-[var(--pms-text-dim)]">{guestSecondaryLine(row) || "—"}</span>
              </button>
            );
          })}
          {searching ? <p className="px-3 py-2 text-xs text-[var(--pms-text-dim)]">{strings.actions.loading}</p> : null}
          {!searching && !results.length ? <p className="px-3 py-2 text-xs text-[var(--pms-text-dim)]">{strings.actions.noResults}</p> : null}
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={openCreate} className="block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-[var(--pms-accent)] hover:bg-[var(--pms-card)]" data-testid={testId ? `${testId}-create` : undefined}>
            + {strings.actions.new}
          </button>
        </div>
      ) : null}
    </div>
  );
}
