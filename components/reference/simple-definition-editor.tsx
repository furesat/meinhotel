"use client";

// The reusable contextual editor for a single master entity. It renders the
// entity-specific fields declared in the registry (never a generic JSON blob),
// prefills from the freshest record on edit, and drives create/update through
// the SAME structured server actions the Settings forms use — one validation
// and mutation path per entity.
//
// It lives inside EntityEditorHost's portal (outside the parent form's DOM), so
// its own <form> submit and Enter key can never post the parent reservation
// form. On success it returns a ReferenceOption to the field via onSaved; it
// never closes on validation failure and never clears entered values.

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  createReferenceEntity,
  getReferenceEntity,
  updateReferenceEntity,
  type ReferenceValues,
} from "@/server/actions/reference-actions";
import { referenceEntity } from "@/lib/reference-management/entity-registry";
import { referenceStrings, type ReferenceStrings } from "@/lib/reference-management/i18n";
import type {
  EditorFieldDescriptor,
  ReferenceEntityKey,
  ReferenceMutationResult,
  ReferenceOption,
} from "@/lib/reference-management/types";
import type { AppLanguage } from "@/lib/i18n";

const FIELD =
  "h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm text-[var(--pms-text)] outline-none focus:border-[var(--pms-accent)]";

type ChoiceStringKey = keyof ReferenceStrings["choices"];
type FieldStringKey = keyof ReferenceStrings["fields"];

function initialValueFor(field: EditorFieldDescriptor): string | boolean {
  if (field.type === "checkbox") return field.defaultValue === true;
  return typeof field.defaultValue === "string" ? field.defaultValue : "";
}

export function SimpleDefinitionEditor({
  entityKey,
  language,
  mode,
  recordId,
  prefill,
  referenceOptions = {},
  onSaved,
  onCancel,
}: {
  entityKey: ReferenceEntityKey;
  language: AppLanguage;
  mode: "create" | "edit";
  recordId?: string;
  /** Safe context prefill for create (e.g. a query string typed in the picker). */
  prefill?: Partial<Record<string, string>>;
  /** Option lists for `reference` fields (e.g. segment_group choices). */
  referenceOptions?: Partial<Record<ReferenceEntityKey, ReferenceOption[]>>;
  onSaved: (option: ReferenceOption) => void;
  onCancel: () => void;
}) {
  const strings = referenceStrings(language);
  const descriptor = referenceEntity(entityKey);
  const fields = descriptor.fields;

  const [values, setValues] = useState<Record<string, string | boolean>>(() => {
    const initial: Record<string, string | boolean> = {};
    for (const field of fields) initial[field.name] = initialValueFor(field);
    if (prefill) for (const [key, value] of Object.entries(prefill)) if (value != null) initial[key] = value;
    return initial;
  });
  const [loading, setLoading] = useState(mode === "edit");
  const [pending, setPending] = useState(false);
  const [errorCode, setErrorCode] = useState<keyof ReferenceStrings["errors"] | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const flightRef = useRef(false);

  // Edit prefill: load the freshest record so a stale option label never drives
  // the form. On not_found / cross_hotel the editor shows a safe conflict.
  useEffect(() => {
    if (mode !== "edit" || !recordId) return;
    let alive = true;
    setLoading(true);
    void getReferenceEntity(entityKey, recordId).then((result) => {
      if (!alive) return;
      setLoading(false);
      if (result.ok) {
        setValues((current) => {
          const next = { ...current };
          for (const field of fields) {
            const value = result.values[field.name];
            if (value === undefined) continue;
            next[field.name] = field.type === "checkbox" ? value === true : value == null ? "" : String(value);
          }
          return next;
        });
      } else {
        setErrorCode(result.code === "permission" ? "permission" : result.code);
      }
    });
    return () => {
      alive = false;
    };
  }, [entityKey, recordId, mode, fields]);

  function setValue(name: string, value: string | boolean) {
    setValues((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => {
      if (!(name in current)) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  async function submit() {
    if (flightRef.current) return; // single-flight: no duplicate rows on double click
    flightRef.current = true;
    setPending(true);
    setErrorCode(null);
    setFieldErrors({});
    try {
      const payload: ReferenceValues = {};
      for (const field of fields) payload[field.name] = values[field.name];
      const result: ReferenceMutationResult =
        mode === "create"
          ? await createReferenceEntity(entityKey, payload)
          : await updateReferenceEntity(entityKey, recordId ?? "", payload);
      if (result.ok) {
        onSaved(result.option);
        return;
      }
      setErrorCode(result.code === "conflict" ? "duplicate" : (result.code as keyof ReferenceStrings["errors"]));
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
    } catch {
      setErrorCode("network");
    } finally {
      flightRef.current = false;
      setPending(false);
    }
  }

  const title = mode === "create" ? strings.actions.new : strings.actions.edit;

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        // This <form> is portalled outside the parent form: submitting here only
        // ever runs OUR handler. preventDefault keeps it that way.
        event.preventDefault();
        event.stopPropagation();
        void submit();
      }}
    >
      <p className="sr-only">{`${title}: ${strings.entities[entityKey]}`}</p>
      {loading ? (
        <p className="py-6 text-center text-sm text-[var(--pms-text-dim)]">{strings.actions.loading}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((field) => (
            <Field
              key={field.name}
              field={field}
              value={values[field.name]}
              onChange={(value) => setValue(field.name, value)}
              strings={strings}
              error={fieldErrors[field.name]}
              referenceOptions={field.referenceKey ? referenceOptions[field.referenceKey] ?? [] : []}
              disabled={pending}
            />
          ))}
        </div>
      )}
      {errorCode ? (
        <p
          role="alert"
          className="rounded-xl border border-[var(--pms-red)] bg-[var(--pms-red-soft)] px-3 py-2 text-xs text-[var(--pms-red)]"
        >
          {strings.errors[errorCode]}
        </p>
      ) : null}
      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="rounded-xl border border-[var(--pms-border)] px-4 py-2 text-sm font-semibold text-[var(--pms-text-dim)] hover:bg-[var(--pms-card)] disabled:opacity-50"
        >
          {strings.actions.cancel}
        </button>
        <button
          type="submit"
          disabled={pending || loading}
          className="rounded-xl bg-[var(--pms-accent-fill)] px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {pending ? strings.actions.saving : strings.actions.save}
        </button>
      </div>
    </form>
  );
}

