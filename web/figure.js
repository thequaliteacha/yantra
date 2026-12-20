/* How a sit draws the yantra.
   Each song usually blossoms from the bindu to the full figure. Fixed size
   holds that full figure instead. The breath and the swell stay off while
   it is fixed, so the figure rests. A fixed figure also sits up in the
   clear band above the song title and the sitting controls.
   A mid-sit change eases to the new figure so the eyes are not jumped. */
(function (root) {
  // Time constant for a mid-sit change. About a second and a half to settle.
  const EASE_S = 0.55;
  // The sit figure's radius as a fraction of the short side of the screen.
  const SIT_RADIUS = 0.155;
  // The earth square's outer gate, in radii from the bindu.
  const GATE_REACH = 2.45;

  function clamp01(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.max(0, Math.min(1, number));
  }

  function revealOf(series) {
    const live = series || {};
    const lengths = live.lengths || [];
    const index = Math.max(0, Math.min(lengths.length - 1, live.index || 0));
    const length = live.length > 1 ? live.length : (lengths[index] || 0);
    if (length < 1) return 0;
    return clamp01((live.position || 0) / length);
  }

  function stageReveal(portion) {
    const p = clamp01(portion);
    if (p <= 1 / 3) return 0.045 + (p * 3) * 0.555;
    if (p <= 2 / 3) return 0.6 + ((p - 1 / 3) * 3) * 0.18;
    return 0.78 + ((p - 2 / 3) * 3) * 0.22;
  }

  /* Growing follows the song. Fixed holds the whole figure. */
  function targetReveal(portion, fixed) {
    if (fixed) return 1;
    return stageReveal(portion);
  }

  function sitRadius(width, height) {
    const w = Number(width) || 0;
    const h = Number(height) || 0;
    return Math.min(w, h) * SIT_RADIUS;
  }

  /* A whole sit figure, placed so its outer gate stays above `floor`
     (the song title and the sitting controls) and inside the screen. */
  function sitFrame(width, height, floor) {
    const w = Number(width) || 0;
    const h = Number(height) || 0;
    const top = Math.max(28, h * 0.05);
    const limit = Number(floor);
    const bottom = Number.isFinite(limit) && limit > top + 80 ? Math.min(h, limit) : h * 0.72;
    const room = Math.max(80, bottom - top);
    const gap = 28;
    const maxR = Math.max(1, room - gap) / (2 * GATE_REACH);
    const side = w > 0 ? (w * 0.92) / (2 * GATE_REACH) : maxR;
    const R = Math.min(Math.min(w, h) * SIT_RADIUS || maxR, maxR, side);
    const used = R * 2 * GATE_REACH;
    const slack = Math.max(0, room - used);
    return { cx: w / 2, cy: top + slack / 2 + used / 2, R: R };
  }

  /* ease asks the shown reveal to travel toward the target. Without it the
     song keeps its usual blossom, including a new song starting over. */
  function stepReveal(state, target, dt, ease) {
    const goal = clamp01(target);
    const held = state && typeof state === "object" ? state : { shown: goal };
    if (held.shown == null || !Number.isFinite(held.shown)) {
      held.shown = goal;
      return goal;
    }
    if (!ease) {
      held.shown = goal;
      return goal;
    }
    const step = Math.min(0.25, Math.max(0, Number(dt) || 0));
    const k = 1 - Math.exp(-step / EASE_S);
    held.shown += (goal - held.shown) * k;
    if (Math.abs(goal - held.shown) < 0.004) held.shown = goal;
    return held.shown;
  }

  function settled(state, target) {
    if (!state || state.shown == null) return true;
    return Math.abs(clamp01(target) - state.shown) < 0.004;
  }

  const api = {
    EASE_S: EASE_S,
    SIT_RADIUS: SIT_RADIUS,
    GATE_REACH: GATE_REACH,
    revealOf: revealOf,
    stageReveal: stageReveal,
    targetReveal: targetReveal,
    sitRadius: sitRadius,
    sitFrame: sitFrame,
    stepReveal: stepReveal,
    settled: settled,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.YantraFigure = api;
})(typeof window !== "undefined" ? window : null);
