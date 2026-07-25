"use client";

// Production guest combobox for the reception reservation dialog.
//
// Identity model: the committed value is a canonical SelectedGuest (id + label
// replaced atomically). While a guest is selected the free-text input is NOT
// rendered — a selection card is — so the visible name can never drift from the
// bound id. "Değiştir" explicitly clears the selection before searching again.
//
// Search: instant client-side filtering over the preloaded guest list PLUS a
// debounced server search (fresh rows, full column set, works beyond the
// preload limit). A monotonic guard drops stale responses.

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Pencil, ExternalLink } from "@/components/ui/icons";
import { useAppLanguage } from "@/components/i18n/language-context";
import { referenceStrings } from "@/lib/reference-management/i18n";
import type { FrontOfficeGuest } from "@/lib/front-office/metrics";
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
import {
  createReceptionGuest,
  getReceptionGuest,
  searchReceptionGuests,
  updateReceptionGuest,
  type ReceptionGuestRow,
} from "@/server/actions/guest-lookup";
import type { GuestRequirements } from "@/lib/front-office/guest-requirements";

export type GuestComboboxHandle = {
  focus: () => void;
  openCreate: () => void;
};

type CreateFormState = {
  firstName: string;
  lastName: string;
  companyName: string;
  email: string;
  phone: string;
  nationality: string;
  country: string;
  city: string;
  dateOfBirth: string;
  gender: string;
  documentNumber: string;
  notes: string;
};

const EMPTY_CREATE: CreateFormState = {
  firstName: "",
  lastName: "",
  companyName: "",
  email: "",
  phone: "",
  nationality: "",
  country: "",
  city: "",
  dateOfBirth: "",
  gender: "",
  documentNumber: "",
  notes: "",
};

const FIELD =
  "h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm outline-none focus:border-[var(--pms-accent)]";

export const GuestCombobox = forwardRef<
  GuestComboboxHandle,
  {
    hotelId: string;
    initialGuests: FrontOfficeGuest[];
    value: SelectedGuest | null;
    onChange: (guest: SelectedGuest | null) => void;
    guestReq: GuestRequirements;
    error?: string | null;
    /** Called after a guest is committed (selected or created) — move focus on. */
    onCommitted?: () => void;
  }
