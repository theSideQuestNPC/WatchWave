import { Window } from "happy-dom";

const window = new Window();

Object.assign(globalThis, {
  window,
  document: window.document,
  Event: window.Event,
  MouseEvent: window.MouseEvent,
  MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle.bind(window),
  Node: window.Node,
  HTMLElement: window.HTMLElement,
  navigator: window.navigator,
});
