// Capture console errors + exceptions from ALL execution contexts (incl. preload isolated world).
const list = await (await fetch("http://localhost:9223/json/list")).json();
const page = list.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const send = (method, params = {}) => ws.send(JSON.stringify({ id: ++id, method, params }));
ws.onopen = () => {
  send("Runtime.enable");
  send("Log.enable");
};
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method === "Runtime.exceptionThrown") {
    const d = m.params.exceptionDetails;
    console.log("EXCEPTION:", d.text, "|", d.exception?.description?.slice(0, 500), "| ctx:", m.params.executionContextId ?? d.executionContextId);
  }
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) {
    console.log("CONSOLE", m.params.type, ":", m.params.args.map(a => a.value ?? a.description ?? "").join(" ").slice(0, 400));
  }
  if (m.method === "Log.entryAdded" && ["error", "warning"].includes(m.params.entry.level)) {
    console.log("LOG", m.params.entry.level, ":", m.params.entry.text.slice(0, 400), m.params.entry.url ?? "");
  }
};
setTimeout(() => process.exit(0), 12000);
