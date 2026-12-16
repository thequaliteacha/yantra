/* One spacebar for this device.
 *
 * A connected keyboard can pause and resume a formal sit. The same listener
 * is where a Dharma talk can later take the key. The choice stays on this
 * device: a keyboard is hardware, and it is not in the shared settings list.
 * Default is on. The key does nothing unless a sit (or, later, a talk) claims it.
 */
(function (root) {
  const KEY = "yantra.settings.v1";
  const LATCH_MS = 400;
  let held = 0;

  function enabled() {
    const settings = root && root.YantraSettings;
    if (settings && typeof settings.get === "function") return settings.get("spacebar") !== false;
    try {
      const store = root && root.localStorage;
      const raw = JSON.parse(store ? store.getItem(KEY) || "null" : "null");
      const entry = raw && raw.spacebar;
      if (entry && typeof entry === "object" && "value" in entry) return entry.value !== false;
    } catch (e) {}
    return true;
  }

  function setEnabled(on) {
    const value = on !== false;
    const settings = root && root.YantraSettings;
    if (settings && typeof settings.set === "function") {
      settings.set("spacebar", value);
      return value;
    }
    try {
      const store = root && root.localStorage;
      if (!store) return value;
      const raw = JSON.parse(store.getItem(KEY) || "null");
      const book = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
      book.spacebar = { value: value, updatedAt: Date.now() };
      store.setItem(KEY, JSON.stringify(book));
    } catch (e) {}
    return value;
  }

  function field(el) {
    if (!el || !el.tagName) return false;
    const tag = String(el.tagName).toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    if (el.isContentEditable) return true;
    if (el.getAttribute && el.getAttribute("name") === "word") return true;
    return false;
  }

  /* True when this keydown is a spacebar press the page may use. */
  function allow(event) {
    if (!event || event.repeat) return false;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
    if (event.key !== " " && event.key !== "Spacebar" && event.code !== "Space") return false;
    if (field(event.target)) return false;
    if (!enabled()) return false;
    return true;
  }

  /* One physical press can also arrive as a media-key action. The second
     arrival inside the latch does not toggle again. */
  function claim(now) {
    const at = Number.isFinite(Number(now)) ? Number(now) : Date.now();
    if (at - held < LATCH_MS) return false;
    held = at;
    return true;
  }

  function resetClaim() {
    held = 0;
  }

  const api = {
    LATCH_MS: LATCH_MS,
    enabled: enabled,
    setEnabled: setEnabled,
    allow: allow,
    claim: claim,
    resetClaim: resetClaim,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.YantraSpacebar = api;
})(typeof window !== "undefined" ? window : globalThis);
