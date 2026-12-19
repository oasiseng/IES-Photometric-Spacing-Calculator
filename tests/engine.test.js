'use strict';
// Photometric engine tests (no dependencies: `node --test tests/engine.test.js`).
//
// The engine functions are taken, unmodified, from the inline <script> of
// BOTH single-file tools. Every expected value below is derived
// independently of the repository code, from the inverse-square cosine law
// for a point source over a horizontal plane:
//
//     E = I · cosγ / d²  =  I · h / (dx² + dy² + h²)^1.5
//
// With I in candela and lengths in feet, E is in footcandles (lm/ft²).
// Fixtures are synthetic (constant intensity unless stated); no
// manufacturer data is used.
//
//   [control]    behaviour that was already correct at 065f62c and must stay so
//   [regression] a Review 16 finding; fails on 065f62c, passes on v2.2
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine, engineBlock, CALC_HTML, MEMO_HTML } = require('./lib/extract-engine');
const { buildIES, constantIES, planeIES, range } = require('./lib/fixtures');
const { oracle, closedFormGrid } = require('./lib/oracle');

const I0 = 10000;                                   // cd
const near = (actual, expected, rel = 1e-9, msg = '') => {
  const tol = rel * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= tol, `${msg} expected ${expected}, got ${actual}`);
};
const VA = range(0, 90, 10);

