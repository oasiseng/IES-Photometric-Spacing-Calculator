'use strict';
// Independent expected values. Nothing here uses the code under test.
//
// Point source over a horizontal plane (inverse-square cosine law):
//     E = I · cosγ / d²  =  I · h / (dx² + dy² + h²)^1.5
// I in candela, lengths in feet -> E in footcandles (lm/ft²).
const oracle = (I, h, dx, dy) => I * h / Math.pow(dx * dx + dy * dy + h * h, 1.5);

// The layout both tools document, for a source of constant intensity I:
// one pole-to-pole module of length `sp`, 40 x 11 zone-centre points,
// near-side poles at y = -off, optional opposite row at y = rW + off
// shifted by sp/2, poles summed over the documented adaptive window.
function closedFormGrid(I, mH, sp, rW, off, llf, arr) {
  const nX = 40, nY = 11, nMod = Math.max(3, Math.ceil(12 * mH / sp)), v = [];
  for (let xi = 0; xi < nX; xi++) for (let yi = 0; yi < nY; yi++) {
    const x = (xi + 0.5) * sp / nX, y = (yi + 0.5) * rW / nY;
    let s = 0;
    for (let p = -nMod; p <= nMod + 1; p++) s += oracle(I, mH, x - p * sp, y + off);
    if (arr === 'staggered') for (let p = -nMod - 1; p <= nMod; p++) s += oracle(I, mH, x - (p + 0.5) * sp, y - (rW + off));
    v.push(s * llf);
  }
  const avg = v.reduce((a, b) => a + b, 0) / v.length, min = Math.min(...v), max = Math.max(...v);
  return { avg, min, max, ratio: avg / min };
}

// Largest spacing in [minS, maxS] (10 ft steps) meeting BOTH user thresholds, or null.
function largestSpacingMeetingTargets(I, o) {
  let best = null;
  for (let s = o.minS; s <= o.maxS; s += 10) {
    const g = closedFormGrid(I, o.mH, s, o.rW, o.off, o.llf, o.arr);
    if (g.avg >= o.tFc && g.ratio <= o.tUni) best = s;
  }
  return best;
}

module.exports = { oracle, closedFormGrid, largestSpacingMeetingTargets };
