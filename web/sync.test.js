/* node web/sync.test.js */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const Practice = require("./practice.js");
const Sync = require("./sync.js");

function memory() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
    get length() { return map.size; },
    key(index) { return Array.from(map.keys())[index] || null; },
  };
}

function use(store) {
  global.localStorage = store;
}

function day(theme, ms) {
  const row = { ms: ms == null ? 60000 : ms, sits: 1, morning: 0, evening: 0, other: 0 };
  row[theme] = 1;
  return row;
}

function picture(days, today) {
  const store = Practice.empty();
  store.days = days;
  store.totals = Practice.totalsFromDays(days);
  return Practice.summarize(store, new Date(today + "T12:00:00"));
}

function server() {
  const blobs = new Map();
  const gone = new Set();
  const blocked = new Set();
  const seen = [];
  let offline = false;
  async function handler(url, init) {
    if (offline) throw new Error("offline");
    const address = new URL(url, "https://yantramedi.app");
    const method = String((init && init.method) || "GET").toUpperCase();
    const body = init && init.body ? String(init.body) : "";
    seen.push({ method: method, path: address.pathname, body: body });
    const parts = address.pathname.split("/").filter(Boolean);
    const lookup = parts[2] || "";
    const device = parts[3] || "";
    if (gone.has(lookup) && method !== "DELETE") {
      return new Response(JSON.stringify({ error: "forgotten" }), { status: 410, headers: { "content-type": "application/json" } });
    }
    const mapKey = lookup + "/" + device;
    if (method === "PUT") {
      if (blocked.has(mapKey)) {
        return new Response(JSON.stringify({ error: "removed" }), { status: 403, headers: { "content-type": "application/json" } });
      }
      const parsed = JSON.parse(body);
      blobs.set(mapKey, { iv: parsed.iv, ct: parsed.ct, at: Date.now() });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (method === "GET" && !device) {
      const devices = [];
      blobs.forEach((value, key) => {
        if (!key.startsWith(lookup + "/")) return;
        devices.push({ id: key.slice(lookup.length + 1), iv: value.iv, ct: value.ct, at: value.at });
      });
      return new Response(JSON.stringify({ devices: devices }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (method === "DELETE" && device) {
      blobs.delete(mapKey);
      blocked.add(mapKey);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (method === "DELETE") {
      gone.add(lookup);
      Array.from(blobs.keys()).forEach((key) => {
        if (key.startsWith(lookup + "/")) blobs.delete(key);
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("no", { status: 405 });
  }
  return {
    handler: handler,
    seen: seen,
    blobs: blobs,
    setOffline(next) { offline = !!next; },
    /* Puts a device blob back and clears its removal, as a racing upload can. */
    resurrect(deviceId) {
      const suffix = "/" + deviceId;
      let found = null;
      blobs.forEach((value, key) => {
        if (key.endsWith(suffix)) found = { key: key, value: value };
      });
      blocked.delete(deviceId && found ? found.key : "");
      return found;
    },
    revive(deviceId, value) {
      const key = value && value.key;
      if (!key) return;
      blocked.delete(key);
      blobs.set(key, { iv: value.value.iv, ct: value.value.ct, at: Date.now() });
    },
  };
}

const net = server();
global.fetch = (url, init) => net.handler(url, init);

function uaNavigator(userAgent, platform, touch) {
  return { userAgent: userAgent, platform: platform, maxTouchPoints: touch };
}

const navDescriptor = Object.getOwnPropertyDescriptor(global, "navigator");
function setNav(nav) {
  Object.defineProperty(global, "navigator", { value: nav, configurable: true, writable: true });
}
function resetNav() {
  if (navDescriptor) Object.defineProperty(global, "navigator", navDescriptor);
}

function snapshotBlob(deviceId) {
  let found = null;
  net.blobs.forEach((value, key) => {
    if (key.endsWith("/" + deviceId)) found = { key: key, value: { iv: value.iv, ct: value.ct, at: value.at } };
  });
  return found;
}

(async () => {
  const key = Sync.generatePracticeKey();
  const other = Sync.generatePracticeKey();
  assert.notStrictEqual(key, other);
  assert.strictEqual(Sync.parseKey(key), key);
  assert.strictEqual(Sync.parseKey("https://yantramedi.app/web/#link=" + key), key);
  assert.strictEqual(Sync.parseKey("  #link=" + key + " "), key);
  assert.strictEqual(Sync.parseKey("not-a-key"), "");
  assert.strictEqual(Sync.linkFor(key), "https://yantramedi.app/web/#link=" + key);

  const derived = await Sync.derive(key);
  const again = await Sync.derive(key);
  const stranger = await Sync.derive(other);
  assert.strictEqual(derived.lookupId, again.lookupId);
  assert.match(derived.lookupId, /^[0-9a-f]{64}$/);
  assert.notStrictEqual(derived.lookupId, stranger.lookupId);
  assert.strictEqual(derived.lookupId.includes(key), false);
  assert.notStrictEqual(derived.lookupId, key);

  const payload = {
    v: 1,
    name: "iPad",
    days: { "2026-10-22": day("morning", 60000) },
  };
  const deviceA = "a".repeat(32);
  const deviceB = "b".repeat(32);
  const envelope = await Sync.encrypt(derived.aesKey, payload, deviceA);
  const plain = await Sync.decrypt(derived.aesKey, envelope, deviceA);
  assert.strictEqual(plain.name, "iPad");
  assert.deepStrictEqual(plain.days, payload.days);
  const second = await Sync.encrypt(derived.aesKey, payload, deviceA);
  assert.notStrictEqual(second.iv + second.ct, envelope.iv + envelope.ct);
  await assert.rejects(() => Sync.decrypt(stranger.aesKey, envelope, deviceA));
  await assert.rejects(() => Sync.decrypt(derived.aesKey, envelope, deviceB));
  const tampered = { iv: envelope.iv, ct: envelope.ct.slice(0, -2) + (envelope.ct.endsWith("a") ? "b" : "a") };
  await assert.rejects(() => Sync.decrypt(derived.aesKey, tampered, deviceA));

  const matrix = Sync.qrMatrix(Sync.linkFor(key));
  assert.ok(matrix && matrix.length >= 21);
  assert.strictEqual(matrix[0][0], true);
  assert.strictEqual(matrix[1][1], false);
  assert.strictEqual(matrix[2][2], true);
  assert.strictEqual(matrix[6][6], true);
  assert.strictEqual(matrix[0][matrix.length - 1], true);

  const morning = { deviceId: deviceA, days: { "2026-10-22": day("morning", 60000) } };
  const evening = { deviceId: deviceB, days: { "2026-10-22": day("evening", 120000) } };
  const shelf = { deviceId: "c".repeat(32), days: { "2026-10-22": day("other", 60000) } };
  const sameDay = Practice.mergeDays([morning, evening, shelf]);
  assert.strictEqual(sameDay["2026-10-22"].morning, 1);
  assert.strictEqual(sameDay["2026-10-22"].evening, 1);
  assert.strictEqual(sameDay["2026-10-22"].other, undefined);
  assert.strictEqual(sameDay["2026-10-22"].sits, 2);
  assert.strictEqual(sameDay["2026-10-22"].ms, 180000);
  assert.deepStrictEqual(sameDay, Practice.mergeDays([evening, shelf, morning, morning, evening]));
  assert.deepStrictEqual(sameDay, Practice.mergeDays([shelf, morning, evening]));
  assert.strictEqual(Practice.mergeDays([morning, morning])["2026-10-22"].sits, 1, "the same device is counted once");
  const perfect = picture(Practice.mergeDays([morning, evening]), "2026-10-22");
  assert.strictEqual(perfect.streaks.perfect.current, 1, "morning on A and evening on B make a perfect day");
  assert.strictEqual(perfect.streaks.morning.current, 1);
  assert.strictEqual(perfect.streaks.evening.current, 1);
  assert.strictEqual(perfect.totals.sits, 2);
  assert.strictEqual(perfect.totals.ms, 180000);

  const aDays = {};
  const bDays = {};
  ["2026-10-17", "2026-10-19", "2026-10-21"].forEach((date) => { aDays[date] = day("morning"); });
  ["2026-10-18", "2026-10-20", "2026-10-22"].forEach((date) => { bDays[date] = day("morning"); });
  const alternated = Practice.mergeDays([
    { deviceId: deviceA, days: aDays },
    { deviceId: deviceB, days: bDays },
  ]);
  const run = picture(alternated, "2026-10-22");
  assert.strictEqual(run.streaks.morning.current, 6, "alternating days across devices keep the morning run");
  assert.strictEqual(run.streaks.morning.best, 6);
  assert.strictEqual(run.streaks.daily.current, 6);
  assert.deepStrictEqual(alternated, Practice.mergeDays([
    { deviceId: deviceB, days: bDays },
    { deviceId: deviceA, days: aDays },
    { deviceId: deviceA, days: aDays },
  ]));

  use(memory());
  assert.strictEqual(Sync.linked(), false);
  assert.strictEqual(Sync.ruleLine(), Practice.RULE);
  Practice.commit({ date: "2026-10-22", theme: "morning", ms: Practice.MIN_MS });
  await Sync.settled();
  assert.strictEqual(Practice.summary().totals.sits, 1);
  assert.strictEqual(Practice.load().days["2026-10-22"].morning, 1);
  assert.deepStrictEqual(Sync.devices(), []);

  const when = new Date("2026-10-22T12:00:00");
  const ipad = memory();
  const phone = memory();
  use(ipad);
  const linked = Sync.linkNew({ name: "iPad" });
  assert.strictEqual(linked.created, true);
  assert.strictEqual(Sync.linkFor(linked.practiceKey), linked.link);
  await Sync.sync();
  for (const date of ["2026-10-17", "2026-10-19", "2026-10-21", "2026-10-22"]) {
    Practice.commit({ date: date, theme: "morning", ms: 60000 });
    await Sync.settled();
  }

  use(phone);
  const joined = Sync.join(linked.link, { name: "Phone" });
  assert.strictEqual(joined.ok, true);
  assert.strictEqual(joined.practiceKey, linked.practiceKey);
  const pasted = Sync.join(linked.practiceKey, { name: "Phone" });
  assert.strictEqual(pasted.deviceId, joined.deviceId, "pasting the key again keeps this device");
  await Sync.sync();
  for (const date of ["2026-10-18", "2026-10-20"]) {
    Practice.commit({ date: date, theme: "morning", ms: 60000 });
    await Sync.settled();
  }
  Practice.commit({ date: "2026-10-22", theme: "evening", ms: 120000 });
  await Sync.settled();

  use(ipad);
  await Sync.sync();
  let shared = Practice.summarize(Sync.currentStore(), when);
  assert.strictEqual(shared.streaks.morning.current, 6);
  assert.strictEqual(shared.streaks.evening.current, 1);
  assert.strictEqual(shared.streaks.perfect.current, 1);
  assert.strictEqual(shared.streaks.daily.current, 6);
  assert.strictEqual(shared.totals.sits, 7);
  assert.strictEqual(shared.totals.ms, 480000);
  assert.strictEqual(Practice.load().days["2026-10-22"].morning, 1);
  assert.strictEqual(Practice.load().days["2026-10-22"].evening, 0, "the other device's sit stays out of the local log");
  assert.strictEqual(Sync.currentStore().days["2026-10-22"].evening, 1);
  assert.strictEqual(Sync.currentStore().days["2026-10-22"].morning, 1);
  const names = Sync.devices().map((device) => device.name).sort();
  assert.deepStrictEqual(names, ["Phone", "iPad"]);
  assert.strictEqual(Sync.ruleLine().includes("Linked devices share the days."), true);

  const sits = shared.totals.sits;
  await Sync.sync();
  await Sync.sync();
  shared = Practice.summarize(Sync.currentStore(), when);
  assert.strictEqual(shared.totals.sits, sits, "syncing again does not add sits");
  assert.strictEqual(shared.streaks.perfect.current, 1);
  assert.strictEqual(Practice.load().totals.sits, 4, "this device's own log is unchanged by a pull");

  use(phone);
  Practice.commit({ date: "2026-10-23", theme: "morning", ms: 60000 });
  await Sync.settled();
  use(ipad);
  await Sync.sync();
  const livedStore = Sync.currentStore();
  const lived = Practice.summarize(livedStore, new Date("2026-10-23T12:00:00"));
  assert.strictEqual(livedStore.days["2026-10-23"].morning, 1, "a later sit on the phone reaches the iPad");
  assert.strictEqual(lived.streaks.daily.current, 7);
  assert.strictEqual(Practice.load().days["2026-10-23"], undefined, "the iPad log does not absorb the phone's day");
  assert.strictEqual(Sync.currentStore().days["2026-10-22"].evening, 1, "the earlier union is still there");

  use(phone);
  net.setOffline(true);
  Practice.commit({ date: "2026-10-21", theme: "evening", ms: 60000 });
  await Sync.settled();
  assert.strictEqual(Sync.loadState().pending, true);
  assert.strictEqual(Practice.load().days["2026-10-21"].evening, 1);
  assert.strictEqual(Sync.currentStore().days["2026-10-21"].evening, 1, "an offline sit is already in the merged view");
  assert.strictEqual(Practice.summarize(Sync.currentStore(), when).streaks.perfect.current, 2);
  use(ipad);
  assert.strictEqual(Sync.currentStore().days["2026-10-21"].evening || 0, 0);

  net.setOffline(false);
  use(phone);
  await Sync.sync();
  assert.strictEqual(Sync.loadState().pending, false);
  use(ipad);
  await Sync.sync();
  shared = Practice.summarize(Sync.currentStore(), when);
  assert.strictEqual(shared.streaks.perfect.current, 2);
  assert.strictEqual(shared.totals.sits, 9);
  await Sync.sync();
  assert.strictEqual(Practice.summarize(Sync.currentStore(), when).totals.sits, 9);

  const practiceKey = linked.practiceKey;
  net.seen.forEach((entry) => {
    assert.strictEqual(entry.path.includes(practiceKey), false);
    assert.strictEqual(entry.body.includes(practiceKey), false);
    if (!entry.body) return;
    const parsed = JSON.parse(entry.body);
    assert.strictEqual(parsed.days, undefined);
    assert.strictEqual(parsed.name, undefined);
    assert.strictEqual(parsed.practiceKey, undefined);
    assert.ok(parsed.iv && parsed.ct);
  });
  const material = await Sync.derive(practiceKey);
  assert.ok(net.seen.some((entry) => entry.path.includes("/api/practice/" + material.lookupId + "/")));

  use(ipad);
  const ipadSits = Practice.load().totals.sits;
  await Sync.forget();
  assert.strictEqual(Sync.linked(), false);
  assert.strictEqual(Practice.load().totals.sits, ipadSits, "forgetting the key keeps the local sits");
  use(phone);
  const phoneSits = Practice.load().totals.sits;
  await Sync.sync();
  assert.strictEqual(Sync.linked(), false, "the other device learns the key is gone");
  assert.strictEqual(Practice.load().totals.sits, phoneSits);

  const tablet = memory();
  const laptop = memory();
  use(tablet);
  const made = Sync.linkNew({ name: "Tablet" });
  await Sync.sync();
  Practice.commit({ date: "2026-10-22", theme: "morning", ms: 60000 });
  await Sync.settled();
  use(laptop);
  Sync.join(made.practiceKey, { name: "Laptop" });
  await Sync.sync();
  Practice.commit({ date: "2026-10-22", theme: "evening", ms: 60000 });
  await Sync.settled();
  use(tablet);
  await Sync.sync();
  assert.strictEqual(Practice.summarize(Sync.currentStore(), when).streaks.perfect.current, 1);
  const removed = Sync.devices().find((device) => device.name === "Laptop");
  assert.ok(removed);
  await Sync.removeDevice(removed.id);
  assert.strictEqual(Sync.devices().some((device) => device.name === "Laptop"), false);
  assert.strictEqual(Sync.currentStore().days["2026-10-22"].evening || 0, 0);
  assert.strictEqual(Practice.load().days["2026-10-22"].morning, 1);
  use(laptop);
  const laptopSits = Practice.load().totals.sits;
  await Sync.sync();
  assert.strictEqual(Sync.linked(), false, "a removed device drops the key on its next sync");
  assert.strictEqual(Practice.load().totals.sits, laptopSits);
  assert.strictEqual(Practice.load().days["2026-10-22"].evening, 1);

  use(memory());
  const solo = Sync.linkNew({ name: "Computer" });
  await Sync.sync();
  Practice.commit({ date: "2026-10-22", theme: "evening", ms: 60000 });
  await Sync.settled();
  await Sync.unlink();
  assert.strictEqual(Sync.linked(), false);
  assert.strictEqual(Sync.ruleLine(), Practice.RULE);
  assert.strictEqual(Practice.load().days["2026-10-22"].evening, 1);

  const desk = memory();
  const pocket = memory();
  use(desk);
  const named = Sync.linkNew({ name: "Desk" });
  await Sync.sync();
  use(pocket);
  Sync.join(named.practiceKey, { name: "  Pocket\nphone  " });
  await Sync.sync();
  assert.strictEqual(Sync.loadState().name, "Pocket phone");
  use(desk);
  await Sync.sync();
  const pocketRow = Sync.devices().find((device) => device.name === "Pocket phone");
  assert.ok(pocketRow && pocketRow.self === false);
  const messy = "  " + "Night\u0000 table ".repeat(8);
  assert.strictEqual(Sync.rename(pocketRow.id, messy).length <= Sync.NAME_MAX, true);
  assert.strictEqual(Sync.rename(pocketRow.id, messy), "Night table Night table");
  assert.strictEqual(Sync.loadState().name, "Desk", "renaming another device leaves this one");
  await Sync.sync();
  use(pocket);
  await Sync.sync();
  assert.strictEqual(Sync.loadState().name, "Night table Night table");
  assert.strictEqual(Sync.devices().find((device) => device.self).name, "Night table Night table");
  use(desk);
  await Sync.sync();
  assert.strictEqual(Sync.devices().some((device) => device.name === "Night table Night table"), true);
  Sync.rename(pocketRow.id, "   ");
  await Sync.sync();
  use(pocket);
  await Sync.sync();
  assert.strictEqual(Sync.loadState().name, "");
  assert.strictEqual(Sync.devices().find((device) => device.self).name, "");

  const pixels = Sync.qrPixels(Sync.linkFor(named.practiceKey), 8);
  assert.ok(pixels && pixels.width === pixels.height);
  assert.strictEqual(pixels.quiet, 4);
  const quietPx = pixels.quiet * pixels.scale;
  const bgAt = (x, y) => {
    const o = (y * pixels.width + x) * 4;
    return [pixels.data[o], pixels.data[o + 1], pixels.data[o + 2]];
  };
  assert.deepStrictEqual(bgAt(2, 2), [26, 21, 48]);
  assert.deepStrictEqual(bgAt(pixels.width - 3, pixels.height - 3), [26, 21, 48]);
  let gold = 0;
  for (let y = quietPx; y < pixels.height - quietPx && gold === 0; y += 1) {
    for (let x = quietPx; x < pixels.width - quietPx; x += 1) {
      const px = bgAt(x, y);
      if (px[0] === 230 && px[1] === 211 && px[2] === 164) { gold += 1; break; }
    }
  }
  assert.ok(gold > 0, "modules are muted gold");
  const channel = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = (rgb) => 0.2126 * channel(rgb[0] / 255) + 0.7152 * channel(rgb[1] / 255) + 0.0722 * channel(rgb[2] / 255);
  const light = lum([230, 211, 164]);
  const dark = lum([26, 21, 48]);
  const contrast = (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
  assert.ok(contrast >= 4, "the code keeps enough contrast to scan");
  const jsQR = require("./vendor/jsQR.js");
  const found = jsQR(pixels.data, pixels.width, pixels.height);
  assert.ok(found, "the quiet gold code decodes");
  assert.strictEqual(found.data, Sync.linkFor(named.practiceKey));
  for (let n = 0; n < 40; n += 1) {
    use(memory());
    const fresh = Sync.linkNew({ name: "Scan" });
    const text = Sync.linkFor(fresh.practiceKey);
    const again = Sync.qrPixels(text, 8);
    const decoded = jsQR(again.data, again.width, again.height);
    assert.ok(decoded, "the quiet gold code decodes a fresh key");
    assert.strictEqual(decoded.data, text);
  }
  use(desk);

  const page = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const loader = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const worker = fs.readFileSync(path.join(__dirname, "../deploy/cloudflare/worker.js"), "utf8");
  const sw = fs.readFileSync(path.join(__dirname, "sw.js"), "utf8");
  const web = fs.readFileSync(path.join(__dirname, "web.js"), "utf8");
  assert.ok(page.includes("Link my devices"));
  assert.ok(page.includes("Unlink this device"));
  assert.ok(page.includes("Remove a device"));
  assert.ok(page.includes("Forget this practice key everywhere"));
  assert.ok(page.includes('id="practice-link"'));
  assert.ok(page.includes('id="practice-link-qr"'));
  assert.ok(page.includes('id="practice-link-qr-show"'));
  assert.ok(page.includes("Show the code"));
  assert.strictEqual(page.includes('id="practice-device-name"'), false);
  assert.ok(fs.readFileSync(path.join(__dirname, "sync.js"), "utf8").includes('fill", "#e6d3a4"'));
  assert.ok(fs.readFileSync(path.join(__dirname, "sync.js"), "utf8").includes('fill", "#1a1530"'));
  assert.ok(loader.includes('src="qrcode.js"'));
  assert.ok(loader.includes('src="browser.js"'));
  assert.ok(loader.includes('src="sync.js"'));
  assert.ok(page.includes('id="safari-link"'));
  assert.ok(page.includes("Open in Safari"));
  assert.ok(page.includes("Link in this browser anyway"));
  assert.ok(page.includes("Paste it into Safari."));
  assert.strictEqual(/window\.confirm\(/.test(fs.readFileSync(path.join(__dirname, "sync.js"), "utf8")), false);
  assert.ok(fs.readFileSync(path.join(__dirname, "sync.js"), "utf8").includes("data-remove"));
  assert.ok(sw.includes('url.pathname.startsWith("/api/")'));
  assert.ok(web.includes('!url.startsWith("/api/")'));
  assert.ok(worker.includes('url.pathname.startsWith("/api/practice/")'));
  assert.ok(worker.includes("practiceRoute"));
  assert.strictEqual(/console\.(log|info|debug|warn|error)/.test(fs.readFileSync(path.join(__dirname, "../deploy/cloudflare/practice.js"), "utf8")), false);

  // Settings travel too: the newer choice wins on every linked device.
  const Settings = require("./settings.js");
  const laptopStore = memory();
  const phoneStore = memory();
  use(laptopStore);
  const photo = "data:image/jpeg;base64," + "A".repeat(120000);
  Settings.set("altar.photos", [photo, photo]);
  Settings.set("profile.name", "Stephen");
  Settings.set("reminders", { id: "11111111-1111-4111-8111-111111111111", morning: { on: true, mode: "clock", time: "05:30" } });
  Settings.set("glow.levelDark", 60);
  Settings.set("motion.inner", 2);
  Settings.set("motion.outer", 1);
  Settings.set("sit.fixed", true);
  const linkedLaptop = Sync.linkNew({ name: "March On" });
  await Sync.sync();
  use(phoneStore);
  Settings.set("glow.levelDark", 120);
  Sync.join(linkedLaptop.practiceKey, { name: "Pixel" });
  await Sync.sync();
  assert.strictEqual(Settings.get("altar.photos").length, 2, "altar photos reach the phone");
  assert.strictEqual(Settings.get("profile.name"), "Stephen");
  assert.strictEqual(Settings.get("reminders").morning.time, "05:30", "reminder times reach the phone");
  assert.strictEqual(Settings.get("reminders").id, undefined, "the laptop's reminder id stays on the laptop");
  assert.strictEqual(Settings.get("glow.levelDark"), 120, "brightness stays per device");
  assert.strictEqual(Settings.get("motion.inner"), 2, "inner petal level reaches the phone");
  assert.strictEqual(Settings.get("motion.outer"), 1, "outer petal level reaches the phone");
  assert.strictEqual(Settings.get("sit.fixed"), true, "the fixed yantra choice reaches the phone");
  await new Promise((done) => setTimeout(done, 5));
  Settings.set("profile.name", "Stephen F");
  Settings.set("motion.inner", 3);
  await Sync.sync();
  use(laptopStore);
  await Sync.sync();
  assert.strictEqual(Settings.get("profile.name"), "Stephen F", "a newer change on the phone reaches the laptop");
  assert.strictEqual(Settings.get("motion.inner"), 3, "a newer petal level reaches the laptop");
  assert.strictEqual(Settings.get("motion.outer"), 1);
  assert.strictEqual(Settings.get("reminders").id, "11111111-1111-4111-8111-111111111111");
  assert.strictEqual(Settings.get("altar.photos").length, 2);

  const mac = uaNavigator("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15", "MacIntel", 0);
  const ipadOs = uaNavigator("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15", "MacIntel", 5);
  const pixel = uaNavigator("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36", "Linux armv8l", 5);
  setNav(mac);
  use(memory());
  Sync.linkNew();
  assert.strictEqual(Sync.loadState().name, "Mac");
  setNav(ipadOs);
  use(memory());
  const madeIpad = Sync.linkNew();
  assert.strictEqual(Sync.loadState().name, "iPad", "iPadOS is not named Mac");
  await Sync.sync();
  setNav(pixel);
  const pixelStore = memory();
  const linuxStore = memory();
  use(pixelStore);
  Sync.join(madeIpad.practiceKey);
  assert.strictEqual(Sync.loadState().name, "Android phone");
  await Sync.sync();
  setNav(uaNavigator("Mozilla/5.0 (X11; Linux x86_64; rv:129.0) Gecko/20100101 Firefox/129.0", "Linux x86_64", 0));
  use(linuxStore);
  Sync.join(madeIpad.practiceKey);
  assert.strictEqual(Sync.loadState().name, "Linux computer");
  await Sync.sync();
  use(pixelStore);
  await Sync.sync();
  const three = Sync.devices().map((device) => device.name).sort();
  assert.deepStrictEqual(three, ["Android phone", "Linux computer", "iPad"]);
  const linuxRow = Sync.devices().find((device) => device.name === "Linux computer");
  assert.ok(linuxRow && linuxRow.self === false);
  const savedBlob = snapshotBlob(linuxRow.id);
  assert.ok(savedBlob, "the third device has a server record");
  const removedThird = await Sync.removeDevice(linuxRow.id);
  await Sync.settled();
  assert.strictEqual(removedThird.ok, true);
  assert.strictEqual(Sync.devices().some((device) => device.id === linuxRow.id), false);
  assert.strictEqual(Sync.devices().length, 2);
  const deletesBefore = net.seen.filter((entry) => entry.method === "DELETE" && entry.path.endsWith("/" + linuxRow.id)).length;
  net.revive(linuxRow.id, savedBlob);
  await Sync.sync();
  assert.strictEqual(Sync.devices().some((device) => device.id === linuxRow.id), false, "a rewritten blob does not bring the device back");
  const deletesAfter = net.seen.filter((entry) => entry.method === "DELETE" && entry.path.endsWith("/" + linuxRow.id)).length;
  assert.ok(deletesAfter > deletesBefore, "a returned device is removed again");
  use(memory());
  setNav(ipadOs);
  Sync.join(madeIpad.practiceKey);
  await Sync.sync();
  assert.strictEqual(Sync.devices().some((device) => device.name === "Linux computer"), false, "another device learns the removal");
  use(linuxStore);
  await Sync.sync();
  assert.strictEqual(Sync.linked(), false, "the removed device drops the key");
  resetNav();

  const Listening = require("./listening.js");
  const ear = memory();
  const pod = memory();
  use(ear);
  const madeListen = Sync.linkNew({ name: "Ear" });
  await Sync.sync();
  const practiceBefore = Practice.load().totals.ms;
  Listening.commit({ kind: "album", parts: { samurai: 2 * 60000 }, lastAt: Date.parse("2026-10-28T21:00:00") });
  await Sync.settled();
  assert.strictEqual(Practice.load().totals.ms, practiceBefore, "album time stays out of the formal total");
  use(pod);
  Sync.join(madeListen.practiceKey, { name: "Pod" });
  await Sync.sync();
  Listening.commit({
    kind: "talk",
    parts: { "/talks/dharma/balance.mp3": 3 * 60000 },
    lastAt: Date.parse("2026-10-29T21:00:00"),
  });
  await Sync.settled();
  use(ear);
  await Sync.sync();
  const sharedListen = Listening.loadView();
  assert.strictEqual(sharedListen.totals.ms, 5 * 60000);
  assert.strictEqual(sharedListen.albums.samurai.ms, 2 * 60000);
  assert.strictEqual(sharedListen.talks["/talks/dharma/balance.mp3"].ms, 3 * 60000);
  assert.strictEqual(Practice.summary().totals.ms, practiceBefore);
  assert.strictEqual(Listening.load().talks["/talks/dharma/balance.mp3"], undefined, "the other device's talk stays out of the local log");
  const lastPut = net.seen.filter((entry) => entry.method === "PUT").pop();
  const body = JSON.parse(lastPut.body);
  assert.strictEqual(body.days, undefined);
  assert.strictEqual(body.listening, undefined);
  assert.strictEqual(body.albums, undefined);
  assert.ok(body.iv && body.ct);
  const materialListen = await Sync.derive(madeListen.practiceKey);
  const own = net.blobs.get(materialListen.lookupId + "/" + Sync.loadState().deviceId);
  const plainListen = await Sync.decrypt(materialListen.aesKey, own, Sync.loadState().deviceId);
  assert.ok(plainListen.days);
  assert.ok(plainListen.listening);
  assert.strictEqual(plainListen.listening.albums.samurai.ms, 2 * 60000);
  assert.strictEqual(plainListen.totals, undefined);

  console.log("sync.test.js ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
