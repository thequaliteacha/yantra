/* node web/figure.browser.test.js
 *
 * The sit switch and the Practice settings switch keep the yantra at a
 * fixed size, stay in sync, and persist. Browser: $YANTRA_CHROME, or the
 * Chrome/Chromium the quiet suite finds.
 */
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { chromeExecutable } = require("./quiet.browser.test.js");

const ROOT = path.resolve(__dirname, "..");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mime(file) {
  if (file.endsWith(".js") || file.endsWith(".mjs")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".json")) return "application/json; charset=utf-8";
  if (file.endsWith(".svg")) return "image/svg+xml";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".webmanifest")) return "application/manifest+json";
  return "text/html; charset=utf-8";
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      let pathname = decodeURIComponent(url.pathname);
      if (pathname.endsWith("/")) pathname += "index.html";
      const file = path.normalize(path.join(ROOT, pathname));
      if (!file.startsWith(ROOT)) {
        res.writeHead(403);
        res.end();
        return;
      }
      fs.readFile(file, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end("missing");
          return;
        }
        res.writeHead(200, { "content-type": mime(file), "cache-control": "no-store" });
        res.end(data);
      });
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
        catch (err) { reject(err); }
      });
    });
    req.on("error", reject);
  });
}

async function waitForPort(port) {
  const url = "http://127.0.0.1:" + port + "/json/list";
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await getJson(url);
      const page = list.find((item) => item.type === "page" && item.webSocketDebuggerUrl);
      if (page) return page;
    } catch (e) {}
    await sleep(100);
  }
  throw new Error("Chrome did not open a debugging port");
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  let seq = 0;
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", () => reject(new Error("devtools socket failed")));
  });
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const item = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) item.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else item.resolve(msg.result);
    }
  });
  function send(method, params) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  return { ready, send, close: () => ws.close() };
}

async function evaluate(send, expression) {
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    const detail = result.exceptionDetails.exception && result.exceptionDetails.exception.description;
    throw new Error(result.exceptionDetails.text + (detail ? "\n" + detail : ""));
  }
  return result.result ? result.result.value : undefined;
}

async function waitFor(send, expression, label) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < 20000) {
    last = await evaluate(send, "(() => { try { return (" + expression + "); } catch (e) { return 'ERR ' + e.message; } })()");
    if (last && last !== false && !(typeof last === "string" && last.startsWith("ERR"))) return last;
    await sleep(200);
  }
  throw new Error("timed out waiting for " + (label || expression) + " last=" + last);
}

