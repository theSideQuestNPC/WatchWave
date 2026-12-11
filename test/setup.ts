import { Window } from "happy-dom";

const window = new Window();

Object.assign(globalThis, {
  window,
  document: window.document,
  Event: window.Event,
  CustomEvent: window.CustomEvent,
  localStorage: window.localStorage,
  sessionStorage: window.sessionStorage,
  MouseEvent: window.MouseEvent,
  MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle.bind(window),
  Node: window.Node,
  HTMLElement: window.HTMLElement,
  navigator: window.navigator,
});
