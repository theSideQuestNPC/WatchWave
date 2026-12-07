// Evaluate in a specific target (page or iframe) by URL substring.
const urlMatch = process.argv[2] || "";
const expr = process.argv[3] || "document.title";
const list = await (await fetch("http://localhost:9223/json/list")).json();
const target = list.find((t) => t.url.includes(urlMatch)) || list.find((t) => t.type === "page");
if (!target) { console.error("no target"); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
const id = 1;
ws.onopen = () => {
  ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, awaitPromise: true, returnByValue: true } }));
};
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id === id) {
    console.log(JSON.stringify(msg.result?.result?.value ?? msg.result, null, 2)?.slice(0, 3000));
    ws.close();
    process.exit(0);
  }
};
setTimeout(() => { console.error("timeout"); process.exit(1); }, 15000);
