/* The streak calendar. Days come from the merged practice view, so a sit
 * on a linked device is already in the picture. The week, month, or year
 * choice stays on this device.
 */
(function (root) {
  const SPANS = ["week", "month", "year"];

  function spanOf(value) {
    return SPANS.indexOf(value) >= 0 ? value : "month";
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function iso(y, m, d) {
    return y + "-" + pad(m) + "-" + pad(d);
  }

  function parts(date) {
    const p = String(date || "").split("-").map(Number);
    if (p.length !== 3 || p.some((n) => !Number.isFinite(n))) return null;
    return { y: p[0], m: p[1], d: p[2] };
  }

  function addDays(date, n) {
    const p = parts(date);
    if (!p) return "";
    const next = new Date(p.y, p.m - 1, p.d + n);
    return iso(next.getFullYear(), next.getMonth() + 1, next.getDate());
  }

  function formal(days, date) {
    const src = days && days[date];
    if (!src || typeof src !== "object") return false;
    return (Number(src.morning) || 0) > 0 || (Number(src.evening) || 0) > 0;
  }

  /* The unbroken run that the streak number is counting. Today if it has a
     sit, otherwise yesterday. Older separate runs do not glow. */
  function runOf(days, today) {
    const set = {};
    let cursor = formal(days, today) ? today : addDays(today, -1);
    if (!cursor || !formal(days, cursor)) return set;
    while (cursor && formal(days, cursor)) {
      set[cursor] = true;
      cursor = addDays(cursor, -1);
    }
    return set;
  }

  function cell(days, run, today, date) {
    const sat = formal(days, date);
    return {
      date: date,
      formal: sat,
      run: !!run[date],
      today: date === today,
      link: sat && formal(days, addDays(date, -1)),
    };
  }

  function weekStart(date) {
    const p = parts(date);
    if (!p) return date;
    const js = new Date(p.y, p.m - 1, p.d);
    return addDays(date, -js.getDay());
  }

  function clampAnchor(span, anchor, today) {
    const day = parts(anchor) ? anchor : today;
    if (span === "year") {
      const y = parts(day).y;
      const cap = parts(today).y;
      return iso(Math.min(y, cap), 1, 1);
    }
    if (span === "month") {
      const p = parts(day);
      const t = parts(today);
      if (p.y > t.y || (p.y === t.y && p.m > t.m)) return iso(t.y, t.m, 1);
      return iso(p.y, p.m, 1);
    }
    const start = weekStart(day);
    const cap = weekStart(today);
    return start > cap ? cap : start;
  }

  function weekView(days, anchor, today) {
    const run = runOf(days, today);
    const start = clampAnchor("week", anchor, today);
    const cells = [];
    for (let i = 0; i < 7; i += 1) cells.push(cell(days, run, today, addDays(start, i)));
    return { span: "week", anchor: start, cells: cells };
  }

  function monthView(days, anchor, today) {
    const run = runOf(days, today);
    const held = clampAnchor("month", anchor, today);
    const p = parts(held);
    const first = new Date(p.y, p.m - 1, 1);
    const count = new Date(p.y, p.m, 0).getDate();
    const cells = [];
    for (let i = 0; i < first.getDay(); i += 1) cells.push({ empty: true });
    for (let d = 1; d <= count; d += 1) cells.push(cell(days, run, today, iso(p.y, p.m, d)));
    return { span: "month", anchor: held, year: p.y, month: p.m, cells: cells };
  }

  function yearView(days, anchor, today) {
    const held = clampAnchor("year", anchor, today);
    const year = parts(held).y;
    const months = [];
    for (let m = 1; m <= 12; m += 1) months.push(monthView(days, iso(year, m, 1), today));
    return { span: "year", anchor: iso(year, 1, 1), year: year, months: months };
  }

  function view(span, anchor, days, today) {
    const kind = spanOf(span);
    const book = days && typeof days === "object" ? days : {};
    const day = parts(today) ? today : anchor;
    if (kind === "week") return weekView(book, anchor || day, day);
    if (kind === "year") return yearView(book, anchor || day, day);
    return monthView(book, anchor || day, day);
  }

  function page(span, anchor, by, today) {
    const kind = spanOf(span);
    const dir = by < 0 ? -1 : 1;
    const start = clampAnchor(kind, anchor || today, today);
    if (kind === "week") return clampAnchor("week", addDays(start, dir * 7), today);
    if (kind === "year") return clampAnchor("year", iso(parts(start).y + dir, 1, 1), today);
    const p = parts(start);
    const next = new Date(p.y, p.m - 1 + dir, 1);
    return clampAnchor("month", iso(next.getFullYear(), next.getMonth() + 1, 1), today);
  }

  const api = {
    SPANS: SPANS,
    spanOf: spanOf,
    addDays: addDays,
    runOf: runOf,
    view: view,
    page: page,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.YantraStreakCal = api;
})(typeof window !== "undefined" ? window : globalThis);
