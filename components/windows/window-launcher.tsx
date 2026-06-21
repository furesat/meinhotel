"use client";

import { useRef } from "react";
import { Square } from "@/components/ui/icons";
import type { AppLanguage } from "@/lib/i18n";
import { getWindowStrings } from "@/lib/windows/i18n";
import { useWindows } from "@/components/windows/window-context";

/** Header entry point that opens managed windows (demonstrates the manager). */
export function WindowLauncher({ language }: { language: AppLanguage }) {
  const { openWindow } = useWindows();
  const s = getWindowStrings(language);
  const counter = useRef(0);

  return (
    <button
      type="button"
      onClick={() => {
        counter.current += 1;
        openWindow({
          id: `workspace-${counter.current}`,
          type: "info",
          title: `${s.demoTitle} ${counter.current}`,
          props: { body: s.demoBody },
        });
      }}
      aria-label={s.newWindow}
      title={s.newWindow}
      className="hidden items-center gap-2 rounded-lg border px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted sm:flex"
    >
      <Square className="h-4 w-4" aria-hidden="true" />
      {s.windows}
    </button>
  );
}
