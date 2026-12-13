/* node web/night.test.js
 *
 * The night room is #05040a. Text on it used to be a bright ivory that
 * reads as silver on a computer. Every declared text color should be warm
 * amber, gold, or soft orange, and essential text should clear 4.5:1.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const BG = [5, 4, 10];
const FILES = [
  "index.html",
  "web/web.js",
  "web/index.html",
  "web/quiet.js",
  "deploy/cloudflare/worker.js",
];

function channel(c) {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

function lum(rgb) {
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

const bgLum = lum(BG);

function contrast(rgb, alpha) {
  const a = alpha == null ? 1 : alpha;
  const fg = rgb.map((c, i) => c * a + BG[i] * (1 - a));
  const L = lum(fg);
  const hi = Math.max(L, bgLum);
  const lo = Math.min(L, bgLum);
  return (hi + 0.05) / (lo + 0.05);
}

function parseColor(raw) {
  const text = String(raw).trim();
  const hex = text.match(/^#([0-9a-fA-F]{6})$/);
  if (hex) {
    const h = hex[1];
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }
  const rgb = text.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
  if (!rgb) return null;
  return {
    rgb: [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])],
    alpha: rgb[4] == null ? 1 : Number(rgb[4]),
  };
}

function asRgb(parsed) {
  if (Array.isArray(parsed)) return { rgb: parsed, alpha: 1 };
  return parsed;
}

/* Heart and eye words keep their own hue. They name the word; they are not the room's type. */
const WORD_HUES = new Set(["#cfe6c4", "#cdc6f4"]);

function warm(rgb) {
  return rgb[0] >= rgb[1] && rgb[1] >= rgb[2] && rgb[0] - rgb[2] >= 40;
}

const sources = FILES.map((file) => ({
  file,
  text: fs.readFileSync(path.join(ROOT, file), "utf8"),
}));

/* These three declarations sit on the same lines as the settings scrollport.
   A later rule paints them in the night gold, so that pull request can merge. */
const SCROLL_NEIGHBORS = new Set([
  "rgba(247, 237, 212, 0.94)",
  "rgba(247, 237, 212, 0.9)",
  "rgba(243, 230, 200, 0.78)",
]);

for (const source of sources) {
  assert.strictEqual(source.text.includes("#f7edd4"), false, source.file + " still uses the silver ivory");
  assert.strictEqual(source.text.includes("#f3e6c8"), false, source.file + " still uses the pale body ivory");
  assert.strictEqual(source.text.includes("#fff6e0"), false, source.file + " still uses a white-gold highlight");
  assert.strictEqual(source.text.includes("243,230,200"), false, source.file);
  assert.strictEqual(source.text.includes("120, 170, 165"), false, source.file + " still uses the cool dusk teal");
  if (source.file !== "index.html") {
    assert.strictEqual(source.text.includes("247, 237, 212"), false, source.file);
    assert.strictEqual(source.text.includes("243, 230, 200"), false, source.file);
  }
}

const page = sources[0].text;
const colors = [];
const re = /(?<![\w-])color:\s*(#[0-9a-fA-F]{6}|rgba?\([^)]+\))/g;
let match;
while ((match = re.exec(page))) {
  const parsed = asRgb(parseColor(match[1]));
  assert.ok(parsed, "unreadable color " + match[1]);
  const around = page.slice(Math.max(0, match.index - 220), match.index);
  colors.push({ raw: match[1], rgb: parsed.rgb, alpha: parsed.alpha, around });
}
assert.ok(colors.length > 40, "the night stylesheet declares its text colors");

const faint = colors.filter((item) => contrast(item.rgb, item.alpha) < 4.5);
assert.strictEqual(faint.length, 1, "only the unspoken talk words sit under 4.5: " + faint.map((item) => item.raw).join(", "));
assert.strictEqual(faint[0].raw, "rgba(214, 170, 96, 0.3)");
assert.ok(faint[0].around.includes("#talk-words"), "the quiet line is the words before they are said");
assert.ok(contrast(faint[0].rgb, 1) >= 4.5, "those words are amber once they are fully said");

for (const item of colors) {
  if (SCROLL_NEIGHBORS.has(item.raw)) continue;
  const hex = "#" + item.rgb.map((n) => n.toString(16).padStart(2, "0")).join("");
  if (WORD_HUES.has(hex)) continue;
  assert.ok(warm(item.rgb), item.raw + " is not warm amber, gold, or soft orange");
}
for (const raw of SCROLL_NEIGHBORS) {
  assert.strictEqual(page.split(raw).length - 1, 1, raw + " should remain only on the scrollport's neighbor");
}
assert.ok(page.includes("#account h2 { color: rgba(228, 184, 106, 0.94); }"));
assert.ok(page.includes("#account h3 { color: rgba(228, 184, 106, 0.9); }"));
assert.ok(page.includes("#account p { color: rgba(214, 170, 96, 0.78); }"));
assert.ok(page.lastIndexOf("#account h2 { color: rgba(228, 184, 106, 0.94); }") > page.indexOf("rgba(247, 237, 212, 0.94)"));

assert.ok(contrast([214, 170, 96], 1) >= 4.5);
assert.ok(contrast([228, 184, 106], 1) >= 4.5);
assert.ok(contrast([214, 170, 96], 1) < 12, "body type stays dimmer than the old ivory");
assert.ok(contrast([228, 184, 106], 1) < 14, "headings stay dimmer than the old ivory");
assert.ok(page.includes("color: #d6aa60"), "the room's body type is the dim gold");
assert.ok(page.includes("color: #e4b86a"), "headings use the warm amber");
assert.ok(page.includes("rgba(176, 98, 62,"), "evening marks are a deeper orange");
assert.ok(page.includes("const GOLD = { tint: [228, 184, 106]"), "the figure's ink is the same amber");
assert.ok(page.includes("const dawn = [255, 214, 140]"), "talk light is soft orange, not paper white");

const shell = sources.find((source) => source.file === "web/web.js").text;
const gate = sources.find((source) => source.file === "deploy/cloudflare/worker.js").text;
for (const text of [shell, gate]) {
  const found = text.match(/(?<![\w-])color:\s*(#[0-9a-fA-F]{6}|rgba?\([^)]+\))/g) || [];
  assert.ok(found.length > 0);
  for (const decl of found) {
    const raw = decl.replace(/^.*color:\s*/, "");
    const parsed = asRgb(parseColor(raw));
    assert.ok(warm(parsed.rgb), raw);
    assert.ok(contrast(parsed.rgb, parsed.alpha) >= 4.5, raw);
  }
}

console.log("night theme ok");
