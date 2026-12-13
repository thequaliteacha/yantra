const assert = require("assert");
const fs = require("fs");
const path = require("path");
const C = require("./streakcal.js");
const S = require("./settings.js");

function day(theme) {
  const row = { ms: 60000, sits: 1, morning: 0, evening: 0 };
  row[theme] = 1;
  return row;
}

assert.strictEqual(C.spanOf("week"), "week");
assert.strictEqual(C.spanOf("nope"), "month");
assert.ok(S.SHARED.indexOf("streak.span") < 0, "the week, month, or year choice stays on this device");
assert.strictEqual(S.get("streak.span", { getItem: () => null }), "month");
assert.strictEqual(S.set("streak.span", "year", mem()), "year");
assert.strictEqual(S.set("streak.span", "decade", mem()), "month");

function mem() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

const days = {};
for (let i = 0; i < 5; i += 1) days[C.addDays("2026-10-18", i)] = day(i % 2 ? "evening" : "morning");
days["2026-10-10"] = day("morning");
const run = C.runOf(days, "2026-10-22");
assert.strictEqual(run["2026-10-22"], true);
assert.strictEqual(run["2026-10-18"], true);
assert.strictEqual(run["2026-10-17"], undefined);
assert.strictEqual(run["2026-10-10"], undefined, "an older run does not glow");

const month = C.view("month", "2026-10-01", days, "2026-10-22");
const marks = month.cells.filter((cell) => cell.formal);
assert.strictEqual(marks.length, 6);
assert.strictEqual(marks.filter((cell) => cell.run).length, 5);
assert.strictEqual(month.cells.find((cell) => cell.date === "2026-10-22").today, true);
assert.strictEqual(month.cells.find((cell) => cell.date === "2026-10-10").run, false);

const week = C.view("week", "2026-10-22", days, "2026-10-22");
assert.strictEqual(week.cells.length, 7);
assert.ok(week.cells.some((cell) => cell.today && cell.run));

const year = C.view("year", "2026-01-01", days, "2026-10-22");
assert.strictEqual(year.months.length, 12);
assert.strictEqual(year.months[9].cells.filter((cell) => cell.run).length, 5);
assert.strictEqual(C.page("month", "2026-10-01", 1, "2026-10-22"), "2026-10-01", "the month does not page into the future");
assert.strictEqual(C.page("month", "2026-10-01", -1, "2026-10-22"), "2026-09-01");
assert.strictEqual(C.page("year", "2026-01-01", 1, "2026-10-22"), "2026-01-01");

const page = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const home = page.slice(page.indexOf('id="home"'), page.indexOf('id="welcome"'));
assert.ok(home.indexOf('id="streak-cal"') < 0, "the front page has no streak calendar");
assert.ok(page.includes('id="menu-streaks"'));
assert.ok(page.includes('id="streak-span"'));
assert.ok(page.includes(">week</button>"));
assert.ok(page.includes(">month</button>"));
assert.ok(page.includes(">year</button>"));
assert.ok(page.includes("streak-glow"));
assert.ok(page.includes("#streak-cal .day.run { animation: none; }"));
assert.strictEqual(page.includes("Open the practice calendar"), false);

console.log("streakcal.test.js ok");
