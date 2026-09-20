// jsdom globals — MUST be imported before react-dom/@testing-library so React's
// event system binds to this document. (ES import evaluation is depth-first in
// source order, so a bare `import "./jsdom-env"` placed first runs this file's
// top-level setup before the react-dom import is evaluated.)

import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
const g = globalThis as unknown as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLInputElement = dom.window.HTMLInputElement;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
// Use jsdom's FormData so `new FormData(formEl)` accepts a jsdom form element
// (Node's global undici FormData rejects elements from the jsdom realm).
g.FormData = dom.window.FormData;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
// next/link's client bundle reaches for `self`, which every browser defines and
// Node does not — without it the component throws before it renders.
g.self = dom.window;
g.location = dom.window.location;
g.history = dom.window.history;
// Components that react to scrolling or reduced motion: jsdom ships neither, so
// provide the smallest honest stand-ins (nothing matches, nothing is observed).
g.matchMedia =
  dom.window.matchMedia ??
  ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  }));
if (!("IntersectionObserver" in dom.window)) {
  g.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  };
}
g.IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });

export const jsdomWindow = dom.window;
