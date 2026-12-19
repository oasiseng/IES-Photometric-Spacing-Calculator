'use strict';
// Displayed-decision tests for ies-spacing-calculator.html (needs jsdom: `npm install`).
// The page runs unmodified; files go through its own <input type=file> path,
// and the CSV text is captured from its own exportCSV().
//
//   [control]    behaviour that was already correct at 065f62c and must stay so
//   [regression] a Review 16 finding; fails on 065f62c, passes on v2.2
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, sleep } = require('./lib/dom');
const { CALC_HTML } = require('./lib/extract-engine');
const { buildIES, constantIES, planeIES, range } = require('./lib/fixtures');
const { closedFormGrid, largestSpacingMeetingTargets } = require('./lib/oracle');

// Page defaults at load: MH 25 ft, target 0.6 fc, Avg/Min 4.0, road 24 ft,
// offset 2 ft, spacing 60-220 ft in 10 ft steps, single side, LLF 0.85.
const DEFAULTS = { mH: 25, rW: 24, off: 2, llf: 0.85, tFc: 0.6, tUni: 4.0, minS: 60, maxS: 220, arr: 'single' };

function state(page) {
  const d = page.document, clean = e => e.textContent.replace(/\s+/g, ' ').trim();
  const cards = [...d.querySelectorAll('#summaryCards .summary-card')].map(c => ({ cls: c.className, text: clean(c) }));
  const rows = [...d.querySelectorAll('#resultsBody tr')].map(r => ({ rec: r.classList.contains('recommended'), cells: [...r.children].map(clean) }));
  const svgTexts = [...d.querySelectorAll('#sideProfileWrap svg text')].map(clean);
  return {
    visible: d.getElementById('results').classList.contains('visible'),
    cards, rows, svgTexts,
    headline: cards[0] ? cards[0].text : '',
    badge: svgTexts.find(t => /COMPLIANT|TARGETS|QUALIFIED|REVIEW/.test(t)) || '',
    heatmapHeading: clean(d.querySelector('.visual-panel h3')),
    fileName: clean(d.getElementById('fileName')),
  };
}

async function run(iesText, { inputs = {}, arrangement } = {}) {
  const page = loadPage(CALC_HTML);
  await page.upload(iesText);
  for (const [id, v] of Object.entries(inputs)) await page.set(id, v, 0);
  if (arrangement) page.document.querySelector(`.arr-btn[data-arr="${arrangement}"]`).click();
  const btn = page.document.getElementById('calcBtn');
  if (!btn.disabled) btn.click();
  await sleep(60);
  return page;
}

function csvOf(page) {
  page.rec.csv.length = 0;
  page.window.exportCSV();
  return page.rec.csv[0] || '';
}

// Any positive indication a reader could take as "this spacing is acceptable".
function positiveSignals(s, csv) {
  const out = [];
  if (/✓/.test(s.badge) || /COMPLIANT$/.test(s.badge)) out.push(`side-profile badge "${s.badge}"`);
  if (/Recommended/i.test(s.heatmapHeading)) out.push(`heatmap heading "${s.heatmapHeading}"`);
  if (s.rows.some(r => r.rec)) out.push('a starred/recommended table row');
  if (/Max Recommended Spacing/.test(s.headline)) out.push('headline "Max Recommended Spacing"');
  const yes = csv.split('\n').filter(l => /,YES$/.test(l));
  if (yes.length) out.push(`CSV Recommended=YES on "${yes[0]}"`);
  return out;
}

