// Drag test v2: attach to page target, dispatch mouse drag on navbar,
// then ask the page itself whether the window moved is impossible — so we
// instead verify via Browser domain window bounds.
const version = await (await fetch("http://localhost:9223/json/version")).json();
const list = await (await fetch("http://localhost:9223/json/list")).json();
const page = list.find((t) => t.type === "page");

function connect(url) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    const handlers = new Map();
    let seq = 0;
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && handlers.has(m.id)) { handlers.get(m.id)(m); handlers.delete(m.id); }
    };
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((res) => {
        const id = ++seq;
        handlers.set(id, res);
        ws.send(JSON.stringify({ id, method, params }));
      }),
      close: () => ws.close(),
    });
  });
}

const browser = await connect(version.webSocketDebuggerUrl);
const pg = await connect(page.webSocketDebuggerUrl);

const winRes = await browser.send("Browser.getWindowForTarget", { targetId: page.id });
console.log("getWindowForTarget:", JSON.stringify(winRes.result ?? winRes.error));
const windowId = winRes.result?.windowId;
if (!windowId) process.exit(1);

const bounds = async () => (await browser.send("Browser.getWindowBounds", { windowId })).result.bounds;
const before = await bounds();

// Which element is at navbar empty area?
const probe = await pg.send("Runtime.evaluate", { expression: `(()=>{const el=document.elementFromPoint(600,70);return el?el.tagName+'|'+String(el.className).slice(0,50):'none'})()`, returnByValue: true });
console.log("at(600,70):", JSON.stringify(probe.result?.result?.value));

const x = 600, y = 70, dx = 150, dy = 80;
await pg.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
for (let i = 1; i <= 12; i++) {
  await pg.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + (dx * i) / 12, y: y + (dy * i) / 12, button: "left" });
  await new Promise((r) => setTimeout(r, 25));
}
await pg.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + dx, y: y + dy, button: "left", clickCount: 1 });
await new Promise((r) => setTimeout(r, 600));
const after = await bounds();
console.log("before:", JSON.stringify(before), "\nafter :", JSON.stringify(after));
console.log(before.left !== after.left || before.top !== after.top ? "DRAG WORKS" : "DRAG FAILED");
process.exit(0);
