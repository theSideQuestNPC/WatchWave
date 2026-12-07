const list = await (await fetch("http://localhost:9223/json/list")).json();
const page = list.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let mid = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = ++mid;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
  }
};
await new Promise((r) => (ws.onopen = r));
const shot = await send("Page.captureScreenshot", { format: "png" });
const fs = await import("fs");
fs.writeFileSync(process.argv[2] || "shot.png", Buffer.from(shot.data, "base64"));
console.log("saved", process.argv[2] || "shot.png");
ws.close();
process.exit(0);