describe('calculator: displayed decision', () => {
  test('[control] supported constant-intensity file: the recommended spacing is the largest one meeting both targets', async () => {
    const page = await run(constantIES(10000));
    const s = state(page);
    // Independent closed-form scan of the same layout and thresholds -> 140 ft.
    const expected = largestSpacingMeetingTargets(10000, DEFAULTS);
    assert.equal(expected, 140);
    assert.ok(s.visible);
    assert.match(s.headline, /^Max Recommended Spacing 140 ft/);
    assert.deepEqual(s.rows.filter(r => r.rec).map(r => r.cells[0]), ['140 ft ★']);
    const g = closedFormGrid(10000, 25, 140, 24, 2, 0.85, 'single');
    const row = s.rows.find(r => r.cells[0].startsWith('140 ft'));
    assert.equal(row.cells[1], g.avg.toFixed(2));                 // 3.66 fc
    assert.equal(row.cells[2], g.min.toFixed(2));                 // 0.94 fc
    assert.equal(row.cells[4], g.ratio.toFixed(1) + ':1');        // 3.9:1
    const csv = csvOf(page);
    assert.deepEqual(csv.split('\n').filter(l => /,YES$/.test(l)).map(l => l.split(',')[0]), ['140']);
    assert.deepEqual(page.rec.errors, [], 'the page raised script errors');
    page.close();
  });

  test('[regression F4] when no spacing meets both targets, nothing on screen or in the CSV says otherwise', async () => {
    // Constant 300 cd: the closed form gives Eavg = 0.256 fc at the tightest spacing
    // (60 ft) against a 0.6 fc target, so no spacing can pass. Uniformity there is 1.7:1.
    const page = await run(constantIES(300));
    assert.equal(largestSpacingMeetingTargets(300, DEFAULTS), null);
    const tight = closedFormGrid(300, 25, 60, 24, 2, 0.85, 'single');
    assert.ok(tight.avg < 0.6 && tight.ratio <= 4.0, 'fixture must fail on Eavg while meeting uniformity');
    const s = state(page);
    assert.ok(s.visible);
    assert.ok(s.rows.every(r => /FAIL/.test(r.cells[7])), 'every analysed spacing is a FAIL');
    // 065f62c: badge "✓ COMPLIANT", heading "(Recommended Spacing)", CSV "60,…,FAIL,YES".
    assert.deepEqual(positiveSignals(s, csvOf(page)), []);
    page.close();
  });

  test('[regression F4] same when the failure is uniformity (narrow beam, Emin = 0)', async () => {
    const va = range(0, 90, 10);
    const beam = buildIES({ va, ha: [0], cd: [va.map(v => (v <= 20 ? 10000 : 0))] });
    const page = await run(beam);
    const s = state(page);
    assert.ok(s.rows.every(r => /FAIL/.test(r.cells[7])));
    assert.deepEqual(positiveSignals(s, csvOf(page)), []);      // 065f62c: CSV "60,…,FAIL,YES"
    page.close();
  });

  test('[regression F5] staggered layout: poles per mile counts both rows', async () => {
    const single = await run(constantIES(10000), { inputs: { minSpacing: 100, maxSpacing: 100 }, arrangement: 'single' });
    const stag = await run(constantIES(10000), { inputs: { minSpacing: 100, maxSpacing: 100 }, arrangement: 'staggered' });
    const a = state(single).rows[0].cells, b = state(stag).rows[0].cells;
    // The model has two rows of luminaires: Eavg doubles for an axially symmetric source…
    assert.ok(Math.abs(parseFloat(b[1]) / parseFloat(a[1]) - 2) < 0.01, `Eavg ${a[1]} -> ${b[1]}`);
    // …so the pole count per mile must double too: 5280/100 = 52.8 per row -> 53 and 106.
    assert.equal(a[6], '53');
    assert.equal(b[6], '106');                                  // 065f62c: 53
    assert.match(csvOf(stag).split('\n').find(l => /^100,/.test(l)), /,106,/);
    single.close(); stag.close();
  });

  test('[regression F1/F3] unsupported photometric input produces no result at all', async () => {
    const cases = {
      'no data below horizontal (va 90-180)': constantIES(10000, { va: range(90, 180, 10) }),
      'vertical angles stop at 60°': constantIES(10000, { va: range(0, 60, 10) }),
      'horizontal set 90-270': planeIES([90, 180, 270], [10000, 0, 10000]),
      'Type B photometry': constantIES(10000, { photoType: 2, va: range(-90, 90, 30), ha: range(-90, 90, 30) }),
    };
    for (const [name, text] of Object.entries(cases)) {
      const page = await run(text);
      const s = state(page);
      // 065f62c: every one of these shows "Max Recommended Spacing 140 ft" and "✓ COMPLIANT".
      assert.equal(s.visible, false, `${name}: results are shown`);
      assert.ok(page.rec.alerts.length >= 1, `${name}: no error was raised`);
      page.close();
    }
  });

  test('[regression F3] a file factor that is declared but not applied never yields an unqualified pass', async () => {
    const page = await run(constantIES(10000, { ballastFactor: 0.5 }));
    const s = state(page), csv = csvOf(page);
    assert.ok(s.visible);
    // 065f62c: "Max Recommended Spacing", "✓ COMPLIANT", "✓ PASS", and a CSV with no mention of the factor.
    assert.match(s.headline, /QUALIFIED/);
    assert.doesNotMatch(s.badge, /✓/);
    assert.ok(s.rows.every(r => !/^✓ PASS$/.test(r.cells[7])), 'a table row shows an unqualified PASS');
    assert.match(csv, /ballast factor 0\.50/i);
    assert.ok(!csv.split('\n').some(l => /,PASS,/.test(l)), 'the CSV carries an unqualified PASS');
    page.close();
  });

  test('[regression F2] results are withheld while an input is invalid, and return when it is valid again', async () => {
    const page = await run(constantIES(10000));
    assert.ok(state(page).visible);
    await page.set('roadWidth', '');                             // live recalculation path
    assert.equal(state(page).visible, false, 'stale results remain on screen');   // 065f62c: still "140 ft"
    await page.set('roadWidth', '24');
    const s = state(page);
    assert.ok(s.visible);
    assert.match(s.headline, /140 ft/);
    page.close();
  });

  test('[control] a rejected re-upload leaves the previous file name and its results together', async () => {
    const page = await run(constantIES(10000));
    await page.upload('IESNA:LM-63-2002\nTILT=NONE\n1 -1 1 5 1 1 1 0 0 0\n1 1 100\n0 30 60 90\n', 'broken.ies');
    const s = state(page);
    assert.ok(page.rec.alerts.some(a => /Error parsing IES/.test(a)));
    assert.match(s.fileName, /synthetic\.ies/);                  // still the file the results came from
    assert.match(s.headline, /140 ft/);
    page.close();
  });
});
