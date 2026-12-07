// Minimal CDP driver: evaluates an expression in the first page target.
// Usage: node cdp-eval.mjs "<expression>"
const list = await (await fetch("http://localhost:9223/json/list")).json();
const page = list.find((t) => t.type === "page");
if (!page) { console.error("no page target"); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
const expr = process.argv[2] || "document.title";
const id = 1;
ws.onopen = () => {
  ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, awaitPromise: true, returnByValue: true } }));
};
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id === id) {
    console.log(JSON.stringify(msg.result?.result?.value ?? msg.result, null, 2));
    ws.close();
    process.exit(0);
  }
};
setTimeout(() => { console.error("timeout"); process.exit(1); }, 15000);
