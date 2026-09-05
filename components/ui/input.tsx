"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { formatCentsForMoneyInput, parseMoneyDisplayToCents } from "@/lib/money/display";

export function Input({
  className,
  type = "text",
  name,
  defaultValue,
  value,
  onChange,
  onBlur,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  const isMoneyCentsField =
    typeof name === "string" &&
    name.endsWith("_cents") &&
    type !== "hidden" &&
    value === undefined;

  const [moneyDisplay, setMoneyDisplay] = React.useState(() =>
    isMoneyCentsField && defaultValue !== undefined && defaultValue !== ""
      ? formatCentsForMoneyInput(defaultValue)
      : "",
  );

  React.useEffect(() => {
    if (!isMoneyCentsField) return;
    setMoneyDisplay(
      defaultValue !== undefined && defaultValue !== ""
        ? formatCentsForMoneyInput(defaultValue)
        : "",
    );
  }, [defaultValue, isMoneyCentsField]);

  const baseClass = cn(
    "flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground focus:border-slate-400 focus:ring-4 focus:ring-slate-200 disabled:cursor-not-allowed disabled:opacity-50",
    className,
  );

  if (!isMoneyCentsField) {
    return (
      <input
        type={type}
        name={name}
        defaultValue={defaultValue}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        className={baseClass}
        {...props}
      />
    );
  }

  const cents = parseMoneyDisplayToCents(moneyDisplay);

  return (
    <>
      <input type="hidden" name={name} value={cents ?? ""} />
      <input
        {...props}
        type="text"
        name={`${name}__display`}
        inputMode="decimal"
        autoComplete={props.autoComplete ?? "off"}
        value={moneyDisplay}
        onChange={(event) => {
          setMoneyDisplay(event.target.value);
          onChange?.(event);
        }}
        onBlur={(event) => {
          const parsed = parseMoneyDisplayToCents(event.target.value);
          if (parsed !== undefined) setMoneyDisplay(formatCentsForMoneyInput(parsed));
          onBlur?.(event);
        }}
        className={cn(baseClass, "tabular-nums")}
      />
    </>
  );
}
