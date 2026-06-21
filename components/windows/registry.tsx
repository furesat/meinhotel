"use client";

import type { ComponentType } from "react";

export type WindowComponentProps = { id: string; props?: Record<string, unknown> };

/** Simple content window — renders a title/body passed via props. */
function InfoWindow({ props }: WindowComponentProps) {
  const body = typeof props?.body === "string" ? props.body : "";
  return (
    <div className="space-y-3 text-sm text-muted-foreground">
      <p>{body}</p>
    </div>
  );
}

// Window type → content component. New detail screens register here so they can
// be opened as windows (single source for window content resolution).
export const WINDOW_REGISTRY: Record<string, ComponentType<WindowComponentProps>> = {
  info: InfoWindow,
};

export function resolveWindowComponent(type: string): ComponentType<WindowComponentProps> {
  return WINDOW_REGISTRY[type] ?? InfoWindow;
}