for (const [label, file] of [['calculator', CALC_HTML], ['memo generator', MEMO_HTML]]) {
  describe(`engine in ${label}`, () => {
    const E = loadEngine(file);
    const base = () => E.parseIES(constantIES(I0));   // supported: Type C, va 0-90, one plane, TILT=NONE

    // ---------------------------------------------------------------- controls
    test('[control] point directly below the luminaire: E = I/h²', () => {
      near(E.calcE(base(), 0, 0, 25, 0, 0, 0), 16);            // 10000 / 25²
      near(E.calcE(base(), 0, 0, 30, 0, 0, 0), 10000 / 900);   // 11.111…
    });

    test('[control] off-axis point (3-4-5 triangle): h=30, r=40, d=50 -> 2.400 fc', () => {
      // cosγ = 30/50 = 0.6 ; E = 10000 · 0.6 / 50² = 2.4 ; γ = 53.13°, C = 36.87°
      near(E.calcE(base(), 0, 0, 30, 24, 32, 0), 2.4);
      near(E.calcE(base(), 100, -2, 30, 124, 30, 0), 2.4);     // same geometry, pole not at origin
    });

    test('[control] mounting height: nadir illuminance scales as 1/h²', () => {
      near(E.calcE(base(), 0, 0, 50, 0, 0, 0), 4);             // 10000 / 50²  (one quarter of h=25)
      near(E.calcE(base(), 0, 0, 12.5, 0, 0, 0), 64);
    });

    test('[control] units: cd and feet give footcandles; the LM-63 units-type field does not change E', () => {
      near(E.calcE(E.parseIES(constantIES(I0, { unitsType: 1 })), 0, 0, 25, 0, 0, 0), 16);
      near(E.calcE(E.parseIES(constantIES(I0, { unitsType: 2 })), 0, 0, 25, 0, 0, 0), 16);
    });

    test('[control] candela multiplier is applied (incl. scientific notation)', () => {
      near(E.calcE(E.parseIES(constantIES(I0, { mult: 2 })), 0, 0, 25, 0, 0, 0), 32);
      near(E.calcE(E.parseIES(constantIES(I0, { mult: '5E-1' })), 0, 0, 25, 0, 0, 0), 8);
    });

    test('[control] number of lamps / lumens per lamp do not scale candela', () => {
      const ies = E.parseIES(constantIES(I0, { nLamps: 2, lumensPerLamp: 5000 }));
      near(E.calcE(ies, 0, 0, 25, 0, 0, 0), 16);
      assert.equal(ies.lumens, 10000);                         // display value only
    });

    test('[control] symmetry: 0-90, 0-180 and 0-360 files of the same constant source agree in all four quadrants', () => {
      for (const ha of [range(0, 90, 45), range(0, 180, 45), range(0, 360, 45)]) {
        const ies = E.parseIES(constantIES(I0, { ha }));
        for (const [dx, dy] of [[24, 32], [-24, 32], [-24, -32], [24, -32]]) {
          near(E.calcE(ies, 0, 0, 30, dx, dy, 0), 2.4, 1e-9, `ha ${ha[0]}-${ha[ha.length - 1]} at (${dx},${dy})`);
        }
      }
    });

    test('[control] photometric orientation: C0 = across the road (+Y), C90 = along the road, far-side row turned 180°', () => {
      // I(C0)=10000 cd, I(C180)=0, linear in between -> I(C90)=5000 cd.
      const ies = E.parseIES(planeIES([0, 180], [I0, 0]));
      near(E.calcE(ies, 0, 0, 25, 0, 25, 0), oracle(I0, 25, 0, 25));        // street side, 5.656854 fc
      near(E.calcE(ies, 0, 0, 25, 0, -25, 0), 0);                            // house side
      near(E.calcE(ies, 0, 0, 25, 25, 0, 0), oracle(I0 / 2, 25, 25, 0));    // along the road, 2.828427 fc
      near(E.calcE(ies, 0, 0, 25, -25, 0, 0), oracle(I0 / 2, 25, 25, 0));   // mirrored
      near(E.calcE(ies, 0, 0, 25, 0, -25, 180), oracle(I0, 25, 0, 25));     // opposite row faces the road
    });

    test('[control] endpoints: exact first/last tabulated angles and mid-interval interpolation', () => {
      const ramp = E.parseIES(buildIES({ va: VA, ha: [0, 90, 180], cd: [0, 90, 180].map(() => VA.map(v => v * 100)) }));
      near(E.getCandela(ramp, 0, 0), 0);
      near(E.getCandela(ramp, 90, 0), 9000);       // last vertical sample, not past it
      near(E.getCandela(ramp, 45, 0), 4500);       // halfway between the 40° and 50° samples
      near(E.getCandela(ramp, 45, 180), 4500);     // last horizontal plane
      near(E.getCandela(ramp, 45, 360), 4500);     // 360° is the 0° plane
      near(E.getCandela(ramp, 45, -90), 4500);     // negative angle folds to 90°
    });

    test('[control] absolute photometry: integrated flux of a constant source is 2πI (lower hemisphere) and 4πI (sphere)', () => {
      assert.equal(base().lumens, Math.round(2 * Math.PI * I0));                                   // 62 832 lm
      assert.equal(E.parseIES(constantIES(I0, { va: range(0, 180, 10) })).lumens, Math.round(4 * Math.PI * I0));
      assert.equal(E.parseIES(constantIES(I0, { ha: range(0, 90, 45) })).lumens, Math.round(2 * Math.PI * I0));
      assert.equal(E.parseIES(constantIES(I0, { ha: range(0, 360, 45) })).lumens, Math.round(2 * Math.PI * I0));
    });

    test('[control] light loss factor scales every illuminance linearly and leaves Avg/Min unchanged', () => {
      const a = E.analyzeSpacing(base(), 25, 100, 24, 2, 1.0, 'single');
      const b = E.analyzeSpacing(base(), 25, 100, 24, 2, 0.8, 'single');
      near(b.avg, 0.8 * a.avg); near(b.min, 0.8 * a.min); near(b.max, 0.8 * a.max);
      near(b.avgMinRatio, a.avgMinRatio);
    });

    test('[control] Eavg, Emin, Emax and Avg/Min match the closed form on the documented grid', () => {
      for (const arr of ['single', 'staggered']) {
        const got = E.analyzeSpacing(base(), 25, 100, 24, 2, 1.0, arr);
        const exp = closedFormGrid(I0, 25, 100, 24, 2, 1.0, arr);
        near(got.avg, exp.avg, 1e-9, arr + ' avg'); near(got.min, exp.min, 1e-9, arr + ' min');
        near(got.max, exp.max, 1e-9, arr + ' max'); near(got.avgMinRatio, exp.ratio, 1e-9, arr + ' ratio');
      }
      // Values confirmed separately in Python: single 6.028402 / 2.363728 / 16.122030 fc, ratio 2.550378.
      const s = E.analyzeSpacing(base(), 25, 100, 24, 2, 1.0, 'single');
      near(s.avg, 6.028402, 1e-6); near(s.min, 2.363728, 1e-6); near(s.avgMinRatio, 2.550378, 1e-6);
    });

    test('[control] TILT=INCLUDE with every factor 1.00 parses to the same candela as TILT=NONE', () => {
      const ies = E.parseIES(constantIES(I0, { tilt: 'TILT=INCLUDE', tiltBlock: ['1', '3', '0 45 90', '1 1 1'] }));
      near(E.calcE(ies, 0, 0, 25, 0, 0, 0), 16);
    });

    test('[control] rejected: external tilt file, missing TILT line, truncated candela block', () => {
      assert.throws(() => E.parseIES(constantIES(I0, { tilt: 'TILT=LAMP.TLT' })), /tilt/i);
      assert.throws(() => E.parseIES('IESNA:LM-63-2002\n1 -1 1 2 1 1 1 0 0 0\n1 1 100\n0 90\n0\n1 1\n'), /TILT/);
      const oneMissing = buildIES({ va: VA, ha: [0], cd: [VA.slice(1).map(() => I0)] });
      assert.throws(() => E.parseIES(oneMissing), /Truncated|incomplete/i);
    });

    test('[control] declared-but-unapplied factors are surfaced: ballast factor ≠ 1 and non-unity tilt factors', () => {
      const bf = E.parseIES(constantIES(I0, { ballastFactor: 0.5 }));
      assert.ok(bf.warnings.some(w => /ballast factor/i.test(w)), 'ballast factor warning');
      near(E.calcE(bf, 0, 0, 25, 0, 0, 0), 16);                // observed: NOT applied (see PE REVIEW)
      const ti = E.parseIES(constantIES(I0, { tilt: 'TILT=INCLUDE', tiltBlock: ['1', '3', '0 45 90', '0.5 0.5 0.5'] }));
      assert.ok(ti.warnings.some(w => /TILT=INCLUDE/.test(w) && /not applied/i.test(w)), 'tilt warning');
      near(E.calcE(ti, 0, 0, 25, 0, 0, 0), 16);                // observed: NOT applied (see PE REVIEW)
    });

    test('[control] the synthetic demo file parses and integrates to its stated 14 500 lm', () => {
      const demo = E.parseIES(E.buildDemoIES());
      assert.ok(Math.abs(demo.lumens - 14500) <= 15, `demo lumens ${demo.lumens}`);
      assert.equal(demo.warnings.length, 0, 'unexpected warnings: ' + JSON.stringify(demo.warnings));
    });

    // ------------------------------------------------------------- regressions
    test('[regression F1] a file with no data below horizontal (vertical angles 90-180) is rejected, not computed', () => {
      // No intensity is tabulated for any downward direction, so no pavement
      // illuminance can be derived. 065f62c held the 90° sample and returned 16 fc.
      assert.throws(() => E.parseIES(constantIES(I0, { va: range(90, 180, 10) })), /vertical angles/i);
    });

    test('[regression F1] a file whose vertical angles stop short of 90° (0-60) is rejected', () => {
      assert.throws(() => E.parseIES(constantIES(I0, { va: range(0, 60, 10) })), /vertical angles/i);
      assert.throws(() => E.parseIES(constantIES(I0, { va: range(5, 90, 5) })), /vertical angles/i);
    });

    test('[regression F1] getCandela never extends the edge sample past the tabulated web', () => {
      // Hand-built data (bypasses the parser): samples at 0/30/60° only.
      const cut = { vertAngles: [0, 30, 60], horizAngles: [0], candela: [[I0, I0, I0]] };
      assert.equal(E.getCandela(cut, 75, 0), 0);               // 065f62c: 10000
      assert.equal(E.calcE(cut, 0, 0, 25, 100, 0, 0), 0);      // γ = 75.96°, no data. 065f62c: 0.228269 fc
      near(E.getCandela(cut, 60, 0), I0);                      // the last tabulated angle itself is still valid
      const up = { vertAngles: [90, 135, 180], horizAngles: [0], candela: [[I0, I0, I0]] };
      assert.equal(E.calcE(up, 0, 0, 25, 0, 0, 0), 0);         // 065f62c: 16 fc
      // Horizontal planes tabulated for 90-270 only: nothing is tabulated at C=0.
      const half = { vertAngles: VA, horizAngles: [90, 180, 270], candela: [VA.map(() => I0), VA.map(() => 0), VA.map(() => I0)] };
      assert.equal(E.getCandela(half, 45, 0), 0);              // 065f62c: 10000 (the 90° plane)
    });

    test('[regression F1] unsupported horizontal angle sets (90-270, 0-270) are rejected', () => {
      assert.throws(() => E.parseIES(planeIES([90, 180, 270], [I0, 0, I0])), /horizontal angle set/i);
      assert.throws(() => E.parseIES(planeIES([0, 90, 180, 270], [0, 0, 0, I0])), /horizontal angle set/i);
    });

    test('[regression F3] Type A/B photometry is rejected instead of being computed as Type C', () => {
      const typeB = constantIES(I0, { photoType: 2, va: range(-90, 90, 30), ha: range(-90, 90, 30) });
      assert.throws(() => E.parseIES(typeB), /type/i);
      assert.throws(() => E.parseIES(constantIES(I0, { photoType: 3 })), /type/i);
    });

    test('[regression F3] numeric block must match the header counts exactly (surplus values are not ignored)', () => {
      const surplus = buildIES({ va: VA, ha: [0], cd: [VA.map(() => I0).concat([777, 888])] });
      assert.throws(() => E.parseIES(surplus), /mismatch|extra/i);
      // Header says one horizontal plane but three angles and planes follow:
      // 065f62c read the angles 90 and 180 as candela values.
      const wrongHeader = buildIES({ va: VA, ha: [0, 90, 180], nH: 1, cd: [VA.map(() => I0), VA.map(() => 0), VA.map(() => 0)] });
      assert.throws(() => E.parseIES(wrongHeader), /mismatch|extra/i);
    });

    test('[regression F3] a missing sample is not masked by stray text after the data', () => {
      // One candela value deleted, then a trailing "REV 2": 065f62c used the "2" as the last sample.
      const masked = buildIES({ va: VA, ha: [0], cd: [VA.slice(1).map(() => I0)], trailer: ['REV 2'] });
      assert.throws(() => E.parseIES(masked), /non-numeric|mismatch|truncated/i);
    });

    test('[regression F3] negative candela and non-increasing angles are rejected', () => {
      const neg = buildIES({ va: VA, ha: [0], cd: [VA.map((_, i) => (i === 3 ? -I0 : I0))] });
      assert.throws(() => E.parseIES(neg), /candela/i);
      const nonMono = buildIES({ va: [0, 30, 20, 60, 90], ha: [0], cd: [[1, 2, 3, 4, 5].map(k => k * 1000)] });
      assert.throws(() => E.parseIES(nonMono), /increasing/i);
    });

    test('[regression F3] header field 13 ≠ 1 in a pre-2019 file is surfaced; an LM-63-2019 file-generation-type value is not', () => {
      const old = E.parseIES(constantIES(I0, { versionLine: 'IESNA:LM-63-1995', field13: 0.5 }));
      assert.ok(old.warnings.some(w => /field 13/i.test(w) && /not applied/i.test(w)), '065f62c gave no warning');
      const y2019 = E.parseIES(constantIES(I0, { versionLine: 'IES:LM-63-2019', field13: 1.0001 }));
      assert.equal(y2019.warnings.length, 0, 'unexpected warnings: ' + JSON.stringify(y2019.warnings));
    });

    test('[v2.2 design] warnings are raised only for factors that change the result (unity TILT=INCLUDE raises none)', () => {
      // Not a defect in 065f62c (it warned unconditionally); required in v2.2 because any
      // warning now marks every result as QUALIFIED.
      const ies = E.parseIES(constantIES(I0, { tilt: 'TILT=INCLUDE', tiltBlock: ['1', '3', '0 45 90', '1 1 1'] }));
      assert.equal(ies.warnings.length, 0, 'unexpected warnings: ' + JSON.stringify(ies.warnings));
    });

    test('[regression F5] poles per mile counts both rows of the staggered layout', { skip: !E.polesPerMile && 'polesPerMile() not present in this build (see the UI test for the displayed value)' }, () => {
      // 5280 / 100 = 52.8 per row -> 53 (single side); two rows -> 105.6 -> 106.
      assert.equal(E.polesPerMile(100, 'single'), 53);
      assert.equal(E.polesPerMile(100, 'staggered'), 106);
      assert.equal(E.polesPerMile(150, 'staggered'), 71);
      // The model really has two rows: staggered Eavg is exactly twice single-side for an axially symmetric source.
      const s = E.analyzeSpacing(base(), 25, 100, 24, 2, 1, 'single'), g = E.analyzeSpacing(base(), 25, 100, 24, 2, 1, 'staggered');
      near(g.avg / s.avg, 2, 1e-3);
    });

    test('[regression F2] the content fingerprint changes when the photometric data changes', { skip: !E.iesFingerprint && 'iesFingerprint() not present in this build (see the memo UI test)' }, () => {
      const a = E.parseIES(constantIES(10000, { name: 'same name' })), b = E.parseIES(constantIES(20000, { name: 'same name' }));
      assert.equal(a.name, b.name);
      assert.notEqual(a.fingerprint, b.fingerprint);
      assert.equal(E.parseIES(constantIES(10000, { name: 'same name' })).fingerprint, a.fingerprint);
    });
  });
}

describe('the two embedded engines', () => {
  test('[control] every engine function is code-identical in both files (comments and whitespace aside)', () => {
    const A = loadEngine(CALC_HTML), B = loadEngine(MEMO_HTML);
    const strip = s => s.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').trim();
    for (const f of ['integrateFlux', 'parseIES', 'getCandela', 'calcE', 'analyzeSpacing']) {
      assert.equal(strip(A[f].toString()), strip(B[f].toString()), `${f}() differs between the two files`);
    }
  });

  test('[v2.2 design] the marked ENGINE block is byte-identical in both files', { skip: !engineBlock(CALC_HTML) && 'ENGINE-BEGIN/END markers not present in this build' }, () => {
    assert.ok(engineBlock(MEMO_HTML), 'memo generator has no ENGINE block');
    assert.equal(engineBlock(CALC_HTML), engineBlock(MEMO_HTML));
  });
});
