// Component/DOM harness: jsdom globals (set up FIRST, before react-dom) +
// @testing-library/react for correct React 19 act()/event handling. Components
// under test receive their server access via INJECTED adapters, so nothing here
// touches a real server action.

import "./jsdom-env"; // MUST be first — installs the DOM globals before react-dom
import * as React from "react";

(globalThis as unknown as Record<string, unknown>).React = React; // classic JSX runtime needs global React

import { act, render as rtlRender, fireEvent, type RenderResult } from "@testing-library/react";

export type { RenderResult };

export function render(element: React.ReactElement): RenderResult {
  return rtlRender(element);
}

/** Flush timers (debounce) + microtasks inside act. */
export async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

export function typeInto(input: HTMLElement, value: string): void {
  fireEvent.change(input, { target: { value } });
}

export function click(node: Element): void {
  fireEvent.click(node);
}

export function byTestId(root: ParentNode, id: string): HTMLElement | null {
  return root.querySelector(`[data-testid="${id}"]`);
}
export function allByTestId(root: ParentNode, id: string): HTMLElement[] {
  return Array.from(root.querySelectorAll(`[data-testid="${id}"]`));
}
export function text(root: ParentNode): string {
  return (root as HTMLElement).textContent ?? "";
}
