/*
 * Generates the app icons from one SVG source – no dependencies, no design tool.
 *   node tools/icons.js     writes icons/*.png, icons/icon.svg and docs/banner.png
 * Uses the same headless browser as tools/shots.js to rasterise.
 */
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const OUT = path.join(__dirname, "..", "icons");
const BLUE = "#121019";

/** The mark: five rounded bars in the course colours, stepping down on a dark ground. */
const BARS = ["#ff2d6f", "#00b368", "#00a9c7", "#ffc400", "#3b5bff"];
const svg = (bleed) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${bleed ? 0 : 112}" fill="${BLUE}"/>
  ${BARS.map((c, i) => `<rect x="${98 + i * 66}" y="${118 + i * 22}" width="52" height="${276 - i * 20}" rx="26" fill="${c}"/>`).join("")}
</svg>`;

const SIZES = [
  { name: "icon-192.png", size: 192, bleed: false },
  { name: "icon-512.png", size: 512, bleed: false },
  { name: "icon-maskable-512.png", size: 512, bleed: true },
  { name: "apple-touch-icon.png", size: 180, bleed: true },
  { name: "favicon-32.png", size: 32, bleed: false },
];

const CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  let id = 0;
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", () => reject(new Error("WebSocket failed")));
  });
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
  });
  return {
    ready,
    send: (method, params) => new Promise((res, rej) => { const n = ++id; pending.set(n, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id: n, method, params: params || {} })); }),
    close: () => ws.close(),
  };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "icon.svg"), svg(false));

  const browser = CANDIDATES.find((p) => fs.existsSync(p));
  if (!browser) throw new Error("לא נמצא דפדפן. להגדיר CHROME_PATH.");
  const port = 9334;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "icons-"));
  const proc = spawn(browser, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });

  let target;
  for (let i = 0; i < 40 && !target; i++) {
    await wait(250);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch {}
  }
  if (!target) { proc.kill(); throw new Error("הדפדפן לא עלה"); }

  const cdp = connect(target.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send("Page.enable");

  for (const s of SIZES) {
    const html = `<!DOCTYPE html><meta charset="utf-8">
      <link href="https://fonts.googleapis.com/css2?family=Rubik:wght@700&display=swap" rel="stylesheet">
      <style>html,body{margin:0;background:${s.bleed ? BLUE : "transparent"}}svg{display:block;width:100vw;height:100vh}</style>
      ${svg(s.bleed)}`;
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: s.size, height: s.size, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Page.navigate", { url: "data:text/html;charset=utf-8," + encodeURIComponent(html) });
    await wait(1200);
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(path.join(OUT, s.name), Buffer.from(data, "base64"));
    console.log("✓", s.name, `${s.size}×${s.size}`);
  }

  // README banner: icon beside the name, 1584x396
  const font = fs.readFileSync(path.join(__dirname, "..", "fonts", "space-grotesk-latin.woff2")).toString("base64");
  const banner = `<!DOCTYPE html><meta charset="utf-8"><style>
    @font-face{font-family:"SG";font-weight:300 700;src:url(data:font/woff2;base64,${font})}
    html,body{margin:0;width:1584px;height:396px;background:${BLUE};font-family:"SG",sans-serif;color:#f2eee8}
    .row{height:396px;display:flex;align-items:center;justify-content:center;gap:56px}
    .row svg{width:190px;height:190px}h1{margin:0;font-size:104px;font-weight:700;letter-spacing:-.01em}
    p{margin:10px 0 0;font-size:40px;color:#a8a3b5;font-weight:400}</style>
    <div class="row">${svg(false)}<div><h1>Student Copilot</h1><p>What should I work on right now?</p></div></div>`;
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1584, height: 396, deviceScaleFactor: 1, mobile: false });
  await cdp.send("Page.navigate", { url: "data:text/html;charset=utf-8," + encodeURIComponent(banner) });
  await wait(1200);
  const shot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  fs.writeFileSync(path.join(__dirname, "..", "docs", "banner.png"), Buffer.from(shot.data, "base64"));
  console.log("✓ docs/banner.png 1584×396");

  cdp.close();
  proc.kill();
  await wait(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}

main().catch((e) => { console.error("נכשל:", e.message); process.exit(1); });
