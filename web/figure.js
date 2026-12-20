/* How a sit draws the yantra.
   Each song usually blossoms from the bindu to the full figure. Fixed size
   holds that full figure instead, at the sit's usual radius. The gentle
   breath and the music swell stay; they are not the song-long growth.
   A mid-sit change eases to the new figure so the eyes are not jumped. */
(function (root) {
  // Time constant for a mid-sit change. About a second and a half to settle.
  const EASE_S = 0.55;
  // The sit figure's radius as a fraction of the short side of the screen.
  const SIT_RADIUS = 0.155;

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
    revealOf: revealOf,
    stageReveal: stageReveal,
    targetReveal: targetReveal,
    sitRadius: sitRadius,
    stepReveal: stepReveal,
    settled: settled,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.YantraFigure = api;
})(typeof window !== "undefined" ? window : null);
