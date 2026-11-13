const c = require("child_process");
const fs = require("fs");
const path = require("path");
const logPath = path.join(
  "C:\\Users\\Robson\\Downloads\\Popcorn Flix Hub (10)\\.freebuff",
  "preview-2a0195ad-f6b7-4185-83a0-03e8d40431bc.log",
);
const errPath = logPath + ".err";
const logFd = fs.openSync(logPath, "w");
const errFd = fs.openSync(errPath, "w");
const p = c.spawn("node", ["node_modules/vite/bin/vite.js"], {
  detached: true,
  stdio: ["ignore", logFd, errFd],
  cwd: "C:\\Users\\Robson\\Downloads\\Popcorn Flix Hub (10)",
});
console.log("PID:" + p.pid);
p.unref();
fs.closeSync(logFd);
fs.closeSync(errFd);
