"use client";

// ManagedReferenceField — one consistent field that lets an operator SELECT a
// hotel-managed record and, when authorized, CREATE or EDIT it without leaving
// the workflow.
//
// It is safe to drop inside a native server-rendered <form>: the committed value
// is a hidden <input name=…> carrying the selected id, so the parent form
// submits exactly as before. The editor opens in a portal (EntityEditorHost) so
// the parent form stays mounted with every unsaved value intact, and a newly
// created record is appended to the LOCAL option cache and auto-selected — no
// router.refresh(), no navigation, no parent reset.
//
// Search mode does REAL hotel-scoped server search (debounced, stale-guarded,
// capped, deduped). A selected id outside the preload is resolved to its real
// record via a typed loader — never shown as a raw UUID. Refresh reloads the
// selected option in place. Prop changes (switching reservations, refreshed
// option lists) sync without clobbering a dirty local selection.
//
// Permission gating uses the same role context + canonical matrix as the rest of
// the app (useCurrentRole → canManage); the server re-checks every mutation.

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useCurrentRole } from "@/components/auth/current-role";
import { useAppLanguage } from "@/components/i18n/language-context";
import { Plus, Pencil, MoreHorizontal, ExternalLink, RefreshCw, Check } from "@/components/ui/icons";
import { EntityEditorHost } from "@/components/reference/entity-editor-host";
import { SimpleDefinitionEditor } from "@/components/reference/simple-definition-editor";
import { loadReferenceOption, searchReferenceEntity } from "@/server/actions/reference-actions";
import { MANAGE_POLICIES, canManage, referenceEntity } from "@/lib/reference-management/entity-registry";
import { referenceStrings, withQuery } from "@/lib/reference-management/i18n";
import {
  createStaleGuard,
  dedupeById,
  filterOptions,
  findOption,
  selectableOptions,
  sortForDisplay,
  upsertOption,
} from "@/lib/reference-management/options";
import type { ReferenceEntityKey, ReferenceOption } from "@/lib/reference-management/types";

const CONTROL =
  "h-10 w-full min-w-0 rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm text-[var(--pms-text)] outline-none focus:border-[var(--pms-accent)]";
const ACTION_BTN =
  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] text-[var(--pms-text-dim)] transition-colors hover:bg-[var(--pms-card)] hover:text-[var(--pms-text)] disabled:cursor-not-allowed disabled:opacity-40";

/** Stable identity for an option list (order-independent id set). */
function optionsKeyOf(options: readonly ReferenceOption[]): string {
  return options
    .map((option) => `${option.id}:${option.active === false ? "0" : "1"}`)
    .sort()
    .join("|");
}

