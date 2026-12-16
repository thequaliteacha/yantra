const assert = require("assert");
const fs = require("fs");
const path = require("path");
const S = require("./settings.js");
const Bar = require("./spacebar.js");

function mem(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] || null; },
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

assert.strictEqual(S.get("spacebar", mem()), true, "spacebar defaults on");
assert.ok(S.SHARED.indexOf("spacebar") < 0, "a keyboard stays on this device");
const store = mem();
assert.strictEqual(S.set("spacebar", false, store), false);
assert.strictEqual(S.get("spacebar", store), false);
assert.strictEqual(S.sharedEntries(store).spacebar, undefined);
assert.strictEqual(S.set("spacebar", true, store), true);

function press(extra) {
  return Object.assign({
    key: " ",
    code: "Space",
    repeat: false,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    target: { tagName: "BODY" },
  }, extra || {});
}

global.YantraSettings = S;
assert.strictEqual(Bar.allow(press()), true);
S.set("spacebar", false, store);
const saved = global.localStorage;
global.localStorage = store;
assert.strictEqual(Bar.enabled(), false);
assert.strictEqual(Bar.allow(press()), false, "the setting turns the key off");
S.set("spacebar", true, store);
assert.strictEqual(Bar.allow(press({ repeat: true })), false);
assert.strictEqual(Bar.allow(press({ shiftKey: true })), false);
assert.strictEqual(Bar.allow(press({ altKey: true })), false);
assert.strictEqual(Bar.allow(press({ ctrlKey: true })), false);
assert.strictEqual(Bar.allow(press({ metaKey: true })), false);
assert.strictEqual(Bar.allow(press({ key: "Enter", code: "Enter" })), false);
assert.strictEqual(Bar.allow(press({ target: { tagName: "INPUT" } })), false);
assert.strictEqual(Bar.allow(press({ target: { tagName: "TEXTAREA" } })), false);
assert.strictEqual(Bar.allow(press({
  target: { tagName: "DIV", getAttribute: (name) => (name === "name" ? "word" : ""), isContentEditable: false },
})), false, "the access word keeps the key");
assert.strictEqual(Bar.allow(press()), true);
Bar.resetClaim();
assert.strictEqual(Bar.claim(1000), true);
assert.strictEqual(Bar.claim(1200), false, "one press is one toggle");
assert.strictEqual(Bar.claim(1000 + Bar.LATCH_MS), true);
global.localStorage = saved;
global.YantraSettings = undefined;

const page = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const web = fs.readFileSync(path.join(__dirname, "web.js"), "utf8");
const py = fs.readFileSync(path.join(__dirname, "../yantra.py"), "utf8");
assert.ok(page.includes('id="spacebar-toggle"'));
assert.ok(page.includes(">spacebar</button>"));
assert.ok(page.includes("YantraSpacebar.allow"));
assert.ok(page.includes('if (event.key === "Escape" && document.body.classList.contains("sitting"))'));
assert.ok(web.includes("userPaused"), "a pause does not complete the sit");
assert.ok(web.includes("yantraSpacebarPress"));
assert.ok(web.includes('"/me/player/play"'), "Spotify can resume the current device");
assert.ok(py.includes('path == "/pause"'));
assert.ok(py.includes('verb = "Pause" if status == "Playing" else "Play"'));
assert.ok(!/def toggle_playback[\s\S]{0,800}Next/.test(py), "pause does not skip");
assert.ok(fs.readFileSync(path.join(__dirname, "sw.js"), "utf8").includes('"/web/spacebar.js"'));

console.log("spacebar.test.js ok");
