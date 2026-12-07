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
const move = async (x, y, steps = 3) => {
  for (let i = 1; i <= steps; i++) {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x, y });
    await new Promise((r) => setTimeout(r, 60));
  }
};
const state = `(()=>{const b=document.querySelector('button[aria-label="Profile menu"]'); const m=document.querySelector('header.wwave-header [role=menu]'); const r=b?b.getBoundingClientRect():null; return {expanded:b?b.getAttribute('aria-expanded'):null, opacity:m?getComputedStyle(m).opacity:null, btn:r?{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null}})()`;

await new Promise((r) => (ws.onopen = r));
console.log("t0:", await evalJs(state));
// Approach from below like a real user
await move(1463, 300, 4);
await move(1463, 140, 4);
await move(1463, 74, 4);
await new Promise((r) => setTimeout(r, 400));
console.log("hovered btn:", await evalJs(state));
// Now move DOWN into the menu slowly
await move(1430, 100, 2);
await move(1400, 130, 2);
await move(1380, 200, 2);
await new Promise((r) => setTimeout(r, 300));
console.log("in menu:", await evalJs(state));
// Move onto a menu item
const item = await evalJs(`(()=>{const it=document.querySelector('header.wwave-header [role=menu] a, header.wwave-header [role=menu] button'); if(!it)return null; const r=it.getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),text:it.textContent.trim().slice(0,30)}})()`);
console.log("first item:", item);
if (item) {
  await move(item.x, item.y, 3);
  await new Promise((r) => setTimeout(r, 300));
  console.log("on item:", await evalJs(state));
  // Try clicking it
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: item.x, y: item.y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: item.x, y: item.y, button: "left", clickCount: 1 });
  await new Promise((r) => setTimeout(r, 600));
  console.log("after click url:", await evalJs("location.pathname"));
}
ws.close();
process.exit(0);