export function ManagedReferenceField({
  name,
  entityKey,
  label,
  options: initialOptions,
  defaultValue = "",
  required = false,
  placeholder,
  referenceOptions,
  onSelectedChange,
}: {
  name: string;
  entityKey: ReferenceEntityKey;
  label: string;
  options: ReferenceOption[];
  defaultValue?: string | null;
  required?: boolean;
  placeholder?: string;
  referenceOptions?: Partial<Record<ReferenceEntityKey, ReferenceOption[]>>;
  onSelectedChange?: (id: string | null, option: ReferenceOption | null) => void;
}) {
  const role = useCurrentRole();
  const language = useAppLanguage();
  const strings = referenceStrings(language);
  const descriptor = referenceEntity(entityKey);

  const [options, setOptions] = useState<ReferenceOption[]>(() => sortForDisplay(initialOptions));
  const [selectedId, setSelectedId] = useState<string>(defaultValue ?? "");
  const [editor, setEditor] = useState<null | { mode: "create" | "edit"; prefill?: Record<string, string> }>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [remote, setRemote] = useState<ReferenceOption[]>([]);
  const [searching, setSearching] = useState(false);
  // #9: a selected id not present in the preload is resolved to its real record.
  const [resolved, setResolved] = useState<ReferenceOption | null>(null);
  const [resolveState, setResolveState] = useState<"idle" | "loading" | "missing">("idle");
  const [refreshing, setRefreshing] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number | null>(null);
  const searchGuard = useRef(createStaleGuard());
  const resolveGuard = useRef(createStaleGuard());
  const lastDefault = useRef<string>(defaultValue ?? "");
  const lastOptionsKey = useRef<string>(optionsKeyOf(initialOptions));
  const localCreatedIds = useRef<Set<string>>(new Set());

  const manage = canManage(MANAGE_POLICIES[entityKey], role);
  const canCreate = descriptor.supportsCreate && manage;
  const canEditEntity = descriptor.supportsEdit && manage;
  const showActions = canCreate || canEditEntity;

  // ── #12 Prop synchronization ───────────────────────────────────────────────
  // A new defaultValue (parent switched to another reservation) resets the bound
  // id; a refreshed option list merges in, PRESERVING options created locally
  // that the server props do not carry yet. Neither clobbers a dirty selection
  // that the user themselves changed (tracked via lastDefault).
  useEffect(() => {
    const next = defaultValue ?? "";
    if (next !== lastDefault.current) {
      lastDefault.current = next;
      setSelectedId(next);
      setResolved(null);
      setResolveState("idle");
    }
  }, [defaultValue]);

  const incomingKey = optionsKeyOf(initialOptions);
  useEffect(() => {
    if (incomingKey === lastOptionsKey.current) return;
    lastOptionsKey.current = incomingKey;
    setOptions((current) => {
      const localOnly = current.filter((option) => localCreatedIds.current.has(option.id) && !findOption(initialOptions, option.id));
      return sortForDisplay(dedupeById([...initialOptions, ...localOnly]));
    });
  }, [incomingKey, initialOptions]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  // Close the overflow menu / search list on outside click.
  useEffect(() => {
    function onDocClick(event: MouseEvent) {
      if (menuOpen && menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
      if (searchOpen && searchRef.current && !searchRef.current.contains(event.target as Node)) setSearchOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen, searchOpen]);

  // ── #9 Resolve a selected id that is not in the option cache ────────────────
  useEffect(() => {
    if (!selectedId || findOption(options, selectedId) || (resolved && resolved.id === selectedId)) return;
    const requestId = resolveGuard.current.next();
    setResolveState("loading");
    void loadReferenceOption(entityKey, selectedId).then((result) => {
      if (!resolveGuard.current.isCurrent(requestId)) return;
      if (result.ok) {
        setResolved(result.option);
        setResolveState("idle");
      } else {
        setResolveState("missing"); // deleted / cross-hotel — id still preserved
      }
    });
  }, [selectedId, options, entityKey, resolved]);

  // ── #8 Debounced hotel-scoped server search (search mode only) ──────────────
  useEffect(() => {
    if (descriptor.listMode !== "search") return;
    const trimmed = query.trim();
    if (!trimmed) {
      setRemote([]);
      setSearching(false);
      return;
    }
    const requestId = searchGuard.current.next();
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchReferenceEntity(entityKey, trimmed, 20).then((result) => {
        if (!searchGuard.current.isCurrent(requestId)) return; // drop stale
        setSearching(false);
        if (result.ok) setRemote(result.options);
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, entityKey, descriptor.listMode]);

  const effectiveOptions = useMemo(() => {
    if (selectedId && !findOption(options, selectedId) && resolved && resolved.id === selectedId) {
      return [...options, resolved];
    }
    return options;
  }, [options, selectedId, resolved]);

  const selectedOption = findOption(effectiveOptions, selectedId);
  const selectedInactive = Boolean(selectedOption && selectedOption.active === false);
  const selectedMissing = Boolean(selectedId) && !selectedOption && resolveState === "missing";
  const selectedLoading = Boolean(selectedId) && !selectedOption && resolveState === "loading";

  function announce(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }

  function selectId(id: string) {
    setSelectedId(id);
    if (id) setResolveState("idle");
    onSelectedChange?.(id || null, findOption(effectiveOptions, id));
  }

  function handleSaved(mode: "create" | "edit", option: ReferenceOption) {
    if (mode === "create") localCreatedIds.current.add(option.id);
    setOptions((current) => sortForDisplay(upsertOption(current, option)));
    setResolved(option);
    setResolveState("idle");
    setSelectedId(option.id);
    onSelectedChange?.(option.id, option);
    setEditor(null);
    setMenuOpen(false);
    announce(mode === "create" ? strings.status.createdSuccessfully : strings.status.updatedSuccessfully);
  }

  async function refreshSelected() {
    if (!selectedId) return;
    setMenuOpen(false);
    setRefreshing(true);
    const result = await loadReferenceOption(entityKey, selectedId);
    setRefreshing(false);
    if (result.ok) {
      setOptions((current) => sortForDisplay(upsertOption(current, result.option)));
      setResolved(result.option);
      setResolveState("idle");
      announce(strings.status.updatedSuccessfully);
    } else {
      setResolveState("missing");
      announce(strings.errors.couldNotRefresh);
    }
  }

  function openCreate(prefillQuery?: string) {
    const prefill: Record<string, string> = {};
    const trimmed = (prefillQuery ?? "").trim();
    if (trimmed && descriptor.fields.some((field) => field.name === "name")) prefill.name = trimmed;
    setEditor({ mode: "create", prefill });
    setSearchOpen(false);
    setMenuOpen(false);
  }

  function openEdit() {
    if (!selectedId) return;
    setEditor({ mode: "edit" });
    setMenuOpen(false);
  }

  // ── Pickers ─────────────────────────────────────────────────────────────────
  const listForNew = useMemo(() => selectableOptions(effectiveOptions, selectedId), [effectiveOptions, selectedId]);

  function optionLabel(option: ReferenceOption): string {
    return option.active === false ? `${option.label} · ${strings.status.inactive}` : option.label;
  }

  const smallPicker = (
    <select
      id={`ref-${name}`}
      value={selectedOption ? selectedId : ""}
      required={required}
      aria-label={label}
      onChange={(event) => selectId(event.target.value)}
      className={cn(CONTROL, "flex-1", (selectedInactive || selectedMissing) && "border-[var(--pms-amber)]")}
    >
      <option value="">{placeholder ?? strings.actions.selectPlaceholder}</option>
      {listForNew.map((option) => (
        <option key={option.id} value={option.id}>
          {optionLabel(option)}
        </option>
      ))}
    </select>
  );

  // Merge remote (fresh) + local matches, dedupe, cap.
  const searchMatches = useMemo(
    () => dedupeById([...remote, ...filterOptions(listForNew, query, 12)]).slice(0, 12),
    [remote, listForNew, query],
  );

  const searchPicker = (
    <div ref={searchRef} className="relative min-w-0 flex-1">
      {selectedOption ? (
        <div
          className={cn(
            "flex h-10 items-center gap-2 rounded-xl border px-3 text-sm",
            selectedInactive ? "border-[var(--pms-amber)]" : "border-[var(--pms-border)] bg-[var(--pms-card2)]",
          )}
        >
          <span className="min-w-0 flex-1 truncate">{optionLabel(selectedOption)}</span>
          <button
            type="button"
            onClick={() => {
              selectId("");
              setQuery("");
              setSearchOpen(true);
            }}
            className="shrink-0 text-xs font-semibold text-[var(--pms-accent)]"
          >
            {strings.actions.change}
          </button>
        </div>
      ) : (
        <input
          role="combobox"
          aria-expanded={searchOpen}
          aria-controls={`ref-listbox-${name}`}
          aria-autocomplete="list"
          aria-label={label}
          value={query}
          placeholder={placeholder ?? strings.actions.search}
          onChange={(event) => {
            setQuery(event.target.value);
            setSearchOpen(true);
            setHighlight(0);
          }}
          onFocus={() => setSearchOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setSearchOpen(true);
              setHighlight((current) =>
                event.key === "ArrowDown"
                  ? Math.min(current + 1, searchMatches.length - 1)
                  : Math.max(current - 1, 0),
              );
            } else if (event.key === "Enter") {
              event.preventDefault(); // never submit the parent form from the picker
              const match = searchMatches[highlight];
              if (match) {
                selectId(match.id);
                setSearchOpen(false);
              }
            } else if (event.key === "Escape") {
              event.stopPropagation();
              setSearchOpen(false);
            }
          }}
          className={cn(CONTROL, selectedMissing && "border-[var(--pms-amber)]")}
        />
      )}
      {searchOpen && !selectedOption ? (
        <div
          id={`ref-listbox-${name}`}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-[var(--pms-border)] bg-[var(--pms-panel)] p-1 shadow-xl"
        >
          {searchMatches.map((option, index) => (
            <button
              key={option.id}
              type="button"
              role="option"
              aria-selected={index === highlight}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setHighlight(index)}
              onClick={() => {
                selectId(option.id);
                setSearchOpen(false);
              }}
              className={cn(
                "block w-full rounded-lg px-3 py-2 text-left text-sm",
                index === highlight ? "bg-[var(--pms-card)]" : "hover:bg-[var(--pms-card)]",
              )}
            >
              <span className="font-medium">{optionLabel(option)}</span>
              {option.subtitle ? (
                <span className="ml-2 text-xs text-[var(--pms-text-dim)]">{option.subtitle}</span>
              ) : null}
            </button>
          ))}
          {searching ? <p className="px-3 py-2 text-xs text-[var(--pms-text-dim)]">{strings.actions.loading}</p> : null}
          {!searching && !searchMatches.length ? (
            <p className="px-3 py-2 text-xs text-[var(--pms-text-dim)]">{strings.actions.noResults}</p>
          ) : null}
          {canCreate ? (
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => openCreate(query)}
              className="block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-[var(--pms-accent)] hover:bg-[var(--pms-card)]"
            >
              {query.trim() ? withQuery(strings.actions.createQuery, query.trim()) : strings.actions.new}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const editDisabledTooltip = !selectedId ? strings.actions.selectRecordFirst : undefined;
  const hasOverflow = Boolean(descriptor.fullCardRoute) || descriptor.supportsDeactivate;

  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-2">
        <label htmlFor={`ref-${name}`} className="block text-sm font-medium text-[var(--pms-text)]">
          {label}
          {required ? <span className="text-[var(--pms-red)]"> *</span> : null}
        </label>
        {selectedInactive ? (
          <span className="rounded bg-[var(--pms-amber-soft)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--pms-amber)]">
            {strings.status.inactive}
          </span>
        ) : null}
      </div>
      {/* Canonical value the parent form submits (preserved even while resolving). */}
      <input type="hidden" name={name} value={selectedId} />
      <div className="flex min-w-0 items-center gap-2">
        {descriptor.listMode === "search" ? searchPicker : smallPicker}
        {showActions ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => openCreate(descriptor.listMode === "search" ? query : "")}
              disabled={!canCreate}
              title={canCreate ? strings.actions.new : strings.actions.noPermission}
              aria-label={`${strings.actions.new}: ${strings.entities[entityKey]}`}
              className={ACTION_BTN}
            >
              <Plus size={16} />
            </button>
            {hasOverflow ? (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((open) => !open)}
                  disabled={!canEditEntity}
                  title={canEditEntity ? strings.actions.more : strings.actions.noPermission}
                  aria-label={strings.actions.more}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  className={ACTION_BTN}
                >
                  <MoreHorizontal size={16} />
                </button>
                {menuOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 z-30 mt-1 w-52 overflow-hidden rounded-xl border border-[var(--pms-border)] bg-[var(--pms-panel)] p-1 shadow-xl"
                  >
                    <MenuItem
                      icon={<Pencil size={15} />}
                      label={strings.actions.edit}
                      disabled={!selectedId}
                      disabledTitle={editDisabledTooltip}
                      onClick={openEdit}
                    />
                    {descriptor.fullCardRoute && selectedId ? (
                      <a
                        role="menuitem"
                        href={descriptor.fullCardRoute(selectedId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-[var(--pms-card)]"
                      >
                        <ExternalLink size={15} />
                        {strings.actions.openFullCard}
                      </a>
                    ) : null}
                    <MenuItem
                      icon={<RefreshCw size={15} />}
                      label={strings.actions.refresh}
                      disabled={!selectedId || refreshing}
                      disabledTitle={editDisabledTooltip}
                      onClick={() => void refreshSelected()}
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                onClick={openEdit}
                disabled={!canEditEntity || !selectedId}
                title={!canEditEntity ? strings.actions.noPermission : editDisabledTooltip ?? strings.actions.edit}
                aria-label={`${strings.actions.edit}: ${strings.entities[entityKey]}`}
                className={ACTION_BTN}
              >
                <Pencil size={16} />
              </button>
            )}
          </div>
        ) : null}
      </div>

      {selectedLoading ? (
        <p className="mt-1 text-xs text-[var(--pms-text-dim)]">{strings.actions.loading}</p>
      ) : null}
      {selectedMissing ? (
        <p className="mt-1 text-xs text-[var(--pms-amber)]">{strings.errors.not_found}</p>
      ) : null}

      {/* Success toast + screen-reader announcement. */}
      <div role="status" aria-live="polite" className="sr-only">
        {toast}
      </div>
      {toast ? (
        <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--pms-green)]">
          <Check size={13} />
          {toast}
        </div>
      ) : null}

      {editor ? (
        <EntityEditorHost
          title={`${editor.mode === "create" ? strings.actions.new : strings.actions.edit} · ${strings.entities[entityKey]}`}
          subtitle={strings.status.parentFormOpen}
          closeLabel={strings.actions.close}
          size={descriptor.editorType}
          onClose={() => setEditor(null)}
        >
          <SimpleDefinitionEditor
            entityKey={entityKey}
            language={language}
            mode={editor.mode}
            recordId={editor.mode === "edit" ? selectedId : undefined}
            prefill={editor.prefill}
            referenceOptions={referenceOptions}
            onSaved={(option) => handleSaved(editor.mode, option)}
            onCancel={() => setEditor(null)}
          />
        </EntityEditorHost>
      ) : null}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  disabled,
  disabledTitle,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  disabledTitle?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      title={disabled ? disabledTitle : undefined}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-[var(--pms-card)] disabled:cursor-not-allowed disabled:opacity-40"
    >
      {icon}
      {label}
    </button>
  );
}
