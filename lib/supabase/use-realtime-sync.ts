"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type RealtimeSyncOptions = {
  /** Hotel scope — only changes for this hotel trigger a re-sync. */
  hotelId: string;
  /** Postgres tables to watch for INSERT/UPDATE/DELETE. */
  tables: string[];
  /**
   * Coalesce a burst of change events into a single router.refresh() call.
   * With many concurrent users this prevents a refresh storm. Default 400ms.
   */
  debounceMs?: number;
  /** Disable the subscription (e.g. while offline). */
  enabled?: boolean;
  /** Optional callback fired (debounced) whenever a relevant change lands. */
  onChange?: () => void;
};

/**
 * Keep a server-rendered screen in sync across many concurrent clients.
 *
 * Each screen fetches its data on the server and receives it as props. When any
 * user mutates the database, every other connected client receives a Supabase
 * realtime event and calls router.refresh(), which re-runs the server component
 * and streams fresh props down — no manual reload, no websocket payload parsing,
 * and the server stays the single source of truth.
 *
 * Realtime respects RLS, so a client only ever wakes up for rows it may read.
 */
export function useRealtimeSync({
  hotelId,
  tables,
  debounceMs = 400,
  enabled = true,
  onChange,
}: RealtimeSyncOptions) {
  const router = useRouter();
  // Hold latest callbacks in refs so the effect doesn't resubscribe on every
  // render (which would tear down and rebuild the websocket channel).
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const tablesKey = tables.join(",");

  useEffect(() => {
    if (!enabled || !hotelId || tables.length === 0) return;

    const supabase = createClient();
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        if (disposed) return;
        router.refresh();
        onChangeRef.current?.();
      }, debounceMs);
    };

    const channel = supabase.channel(`pms-sync:${hotelId}:${tablesKey}`);
    for (const table of tables) {
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter: `hotel_id=eq.${hotelId}`,
        },
        scheduleRefresh,
      );
    }
    channel.subscribe();

    return () => {
      disposed = true;
      if (refreshTimer) clearTimeout(refreshTimer);
      supabase.removeChannel(channel);
    };
  }, [hotelId, tablesKey, debounceMs, enabled, router, tables]);
}
