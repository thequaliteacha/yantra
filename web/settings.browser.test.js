/* node web/settings.browser.test.js
 *
 * Settings must scroll with a wheel (trackpad) and with a finger.
 * The page behind the settings column stays still.
 * Browser: $YANTRA_CHROME, or the Chrome/Chromium the quiet suite finds.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yantra-settings-scroll-"));
  const chrome = spawn(browser, [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--remote-debugging-port=" + debugPort,
    "--remote-allow-origins=*",
    "--user-data-dir=" + dir,
    "--window-size=390,700",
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
    await send("Page.navigate", { url: "http://127.0.0.1:" + pagePort + "/web/" });
    await waitFor(send, "!!window.showRoom", "app");

    const opened = await evaluate(send, `(() => {
      showRoom("account");
      document.querySelectorAll("#account details").forEach((fold) => { fold.open = true; });
      const scroller = document.querySelector("#account .inner");
      const room = document.getElementById("account");
      const cs = getComputedStyle(scroller);
      return {
        overflowY: cs.overflowY,
        overscroll: cs.overscrollBehaviorY || cs.overscrollBehavior,
        touchAction: cs.touchAction,
        scrollBehavior: cs.scrollBehavior,
        roomOverflow: getComputedStyle(room).overflowY,
        canScroll: scroller.scrollHeight > scroller.clientHeight + 40,
        scrollHeight: scroller.scrollHeight,
        clientHeight: scroller.clientHeight,
      };
    })()`);
    assert.strictEqual(opened.overflowY, "auto", "the settings column is the scrollport");
    assert.strictEqual(opened.overscroll, "contain", "a scroll stays inside settings");
    assert.ok(opened.touchAction.indexOf("pan-y") >= 0, "a finger can pan the column");
    assert.strictEqual(opened.roomOverflow, "hidden", "the fixed room itself does not scroll the page");
    assert.strictEqual(opened.canScroll, true, "open settings are taller than the screen (" + opened.scrollHeight + "/" + opened.clientHeight + ")");

    const point = await evaluate(send, `(() => {
      const scroller = document.querySelector("#account .inner");
      const r = scroller.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + 120, top: scroller.scrollTop };
    })()`);
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel", x: point.x, y: point.y, deltaX: 0, deltaY: 280,
    });
    await sleep(250);
    const wheeled = await evaluate(send, `(() => {
      const scroller = document.querySelector("#account .inner");
      return { top: scroller.scrollTop, body: document.scrollingElement.scrollTop };
    })()`);
    assert.ok(wheeled.top > point.top + 40, "a wheel or trackpad moves settings, top " + wheeled.top);
    assert.strictEqual(wheeled.body, 0, "the page behind settings does not scroll");

    const beforeTouch = wheeled.top;
    await send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: point.x, y: point.y + 180, id: 1 }],
    });
    await send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: point.x, y: point.y + 40, id: 1 }],
    });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(200);
    const touched = await evaluate(send, `document.querySelector("#account .inner").scrollTop`);
    assert.ok(touched > beforeTouch + 20, "a finger moves settings, top " + touched);

    const reached = await evaluate(send, `(() => {
      const scroller = document.querySelector("#account .inner");
      scroller.style.scrollBehavior = "auto";
      const max = scroller.scrollHeight - scroller.clientHeight;
      scroller.scrollTop = max;
      const last = scroller.lastElementChild;
      const box = last.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      return { top: scroller.scrollTop, max, bottom: box.bottom, viewBottom: view.bottom };
    })()`);
    assert.ok(reached.top >= reached.max - 2, "the settings column can reach its end");
    assert.ok(reached.bottom <= reached.viewBottom + 4, "the last settings block is on screen");

    const petal = await evaluate(send, `(() => {
      const scroller = document.querySelector("#account .inner");
      const before = scroller.scrollTop;
      const button = document.querySelector("#motion-inner [data-level='2']");
      button.click();
      return {
        level: button.getAttribute("aria-checked"),
        still: scroller.scrollTop === before,
      };
    })()`);
    assert.strictEqual(petal.level, "true", "a petal control still receives a tap");
    assert.strictEqual(petal.still, true, "that tap does not jump the scroll");

    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    const reduced = await evaluate(send, `getComputedStyle(document.querySelector("#account .inner")).scrollBehavior`);
    assert.strictEqual(reduced, "auto", "reduced motion does not animate the scroll");

    console.log("settings.browser.test.js ok");
    client.close();
  } catch (err) {
    console.error(err);
    if (chromeLog) console.error(chromeLog.slice(-2000));
    process.exitCode = 1;
  } finally {
    chrome.kill("SIGKILL");
    server.close();
  }
}

if (require.main === module) main();
