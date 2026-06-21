// Pure window-stack model for the desktop window manager. Kept framework-free
// so the open/focus/minimize/maximize/move logic is unit tested without React.

export type WindowState = "normal" | "minimized" | "maximized";

export type ManagedWindow = {
  id: string;
  type: string; // key into the window registry
  title: string;
  props?: Record<string, unknown>;
  state: WindowState;
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
};

export type WindowManagerState = {
  windows: ManagedWindow[];
  nextZ: number;
  cascade: number;
};

export type OpenWindowInput = {
  id: string;
  type: string;
  title: string;
  props?: Record<string, unknown>;
  width?: number;
  height?: number;
};

export type WindowAction =
  | { kind: "open"; window: OpenWindowInput }
  | { kind: "close"; id: string }
  | { kind: "focus"; id: string }
  | { kind: "minimize"; id: string }
  | { kind: "toggleMaximize"; id: string }
  | { kind: "restore"; id: string }
  | { kind: "move"; id: string; x: number; y: number }
  | { kind: "closeAll" };

export const DEFAULT_WINDOW_WIDTH = 760;
export const DEFAULT_WINDOW_HEIGHT = 540;
const CASCADE_STEP = 28;
const CASCADE_WRAP = 6;

export const initialWindowManagerState: WindowManagerState = { windows: [], nextZ: 1, cascade: 0 };

function focusWindow(state: WindowManagerState, id: string): WindowManagerState {
  const target = state.windows.find((w) => w.id === id);
  if (!target) return state;
  const z = state.nextZ;
  return {
    ...state,
    nextZ: z + 1,
    windows: state.windows.map((w) =>
      w.id === id ? { ...w, z, state: w.state === "minimized" ? "normal" : w.state } : w,
    ),
  };
}

export function windowReducer(state: WindowManagerState, action: WindowAction): WindowManagerState {
  switch (action.kind) {
    case "open": {
      // Re-opening an existing window focuses it instead of duplicating.
      if (state.windows.some((w) => w.id === action.window.id)) {
        return focusWindow(state, action.window.id);
      }
      const offset = (state.cascade % CASCADE_WRAP) * CASCADE_STEP;
      const z = state.nextZ;
      const win: ManagedWindow = {
        id: action.window.id,
        type: action.window.type,
        title: action.window.title,
        props: action.window.props,
        state: "normal",
        x: 80 + offset,
        y: 64 + offset,
        width: action.window.width ?? DEFAULT_WINDOW_WIDTH,
        height: action.window.height ?? DEFAULT_WINDOW_HEIGHT,
        z,
      };
      return { windows: [...state.windows, win], nextZ: z + 1, cascade: state.cascade + 1 };
    }
    case "close":
      return { ...state, windows: state.windows.filter((w) => w.id !== action.id) };
    case "closeAll":
      return { ...state, windows: [] };
    case "focus":
      return focusWindow(state, action.id);
    case "minimize":
      return { ...state, windows: state.windows.map((w) => (w.id === action.id ? { ...w, state: "minimized" } : w)) };
    case "restore":
      return focusWindow({ ...state, windows: state.windows.map((w) => (w.id === action.id ? { ...w, state: "normal" } : w)) }, action.id);
    case "toggleMaximize":
      return {
        ...state,
        windows: state.windows.map((w) =>
          w.id === action.id ? { ...w, state: w.state === "maximized" ? "normal" : "maximized" } : w,
        ),
      };
    case "move":
      return {
        ...state,
        windows: state.windows.map((w) =>
          w.id === action.id && w.state === "normal" ? { ...w, x: action.x, y: action.y } : w,
        ),
      };
    default:
      return state;
  }
}

/** The window that should be visually on top (highest z, not minimized). */
export function topWindow(state: WindowManagerState): ManagedWindow | null {
  const visible = state.windows.filter((w) => w.state !== "minimized");
  if (visible.length === 0) return null;
  return visible.reduce((a, b) => (b.z > a.z ? b : a));
}