>(function GuestCombobox(
  { hotelId, initialGuests, value, onChange, guestReq, error, onCommitted },
  ref,
) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [remote, setRemote] = useState<ReceptionGuestRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateFormState>(EMPTY_CREATE);
  const [createExpanded, setCreateExpanded] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [similar, setSimilar] = useState<ReceptionGuestRow[] | null>(null);
  const [createPending, setCreatePending] = useState(false);
  // Editing the SELECTED guest (distinct from "Değiştir" = pick another guest).
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<CreateFormState>(EMPTY_CREATE);
  const [editError, setEditError] = useState<string | null>(null);
  const [editPending, setEditPending] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const editFlightRef = useRef(false);
  const editFirstFieldRef = useRef<HTMLInputElement>(null);

  const rs = referenceStrings(useAppLanguage());
  const strings = rs.guestEditor;

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const createFirstFieldRef = useRef<HTMLInputElement>(null);
  const guardRef = useRef(createStaleGuard());
  const createFlightRef = useRef(false);

  const localMatches = useMemo(
    () => filterGuests(initialGuests as GuestSearchRow[], query, 8),
    [initialGuests, query],
  );
  const results = useMemo(
    () => mergeGuestResults(remote as GuestSearchRow[], localMatches).slice(0, 8),
    [remote, localMatches],
  );
  // The "+ create" row is part of keyboard navigation: index === results.length.
  const createRowIndex = results.length;

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setRemote([]);
      setSearching(false);
      setSearchError(null);
      return;
    }
    const requestId = guardRef.current.next();
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const outcome = await searchReceptionGuests(trimmed);
      if (!guardRef.current.isCurrent(requestId)) return; // stale response — drop
      setSearching(false);
      if (outcome.ok) {
        setRemote(outcome.guests);
        setSearchError(null);
      } else {
        setSearchError(outcome.error);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  function openCreatePanel() {
    const parsed = parseGuestName(query);
    setCreateForm({ ...EMPTY_CREATE, firstName: parsed.firstName, lastName: parsed.lastName });
    setSimilar(null);
    setCreateError(null);
    setCreateOpen(true);
    setOpen(false);
    window.setTimeout(() => createFirstFieldRef.current?.focus(), 0);
  }

  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
    openCreate: () => {
      if (!value) openCreatePanel();
    },
  }));

  function commitGuest(row: GuestSearchRow) {
    // Atomic replacement of label + id: one object, one state update.
    onChange(toSelectedGuest(row, hotelId));
    setOpen(false);
    setQuery("");
    setRemote([]);
    setCreateOpen(false);
    setSimilar(null);
    onCommitted?.();
  }

  function clearSelection(refocus: boolean) {
    onChange(null);
    setQuery("");
    setRemote([]);
    if (refocus) window.setTimeout(() => inputRef.current?.focus(), 0);
  }

  function openEditPanel() {
    if (!value) return;
    // Prefill from the committed selection first (instant), then refresh from the
    // freshest server row so the compact editor never edits a stale label.
    setEditForm({
      ...EMPTY_CREATE,
      firstName: value.firstName ?? "",
      lastName: value.lastName ?? "",
      companyName: value.companyName ?? "",
      email: value.email ?? "",
      phone: value.phone ?? "",
      city: value.city ?? "",
    });
    setEditError(null);
    setEditOpen(true);
    setEditLoading(true);
    window.setTimeout(() => editFirstFieldRef.current?.focus(), 0);
    void getReceptionGuest(value.id).then((outcome) => {
      setEditLoading(false);
      if (outcome.ok) {
        const g = outcome.guest;
        setEditForm((form) => ({
          ...form,
          firstName: g.first_name ?? "",
          lastName: g.last_name ?? "",
          companyName: g.company_name ?? "",
          email: g.email ?? "",
          phone: g.phone ?? "",
          city: g.city ?? "",
        }));
      }
    });
  }

  async function submitEdit() {
    if (!value || editFlightRef.current) return; // single-flight
    if (!editForm.firstName.trim() && !editForm.lastName.trim() && !editForm.companyName.trim()) {
      setEditError(strings.nameRequired);
      return;
    }
    editFlightRef.current = true;
    setEditPending(true);
    setEditError(null);
    try {
      const outcome = await updateReceptionGuest({
        id: value.id,
        firstName: editForm.firstName,
        lastName: editForm.lastName,
        companyName: editForm.companyName,
        email: editForm.email,
        phone: editForm.phone,
        city: editForm.city,
      });
      if (outcome.ok) {
        // Refresh the label/subtitle in place; the SAME guest stays selected.
        onChange(toSelectedGuest(outcome.guest, hotelId));
        setEditOpen(false);
        return;
      }
      setEditError(outcome.error); // entered values stay intact for retry
    } finally {
      editFlightRef.current = false;
      setEditPending(false);
    }
  }

  function setEdit<K extends keyof CreateFormState>(key: K) {
    return (event: React.ChangeEvent<HTMLInputElement>) =>
      setEditForm((form) => ({ ...form, [key]: event.target.value }));
  }

  function requiredCreateError(): string | null {
    const email = createForm.email.trim();
    const phone = createForm.phone.trim();
    const doc = createForm.documentNumber.trim();
    if (!createForm.firstName.trim() && !createForm.lastName.trim() && !createForm.companyName.trim())
      return "Ad, soyad veya firma adı gerekli.";
    if (guestReq.email && !email) return "Misafir e-postası zorunlu (otel ayarı).";
    if (guestReq.phone && !phone) return "Misafir telefonu zorunlu (otel ayarı).";
    if (guestReq.idDocument && !doc) return "TCKN / pasaport no zorunlu (otel ayarı).";
    if (guestReq.phoneOrEmailOrId && !email && !phone && !doc)
      return "Telefon, e-posta veya kimlikten en az biri zorunlu (otel ayarı).";
    if (guestReq.birthDate && !createForm.dateOfBirth.trim()) return "Doğum tarihi zorunlu (otel ayarı).";
    if (guestReq.nationality && !createForm.nationality.trim()) return "Uyruk zorunlu (otel ayarı).";
    if (guestReq.gender && !createForm.gender.trim()) return "Cinsiyet zorunlu (otel ayarı).";
    return null;
  }

  async function submitCreate(confirmDespiteSimilar: boolean) {
    if (createFlightRef.current) return; // single-flight: no double creation
    const requiredError = requiredCreateError();
    if (requiredError) {
      setCreateError(requiredError);
      return;
    }
    createFlightRef.current = true;
    setCreatePending(true);
    setCreateError(null);
    try {
      const outcome = await createReceptionGuest({
        firstName: createForm.firstName,
        lastName: createForm.lastName,
        companyName: createForm.companyName,
        email: createForm.email,
        phone: createForm.phone,
        nationality: createForm.nationality,
        country: createForm.country,
        city: createForm.city,
        dateOfBirth: createForm.dateOfBirth,
        gender: createForm.gender,
        documentNumber: createForm.documentNumber,
        notes: createForm.notes,
        confirmDespiteSimilar,
      });
      if (outcome.ok) {
        commitGuest(outcome.guest);
        return;
      }
      if (outcome.code === "similar") {
        setSimilar(outcome.candidates);
        return;
      }
      setCreateError(outcome.error); // entered values stay intact for retry
    } finally {
      createFlightRef.current = false;
      setCreatePending(false);
    }
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlight(0);
        return;
      }
      const max = createRowIndex; // last navigable index = create row
      setHighlight((current) =>
        event.key === "ArrowDown"
          ? current >= max
            ? 0
            : current + 1
          : current <= 0
            ? max
            : current - 1,
      );
      return;
    }
    if (event.key === "Enter") {
      // Plain Enter never submits the reservation while choosing a guest.
      event.preventDefault();
      if (!open) return;
      if (highlight === createRowIndex) openCreatePanel();
      else if (results[highlight]) commitGuest(results[highlight]);
      return;
    }
    if (event.key === "Escape" && open) {
      event.stopPropagation(); // close the list first; a second Esc closes the dialog
      setOpen(false);
      return;
    }
    if (event.key === "Tab") setOpen(false);
  }

  function set<K extends keyof CreateFormState>(key: K) {
    return (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setCreateForm((form) => ({ ...form, [key]: event.target.value }));
  }

  const showEmail = guestReq.email || guestReq.phoneOrEmailOrId || true;
  const showPhone = guestReq.phone || guestReq.phoneOrEmailOrId || true;

  // ── Editing the SELECTED guest: prefilled, keeps the same guest bound ──────
  if (value && editOpen) {
    return (
      <div
        data-testid="guest-edit-panel"
        className="grid gap-2 rounded-xl border border-[var(--pms-accent)] bg-[var(--pms-card2)] p-3"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            void submitEdit();
          }
          if (event.key === "Escape") {
            event.stopPropagation();
            setEditOpen(false);
          }
        }}
      >
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold">{strings.title}</p>
          <button
            type="button"
            onClick={() => setEditOpen(false)}
            className="rounded-lg border border-[var(--pms-border)] px-2 py-0.5 text-xs"
          >
            {rs.actions.cancel}
          </button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <input ref={editFirstFieldRef} value={editForm.firstName} onChange={setEdit("firstName")} placeholder={`${strings.firstName} *`} className={FIELD} />
          <input value={editForm.lastName} onChange={setEdit("lastName")} placeholder={strings.lastName} className={FIELD} />
          <input value={editForm.email} onChange={setEdit("email")} type="email" placeholder={strings.email} className={FIELD} />
          <input value={editForm.phone} onChange={setEdit("phone")} placeholder={strings.phone} className={FIELD} />
          <input value={editForm.companyName} onChange={setEdit("companyName")} placeholder={strings.company} className={FIELD} />
          <input value={editForm.city} onChange={setEdit("city")} placeholder={strings.city} className={FIELD} />
        </div>
        {editLoading ? (
          <p className="text-xs text-[var(--pms-text-dim)]">{rs.actions.loading}</p>
        ) : null}
        {editError ? (
          <p className="rounded-lg border border-[var(--pms-red)] bg-[var(--pms-red-soft)] px-2 py-1.5 text-xs text-[var(--pms-red)]">
            {editError}
          </p>
        ) : null}
        <button
          type="button"
          disabled={editPending}
          onClick={() => void submitEdit()}
          className="h-10 rounded-xl bg-[var(--pms-accent)] font-semibold text-white disabled:opacity-50"
        >
          {editPending ? rs.actions.saving : strings.save}
        </button>
      </div>
    );
  }

  // ── Selected guest card: identity is committed, no free text rendered ──────
  if (value && !createOpen) {
    const secondary = guestSecondaryLine({ email: value.email, phone: value.phone, city: value.city });
    return (
      <div
        data-testid="guest-selected-card"
        className="flex items-center gap-2 rounded-xl border border-[var(--pms-green)] bg-[var(--pms-green-soft)] px-3 py-2"
      >
        <span aria-hidden className="text-[var(--pms-green)]">✓</span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{value.displayName}</div>
          {secondary ? (
            <div className="truncate text-xs text-[var(--pms-text-dim)]">{secondary}</div>
          ) : null}
        </div>
        {/* Edit THIS guest (distinct from "Değiştir" = choose a different one). */}
        <button
          type="button"
          aria-label={strings.editThis}
          title={strings.editThis}
          onClick={openEditPanel}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--pms-border)] bg-[var(--pms-panel)]"
        >
          <Pencil size={14} />
        </button>
        <a
          href={`/guests?selected=${value.id}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={strings.fullCardAria}
          title={strings.fullCardAria}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--pms-border)] bg-[var(--pms-panel)]"
        >
          <ExternalLink size={14} />
        </a>
        <button
          type="button"
          onClick={() => clearSelection(true)}
          className="shrink-0 rounded-lg border border-[var(--pms-border)] bg-[var(--pms-panel)] px-2.5 py-1 text-xs font-semibold"
        >
          Değiştir
        </button>
        <button
          type="button"
          aria-label="Misafiri kaldır"
          onClick={() => clearSelection(false)}
          className="shrink-0 rounded-lg border border-[var(--pms-border)] bg-[var(--pms-panel)] px-2 py-1 text-xs"
        >
          ✕
        </button>
      </div>
    );
  }

  // ── Inline creation panel ──────────────────────────────────────────────────
  if (createOpen) {
    return (
      <div
        className="grid gap-2 rounded-xl border border-[var(--pms-accent)] bg-[var(--pms-card2)] p-3"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            void submitCreate(false);
          }
          if (event.key === "Escape") {
            event.stopPropagation();
            setCreateOpen(false);
            window.setTimeout(() => inputRef.current?.focus(), 0);
          }
        }}
      >
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold">Yeni misafir</p>
          <button
            type="button"
            onClick={() => {
              setCreateOpen(false);
              window.setTimeout(() => inputRef.current?.focus(), 0);
            }}
            className="rounded-lg border border-[var(--pms-border)] px-2 py-0.5 text-xs"
          >
            Vazgeç
          </button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            ref={createFirstFieldRef}
            value={createForm.firstName}
            onChange={set("firstName")}
            placeholder="Ad *"
            className={FIELD}
          />
          <input value={createForm.lastName} onChange={set("lastName")} placeholder="Soyad" className={FIELD} />
          {showEmail ? (
            <input
              value={createForm.email}
              onChange={set("email")}
              type="email"
              placeholder={`E-posta${guestReq.email ? " *" : ""}`}
              className={FIELD}
            />
          ) : null}
          {showPhone ? (
            <input
              value={createForm.phone}
              onChange={set("phone")}
              placeholder={`Telefon${guestReq.phone ? " *" : ""}`}
              className={FIELD}
            />
          ) : null}
          {guestReq.idDocument || guestReq.phoneOrEmailOrId ? (
            <input
              value={createForm.documentNumber}
              onChange={set("documentNumber")}
              placeholder={`TCKN / Pasaport${guestReq.idDocument ? " *" : ""}`}
              className={FIELD}
            />
          ) : null}
          {guestReq.birthDate ? (
            <input value={createForm.dateOfBirth} onChange={set("dateOfBirth")} type="date" className={FIELD} />
          ) : null}
          {guestReq.nationality ? (
            <input value={createForm.nationality} onChange={set("nationality")} placeholder="Uyruk *" className={FIELD} />
          ) : null}
          {guestReq.gender ? (
            <select value={createForm.gender} onChange={set("gender")} className={FIELD}>
              <option value="">Cinsiyet *</option>
              <option value="female">Kadın</option>
              <option value="male">Erkek</option>
              <option value="diverse">Diğer</option>
              <option value="not_specified">Belirtilmemiş</option>
            </select>
          ) : null}
        </div>
        {createExpanded ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <input value={createForm.companyName} onChange={set("companyName")} placeholder="Firma" className={FIELD} />
            {!guestReq.nationality ? (
              <input value={createForm.nationality} onChange={set("nationality")} placeholder="Uyruk" className={FIELD} />
            ) : null}
            <input value={createForm.country} onChange={set("country")} placeholder="Ülke" className={FIELD} />
            <input value={createForm.city} onChange={set("city")} placeholder="Şehir" className={FIELD} />
            {!guestReq.birthDate ? (
              <input value={createForm.dateOfBirth} onChange={set("dateOfBirth")} type="date" className={FIELD} />
            ) : null}
            {!(guestReq.idDocument || guestReq.phoneOrEmailOrId) ? (
              <input
                value={createForm.documentNumber}
                onChange={set("documentNumber")}
                placeholder="TCKN / Pasaport"
                className={FIELD}
              />
            ) : null}
            <input
              value={createForm.notes}
              onChange={set("notes")}
              placeholder="Not"
              className={cn(FIELD, "sm:col-span-2")}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setCreateExpanded(true)}
            className="justify-self-start text-xs font-semibold text-[var(--pms-accent)]"
          >
            Daha fazla alan (firma, adres, kimlik…)
          </button>
        )}
        {similar?.length ? (
          <div className="grid gap-1.5 rounded-lg border border-[var(--pms-amber)] bg-[var(--pms-amber-soft)] p-2">
            <p className="text-xs font-semibold text-[var(--pms-amber)]">
              Aynı isimde misafir(ler) var — birini seçin veya yine de oluşturun:
            </p>
            {similar.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                onClick={() => commitGuest(candidate)}
                className="rounded-lg bg-[var(--pms-panel)] px-2 py-1.5 text-left text-sm hover:bg-[var(--pms-card)]"
              >
                <span className="font-semibold">{guestDisplayName(candidate)}</span>
                <span className="ml-2 text-xs text-[var(--pms-text-dim)]">
                  {guestSecondaryLine(candidate) || "iletişim bilgisi yok"}
                </span>
              </button>
            ))}
            <button
              type="button"
              disabled={createPending}
              onClick={() => void submitCreate(true)}
              className="rounded-lg border border-[var(--pms-amber)] px-2 py-1.5 text-xs font-semibold text-[var(--pms-amber)] disabled:opacity-50"
            >
              Yine de yeni misafir oluştur
            </button>
          </div>
        ) : null}
        {createError ? (
          <p className="rounded-lg border border-[var(--pms-red)] bg-[var(--pms-red-soft)] px-2 py-1.5 text-xs text-[var(--pms-red)]">
            {createError}
          </p>
        ) : null}
        <button
          type="button"
          disabled={createPending}
          onClick={() => void submitCreate(false)}
          className="h-10 rounded-xl bg-[var(--pms-accent)] font-semibold text-white disabled:opacity-50"
        >
          {createPending ? "Kaydediliyor…" : "Misafiri kaydet"}
        </button>
      </div>
    );
  }

  // ── Search input + results ─────────────────────────────────────────────────
  return (
    <div
      ref={containerRef}
      className="relative"
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget as Node)) setOpen(false);
      }}
    >
      <input
        ref={inputRef}
        role="combobox"
        aria-expanded={open}
        aria-controls="guest-combobox-results"
        aria-autocomplete="list"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setHighlight(0);
        }}
        onFocus={() => {
          if (query.trim()) setOpen(true);
        }}
        onKeyDown={onInputKeyDown}
        placeholder="Misafir ara: ad, soyad, e-posta, telefon…"
        className={cn(FIELD, error && "border-[var(--pms-red)]")}
        data-testid="guest-search-input"
      />
      {error ? <p className="mt-1 text-xs text-[var(--pms-red)]">{error}</p> : null}
      {open && query.trim() ? (
        <div
          id="guest-combobox-results"
          role="listbox"
          className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-[var(--pms-border)] bg-[var(--pms-panel)] p-1 shadow-xl"
        >
          {results.map((guest, index) => {
            const row = guest as ReceptionGuestRow;
            const secondary = guestSecondaryLine(row);
            return (
              <button
                type="button"
                key={guest.id}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => commitGuest(guest)}
                onMouseEnter={() => setHighlight(index)}
                className={cn(
                  "block w-full rounded-lg px-3 py-2 text-left",
                  index === highlight ? "bg-[var(--pms-card)]" : "hover:bg-[var(--pms-card)]",
                )}
              >
                <div className="flex items-center gap-2">
                  <span className="min-w-0 truncate font-semibold">{guestDisplayName(row)}</span>
                  {row.vip ? (
                    <span className="rounded bg-[var(--pms-purple-soft)] px-1 text-[10px] font-bold text-[var(--pms-purple)]">
                      VIP
                    </span>
                  ) : null}
                  {row.blacklist ? (
                    <span className="rounded bg-[var(--pms-red-soft)] px-1 text-[10px] font-bold text-[var(--pms-red)]">
                      KARA LİSTE
                    </span>
                  ) : null}
                </div>
                <div className="truncate text-xs text-[var(--pms-text-dim)]">
                  {secondary || "iletişim bilgisi yok"}
                </div>
              </button>
            );
          })}
          {searching ? (
            <p className="px-3 py-2 text-xs text-[var(--pms-text-dim)]">Aranıyor…</p>
          ) : null}
          {!searching && !results.length ? (
            <p className="px-3 py-2 text-xs text-[var(--pms-text-dim)]">Eşleşen misafir yok.</p>
          ) : null}
          {searchError ? (
            <p className="px-3 py-2 text-xs text-[var(--pms-red)]">{searchError}</p>
          ) : null}
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={openCreatePanel}
            onMouseEnter={() => setHighlight(createRowIndex)}
            className={cn(
              "block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-[var(--pms-accent)]",
              highlight === createRowIndex ? "bg-[var(--pms-card)]" : "hover:bg-[var(--pms-card)]",
            )}
            data-testid="guest-create-row"
          >
            + Yeni misafir oluştur{query.trim() ? `: “${query.trim()}”` : ""}
          </button>
        </div>
      ) : null}
    </div>
  );
});
