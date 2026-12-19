'use strict';
// Synthetic LM-63-style fixtures. No manufacturer data. Every candela
// value is chosen so the expected illuminance has a closed form.

const range = (a, b, step) => { const o = []; for (let v = a; v <= b + 1e-9; v += step) o.push(+v.toFixed(6)); return o; };

// Generic builder. `cd` is cd[h][v] (one row per horizontal angle).
function buildIES(o) {
  const va = o.va, ha = o.ha, cd = o.cd;
  const head = [
    o.versionLine === undefined ? 'IESNA:LM-63-2002' : o.versionLine,
    '[TEST] REVIEW16-SYNTHETIC',
    '[TESTLAB] None - synthetic fixture for software review',
    '[MANUFAC] None - synthetic',
    '[LUMINAIRE] ' + (o.name || 'Review16 synthetic constant-intensity source'),
    '[LUMCAT] R16-SYN',
  ].filter(l => l !== null);
  const tilt = o.tilt || 'TILT=NONE';
  const lines = head.concat([tilt]);
  if (o.tiltBlock) lines.push(...o.tiltBlock);
  const f = v => String(v);
  lines.push([
    f(o.nLamps === undefined ? 1 : o.nLamps),
    f(o.lumensPerLamp === undefined ? -1 : o.lumensPerLamp),
    f(o.mult === undefined ? 1 : o.mult),
    f(o.nV === undefined ? va.length : o.nV),
    f(o.nH === undefined ? ha.length : o.nH),
    f(o.photoType === undefined ? 1 : o.photoType),
    f(o.unitsType === undefined ? 1 : o.unitsType),
    '0', '0', '0',
  ].join(' '));
  lines.push([
    f(o.ballastFactor === undefined ? 1 : o.ballastFactor),
    f(o.field13 === undefined ? 1 : o.field13),
    f(o.watts === undefined ? 100 : o.watts),
  ].join(' '));
  lines.push(va.join(' '));
  lines.push(ha.join(' '));
  for (const row of cd) lines.push(row.join(' '));
  if (o.trailer) lines.push(...o.trailer);
  return lines.join('\n') + '\n';
}

// Constant intensity I0 (cd) in every tabulated direction.
function constantIES(I0, o = {}) {
  const va = o.va || range(0, 90, 10);
  const ha = o.ha || [0];
  const cd = ha.map(() => va.map(() => I0));
  return buildIES(Object.assign({}, o, { va, ha, cd }));
}

// Intensity depends only on the horizontal plane: cdByPlane[i] at ha[i].
function planeIES(ha, cdByPlane, o = {}) {
  const va = o.va || range(0, 90, 10);
  const cd = ha.map((_, i) => va.map(() => cdByPlane[i]));
  return buildIES(Object.assign({}, o, { va, ha, cd }));
}

module.exports = { buildIES, constantIES, planeIES, range };