function Field({
  field,
  value,
  onChange,
  strings,
  error,
  referenceOptions,
  disabled,
}: {
  field: EditorFieldDescriptor;
  value: string | boolean;
  onChange: (value: string | boolean) => void;
  strings: ReferenceStrings;
  error?: string;
  referenceOptions: ReferenceOption[];
  disabled: boolean;
}) {
  const label = strings.fields[field.labelKey as FieldStringKey] ?? field.labelKey;
  const id = `ref-field-${field.name}`;

  if (field.type === "checkbox") {
    return (
      <label className={cn("flex items-center gap-2 text-sm", field.wide && "sm:col-span-2")} htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
          disabled={disabled}
          className="h-4 w-4 rounded border-[var(--pms-border)]"
        />
        <span className="font-medium">{label}</span>
      </label>
    );
  }

  const control = (() => {
    if (field.type === "select") {
      return (
        <select
          id={id}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          className={FIELD}
        >
          {field.choices?.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {strings.choices[choice.labelKey as ChoiceStringKey] ?? choice.labelKey}
            </option>
          ))}
        </select>
      );
    }
    if (field.type === "reference") {
      return (
        <select
          id={id}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          className={FIELD}
        >
          <option value="">{strings.actions.selectPlaceholder}</option>
          {referenceOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      );
    }
    if (field.type === "textarea") {
      return (
        <textarea
          id={id}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          placeholder={field.placeholder}
          className={cn(FIELD, "h-20 py-2")}
        />
      );
    }
    const inputMode = field.type === "number" || field.type === "money" || field.type === "percent" ? "decimal" : undefined;
    return (
      <input
        id={id}
        type={field.type === "number" || field.type === "money" || field.type === "percent" ? "number" : "text"}
        inputMode={inputMode}
        value={String(value)}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        placeholder={field.placeholder}
        className={FIELD}
      />
    );
  })();

  return (
    <div className={cn(field.wide && "sm:col-span-2", field.type === "textarea" && "sm:col-span-2")}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--pms-text-dim)]">
        {label}
        {field.required ? <span className="text-[var(--pms-red)]"> *</span> : null}
      </label>
      {control}
      {error ? <p className="mt-1 text-xs text-[var(--pms-red)]">{error}</p> : null}
    </div>
  );
}
