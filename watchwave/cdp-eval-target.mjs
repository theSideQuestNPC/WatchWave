// Evaluate an expression in a CDP target chosen by URL substring.
// Usage: node cdp-eval-target.mjs "<url-substring>" "<expression>"
const [match, exprArg] = process.argv.slice(2);
const expr = exprArg || "document.title";
const list = await (await fetch("http://localhost:9223/json/list")).json();
const target = list.find((t) => t.url.includes(match)) ?? list.find((t) => t.type === "page");
if (!target) { console.error("no target"); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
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
