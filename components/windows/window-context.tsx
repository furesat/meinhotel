"use client";

import { createContext, useContext, useMemo, useReducer, type ReactNode } from "react";
import {
  initialWindowManagerState,
  windowReducer,
  type ManagedWindow,
  type OpenWindowInput,
} from "@/lib/windows/manager";

type WindowContextValue = {
  windows: ManagedWindow[];
  openWindow: (input: OpenWindowInput) => void;
  closeWindow: (id: string) => void;
  focusWindow: (id: string) => void;
  minimizeWindow: (id: string) => void;
  toggleMaximize: (id: string) => void;
  restoreWindow: (id: string) => void;
  moveWindow: (id: string, x: number, y: number) => void;
  closeAll: () => void;
};

const WindowContext = createContext<WindowContextValue | null>(null);

export function WindowProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(windowReducer, initialWindowManagerState);

  const value = useMemo<WindowContextValue>(
    () => ({
      windows: state.windows,
      openWindow: (input) => dispatch({ kind: "open", window: input }),
      closeWindow: (id) => dispatch({ kind: "close", id }),
      focusWindow: (id) => dispatch({ kind: "focus", id }),
      minimizeWindow: (id) => dispatch({ kind: "minimize", id }),
      toggleMaximize: (id) => dispatch({ kind: "toggleMaximize", id }),
      restoreWindow: (id) => dispatch({ kind: "restore", id }),
      moveWindow: (id, x, y) => dispatch({ kind: "move", id, x, y }),
      closeAll: () => dispatch({ kind: "closeAll" }),
    }),
    [state.windows],
  );

  return <WindowContext.Provider value={value}>{children}</WindowContext.Provider>;
}

export function useWindows(): WindowContextValue {
  const ctx = useContext(WindowContext);
  if (!ctx) throw new Error("useWindows must be used within a WindowProvider");
  return ctx;
}