async function main() {
  const browser = chromeExecutable(process.env);
  const debugPort = await freePort();
  console.log("browser", browser);
  const server = await startServer();
  const pagePort = server.address().port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yantra-figure-"));
  const chrome = spawn(browser, [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--remote-debugging-port=" + debugPort,
    "--remote-allow-origins=*",
    "--user-data-dir=" + dir,
    "--window-size=390,844",
    "about:blank",
  ], { stdio: ["ignore", "pipe", "pipe"] });
  let chromeLog = "";
  chrome.stderr.on("data", (chunk) => { chromeLog += chunk.toString(); });
  try {
    const page = await waitForPort(debugPort);
    const client = connect(page.webSocketDebuggerUrl);
    await client.ready;
    const send = client.send;
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `try {
        if (!localStorage.getItem(${JSON.stringify("yantra.settings.v1")})) {
          localStorage.setItem(${JSON.stringify("yantra.settings.v1")}, JSON.stringify({
            "welcome.seen": { value: true, updatedAt: 1 },
            "access.level": { value: "zazen", updatedAt: 1 }
          }));
        }
      } catch (e) {}`,
    });
    await send("Page.navigate", { url: "http://127.0.0.1:" + pagePort + "/web/" });
    await waitFor(send, "!!(window.YantraSettings && window.YantraFigure && document.getElementById('sit-fixed-setting'))", "app");

    const settings = await evaluate(send, `(() => {
      showRoom("account");
      document.querySelectorAll("#account details").forEach((fold) => { fold.open = true; });
      const button = document.getElementById("sit-fixed-setting");
      const before = {
        stored: YantraSettings.get("sit.fixed"),
        pressed: button.getAttribute("aria-pressed"),
        label: button.textContent,
        live: window.sitFixed === true,
      };
      button.click();
      return {
        before,
        stored: YantraSettings.get("sit.fixed"),
        pressed: button.getAttribute("aria-pressed"),
        label: button.textContent,
        live: window.sitFixed === true,
        sitPressed: document.getElementById("sit-fixed").getAttribute("aria-pressed"),
      };
    })()`);
    assert.strictEqual(settings.before.stored, false);
    assert.strictEqual(settings.before.pressed, "false");
    assert.strictEqual(settings.before.label, "Off");
    assert.strictEqual(settings.stored, true, "the settings switch stores a fixed yantra");
    assert.strictEqual(settings.pressed, "true");
    assert.strictEqual(settings.label, "On");
    assert.strictEqual(settings.live, true);
    assert.strictEqual(settings.sitPressed, "true", "the sit switch follows settings");

    await send("Page.navigate", { url: "http://127.0.0.1:" + pagePort + "/web/?chakra=heart" });
    await waitFor(send, "!!(window.YantraFigure && document.body.classList.contains('sitting') && window.yantraSitReveal)", "preview sit");
    const preview = await evaluate(send, `(() => {
      const button = document.getElementById("sit-fixed");
      const box = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      return {
        stored: YantraSettings.get("sit.fixed"),
        live: window.sitFixed === true,
        reveal: window.yantraSitReveal,
        pressed: button.getAttribute("aria-pressed"),
        settingPressed: document.getElementById("sit-fixed-setting").getAttribute("aria-pressed"),
        width: box.width,
        height: box.height,
        display: style.display,
        label: button.getAttribute("aria-label"),
        text: (button.textContent || "").trim(),
      };
    })()`);
    assert.strictEqual(preview.stored, true, "the fixed choice survives a reload");
    assert.strictEqual(preview.live, true);
    assert.strictEqual(preview.pressed, "true");
    assert.strictEqual(preview.settingPressed, "true");
    assert.ok(preview.width >= 72 && preview.height >= 72, "the sit switch is large enough to tap");
    assert.strictEqual(preview.display, "grid");
    assert.strictEqual(preview.text, "", "the sit switch stays unlabeled");
    assert.ok(preview.label);

    await evaluate(send, `(() => {
      window.drawEpoch = (window.drawEpoch || 0) + 1;
      window.seriesHold = null;
      window.series.position = 8;
      window.series.length = 90;
      window.series.at = performance.now();
      window.ink = { key: "", portion: 0 };
      window.figureReveal = null;
      window.figureEase = false;
      window.pace = { key: "", pos: 0 };
    })()`);
    await sleep(250);
    const earlyFixed = await evaluate(send, `window.yantraSitReveal`);
    assert.ok(earlyFixed > 0.98, "early in a song, fixed size still holds the full figure");

    const toggled = await evaluate(send, `(() => {
      const audioBefore = document.querySelectorAll("audio").length;
      document.getElementById("sit-fixed").click();
      return {
        stored: YantraSettings.get("sit.fixed"),
        live: window.sitFixed === true,
        pressed: document.getElementById("sit-fixed").getAttribute("aria-pressed"),
        settingPressed: document.getElementById("sit-fixed-setting").getAttribute("aria-pressed"),
        settingLabel: document.getElementById("sit-fixed-setting").textContent,
        sitting: document.body.classList.contains("sitting"),
        ease: window.figureEase === true,
        reveal: window.yantraSitReveal,
        audio: document.querySelectorAll("audio").length,
        audioBefore,
      };
    })()`);
    assert.strictEqual(toggled.stored, false, "the sit switch writes the same store");
    assert.strictEqual(toggled.live, false);
    assert.strictEqual(toggled.pressed, "false");
    assert.strictEqual(toggled.settingPressed, "false", "settings follows the sit switch");
    assert.strictEqual(toggled.settingLabel, "Off");
    assert.strictEqual(toggled.sitting, true, "the switch does not end the sit");
    assert.strictEqual(toggled.ease, true, "a mid-sit change eases rather than jumping");
    assert.ok(toggled.reveal > 0.9, "turning growing on does not snap the figure small");
    assert.strictEqual(toggled.audio, toggled.audioBefore);

    await sleep(1800);
    await evaluate(send, `(() => {
      window.drawEpoch = (window.drawEpoch || 0) + 1;
      window.seriesHold = null;
      window.series.position = 8;
      window.series.length = 90;
      window.series.at = performance.now();
      window.ink = { key: "", portion: 0 };
      window.figureReveal = { shown: window.yantraSitReveal };
      window.figureEase = false;
      window.pace = { key: "", pos: 0 };
    })()`);
    await sleep(250);
    const growing = await evaluate(send, `window.yantraSitReveal`);
    assert.ok(growing < 0.45, "with growing on, an early song is still opening");

    await evaluate(send, `document.getElementById("sit-fixed").click()`);
    const justFixed = await evaluate(send, `window.yantraSitReveal`);
    assert.ok(justFixed < 0.7, "turning fixed on does not jump straight to the full figure");
    await sleep(3600);
    const held = await evaluate(send, `({
      stored: YantraSettings.get("sit.fixed"),
      reveal: window.yantraSitReveal,
      ease: window.figureEase === true,
    })`);
    assert.strictEqual(held.stored, true);
    assert.ok(held.reveal > 0.98, "easing onto fixed arrives at the full figure");
    assert.strictEqual(held.ease, false);

    client.close();
  } catch (err) {
    if (chromeLog) console.error(chromeLog.slice(-2000));
    throw err;
  } finally {
    chrome.kill("SIGKILL");
    server.close();
  }
}

main().then(() => {
  console.log("figure.browser.test.js ok");
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
