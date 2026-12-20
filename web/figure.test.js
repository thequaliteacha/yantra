/* node web/figure.test.js */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const F = require("./figure.js");
const S = require("./settings.js");

function song(position, length) {
  return {
    lengths: [length, length, length],
    index: 1,
    position: position,
    length: length,
  };
}

assert.strictEqual(F.revealOf(song(0, 240)), 0);
assert.strictEqual(F.revealOf(song(120, 240)), 0.5);
assert.strictEqual(F.revealOf(song(240, 240)), 1);
assert.strictEqual(F.revealOf({ lengths: [], position: 10, length: 0 }), 0);
assert.ok(F.stageReveal(0) < 0.06, "a song opens near the bindu");
assert.ok(F.stageReveal(0.2) < F.stageReveal(0.5));
assert.ok(F.stageReveal(0.5) < F.stageReveal(0.9));
assert.strictEqual(F.stageReveal(1), 1);

for (const portion of [0, 0.05, 0.2, 0.33, 0.5, 0.66, 0.8, 1]) {
  assert.strictEqual(F.targetReveal(portion, true), 1, "fixed size holds the full figure at " + portion);
  assert.strictEqual(F.targetReveal(portion, false), F.stageReveal(portion), "growing still follows the song at " + portion);
}

assert.strictEqual(F.sitRadius(390, 844), 390 * F.SIT_RADIUS);
const wide = F.sitFrame(1920, 1080, 860);
assert.ok(wide.cy + wide.R * F.GATE_REACH <= 860, "a full yantra stays above the song title");
assert.ok(wide.cy - wide.R * F.GATE_REACH >= 28, "a full yantra stays on the screen");
assert.ok(wide.R > 40 && wide.R <= 1920 * F.SIT_RADIUS);
const phone = F.sitFrame(390, 844, 640);
assert.ok(phone.cy + phone.R * F.GATE_REACH <= 640);
assert.ok(phone.R <= 390 * F.SIT_RADIUS);
assert.strictEqual(F.sitRadius(1280, 800), 800 * F.SIT_RADIUS);
assert.strictEqual(F.sitRadius(390, 844), F.sitRadius(390, 844), "the sit radius does not follow the song");
assert.ok(F.SIT_RADIUS > 0.12 && F.SIT_RADIUS < 0.2, "the sit figure stays well-proportioned");

const growing = { shown: null };
assert.strictEqual(F.stepReveal(growing, F.targetReveal(0.1, false), 0.016, false), F.stageReveal(0.1));
assert.ok(growing.shown < 0.4, "a growing sit is still opening early in the song");

const held = { shown: null };
assert.strictEqual(F.stepReveal(held, F.targetReveal(0.1, true), 0.016, false), 1, "fixed size starts whole");

const ease = { shown: F.stageReveal(0.15) };
const start = ease.shown;
const mid = F.stepReveal(ease, 1, 0.2, true);
assert.ok(mid > start, "turning fixed on eases toward the full figure");
assert.ok(mid < 1, "the ease does not jump straight to the full figure");
let shown = mid;
for (let i = 0; i < 24; i++) shown = F.stepReveal(ease, 1, 0.2, true);
assert.strictEqual(shown, 1);
assert.ok(F.settled(ease, 1));

const back = { shown: 1 };
const lower = F.targetReveal(0.15, false);
const easedBack = F.stepReveal(back, lower, 0.2, true);
assert.ok(easedBack < 1, "turning growing back on eases toward the song");
assert.ok(easedBack > lower, "that return does not snap");

const jump = { shown: 0.2 };
assert.strictEqual(F.stepReveal(jump, 0.8, 0.016, false), 0.8, "ordinary song growth is not eased");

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

const store = mem();
assert.strictEqual(S.get("sit.fixed", store), false);
S.set("sit.fixed", true, store);
assert.strictEqual(S.get("sit.fixed", store), true);
const packed = JSON.parse(store.getItem(S.KEY));
assert.strictEqual(packed["sit.fixed"].value, true);
assert.ok(packed["sit.fixed"].updatedAt > 0);

const page = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const practice = page.slice(page.indexOf('id="account-practice-block"'), page.indexOf('id="account-devices-block"'));
assert.ok(page.includes('src="/web/figure.js"'));
assert.ok(page.includes('id="sit-fixed"'), "the sit carries a fixed-size switch");
assert.ok(page.includes('data-move="pause"'), "every sit has play and pause beside restart");
const transport = page.slice(page.indexOf('id="transport"'), page.indexOf('id="transport"') + 1400);
assert.ok(transport.indexOf('data-move="restart"') < transport.indexOf('data-move="pause"'));
assert.ok(transport.indexOf('data-move="pause"') < transport.indexOf('data-move="next"'));
assert.ok(page.includes("fixedSit ? 1"), "a fixed yantra does not pulse");
assert.ok(page.includes("lotus && !still"), "a fixed yantra does not swell");
assert.ok(page.includes("fixedSit ? 0"), "a fixed yantra does not ripple");
assert.ok(page.includes("YantraFigure.sitFrame"));
assert.ok(page.includes('id="sit-fixed-setting"'), "Practice settings carries the same switch");
assert.ok(practice.includes('id="sit-fixed-setting"'));
assert.ok(practice.includes("Keep the yantra a fixed size"));
assert.ok(page.includes('YantraSettings.get("sit.fixed")'));
assert.ok(page.includes('YantraSettings.set("sit.fixed"'));
assert.ok(page.includes("targetSitReveal"));
assert.ok(page.includes("YantraFigure.stepReveal"));
assert.ok(page.includes("window.figureEase"));
assert.ok(page.includes("width: 4.75rem; height: 4.75rem"), "the sit switch is a large tap target");
assert.ok(page.includes('body.sitting.awake #sit-fixed'));
assert.strictEqual(page.includes('id="sit-fixed">Fixed'), false, "the sit switch has no loud label");
const sitButton = page.slice(page.indexOf('id="sit-fixed"'), page.indexOf('id="transport"'));
assert.ok(sitButton.includes("aria-label"));
assert.strictEqual(sitButton.includes("End sitting"), false);
const bind = page.slice(page.indexOf("function bindSitFixed"), page.indexOf("function bindSitFixed") + 900);
assert.ok(bind.includes("sitFixedStore"));
assert.strictEqual(bind.includes("/sit"), false, "the sit switch does not restart the sitting");
assert.strictEqual(bind.includes("pause"), false, "the sit switch does not pause the music");
assert.strictEqual(bind.includes("endSitting"), false);
assert.ok(fs.readFileSync(path.join(__dirname, "../yantra.py"), "utf8").includes('"/web/figure.js"'));
assert.ok(fs.readFileSync(path.join(__dirname, "sw.js"), "utf8").includes('"/web/figure.js"'));
const parked = page.slice(page.indexOf("function parkSitting"), page.indexOf("function resumePicture"));
assert.ok(parked.includes("yantraPark"));
assert.strictEqual(parked.includes("/sit"), false, "leaving the picture keeps the album playing");
assert.ok(page.includes('id="sit-leave"'));
assert.ok(page.includes('event.code === "Space"'), "space is play and pause on a keyboard");
const webJs = fs.readFileSync(path.join(__dirname, "web.js"), "utf8");
assert.ok(webJs.includes("window.yantraPark"));
const sitOff = webJs.slice(webJs.indexOf("function sit(on)"), webJs.indexOf("function route("));
assert.ok(sitOff.includes("liveStop(true)"), "ending a sit still stops the music");

console.log("figure.test.js ok");
