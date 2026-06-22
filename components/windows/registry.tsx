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

/** Embeds an app route inside a window via an iframe so any existing screen
 *  (reservation, folio, housekeeping, POS …) can float as a movable window and
 *  be opened from anywhere. The embedded page hides its own chrome (see
 *  AppShell's iframe detection), so only the screen content shows. */
function RouteWindow({ props }: WindowComponentProps) {
  const url = typeof props?.url === "string" ? props.url : "";
  if (!url) return <p className="text-sm text-muted-foreground">No URL.</p>;
  return (
    <iframe
      src={url}
      title={url}
      className="-m-4 h-[calc(100%+2rem)] w-[calc(100%+2rem)] border-0 bg-white"
    />
  );
}

// Window type → content component. New detail screens register here so they can
// be opened as windows (single source for window content resolution).
export const WINDOW_REGISTRY: Record<string, ComponentType<WindowComponentProps>> = {
  info: InfoWindow,
  route: RouteWindow,
};

export function resolveWindowComponent(type: string): ComponentType<WindowComponentProps> {
  return WINDOW_REGISTRY[type] ?? InfoWindow;
}
