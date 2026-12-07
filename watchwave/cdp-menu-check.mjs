// Hover the profile menu, move into it, report whether it stays open.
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
const evalJs = async (expr) =>
  (await send("Runtime.evaluate", { expression: expr, returnByValue: true })).result?.value;
const move = async (x, y) => {
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await new Promise((r) => setTimeout(r, 100));
};
await new Promise((r) => (ws.onopen = r));

const info = await evalJs(`(()=>{const b=document.querySelector('button[aria-label="Profile menu"]'); if(!b) return null; const r=b.getBoundingClientRect(); const m=b.closest('div.relative')?.querySelector('[role=menu]'); const mr=m?m.getBoundingClientRect():null; const items=m?[...m.querySelectorAll('a,button')].map(e=>{const ir=e.getBoundingClientRect();return {x:Math.round(ir.x+ir.width/2),y:Math.round(ir.y+ir.height/2),t:e.textContent.trim().slice(0,20)}}):[]; return {bx:Math.round(r.x+r.width/2),by:Math.round(r.y+r.height/2),mx:mr?Math.round(mr.x+mr.width/2):0,my:mr?Math.round(mr.y+60):0,items:items.slice(0,4)}})()`);
if (!info) { console.log("NO PROFILE BUTTON on", await evalJs("location.pathname")); process.exit(0); }
console.log("page:", await evalJs("location.pathname"), JSON.stringify(info));

await move(info.bx, info.by);
await new Promise((r) => setTimeout(r, 350));
const s1 = await evalJs(`document.querySelector('button[aria-label="Profile menu"]')?.getAttribute('aria-expanded')`);
console.log("after hover btn:", s1);
if (s1 !== "true") { console.log("DID NOT OPEN"); process.exit(0); }
await move(info.mx, info.my);
await new Promise((r) => setTimeout(r, 300));
const s2 = await evalJs(`document.querySelector('button[aria-label="Profile menu"]')?.getAttribute('aria-expanded')`);
console.log("after move into menu:", s2);
if (info.items[1]) {
  await move(info.items[1].x, info.items[1].y);
  await new Promise((r) => setTimeout(r, 300));
  const s3 = await evalJs(`document.querySelector('button[aria-label="Profile menu"]')?.getAttribute('aria-expanded')`);
  console.log("on item '" + info.items[1].t + "':", s3);
}
ws.close();
process.exit(0);
