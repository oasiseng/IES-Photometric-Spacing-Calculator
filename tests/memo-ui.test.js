'use strict';
// Displayed-decision tests for "Memo Generator/index.html" (needs jsdom: `npm install`).
// The page runs unmodified; files go through its own <input type=file> path.
// "What the memo says" is the text of the #memo element — the only part of the
// page that is printed (the inputs panel is display:none in the print stylesheet).
//
//   [control]    behaviour that was already correct at 065f62c and must stay so
//   [regression] a Review 16 finding; fails on 065f62c, passes on v2.2
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, sleep } = require('./lib/dom');
const { MEMO_HTML } = require('./lib/extract-engine');
const { constantIES, planeIES, range } = require('./lib/fixtures');
const { closedFormGrid } = require('./lib/oracle');

const BROKEN = 'IESNA:LM-63-2002\nTILT=NONE\n1 -1 1 5 1 1 1 0 0 0\n1 1 100\n0 30 60 90\n';   // truncated
const TILT_05 = { tilt: 'TILT=INCLUDE', tiltBlock: ['1', '3', '0 45 90', '0.5 0.5 0.5'] };

function memo(page) {
  const d = page.document, m = d.getElementById('memo');
  const visible = m.style.display !== 'none';
  return {
    visible,
    printEnabled: !d.getElementById('printBtn').disabled,
    status: page.text('#inputsStatus'),
    text: visible ? m.textContent.replace(/\s+/g, ' ').trim() : '',     // what would be printed
    memoNo: page.text('#memoNo'),
    title: page.text('#docTitle'),
    verdictClass: d.getElementById('verdict').className,
    drop: page.text('#iesDropContent'),
    parseError: d.getElementById('parseError').classList.contains('show') ? page.text('#parseError') : null,
  };
}
async function open(iesText, name) {
  const page = loadPage(MEMO_HTML);
  await page.upload(iesText, name);
  return page;
}
const eavgShown = page => parseFloat(page.text('#resultCard').match(/avg\s*([\d.]+)\s*fc/)[1]);

describe('memo generator: displayed decision', () => {
  test('[control] supported constant-intensity file at the default configuration', async () => {
    // Defaults: 150 ft, 25 ft MH, 24 ft road, 2 ft offset, staggered, LLF 0.80, 0.6 fc, 4.0:1.
    const page = await open(constantIES(10000));
    const m = memo(page);
    const g = closedFormGrid(10000, 25, 150, 24, 2, 0.80, 'staggered');
    assert.ok(g.avg >= 0.6 && g.ratio <= 4.0);
    assert.ok(m.visible && m.printEnabled);
    assert.equal(m.status, 'Live');
    assert.match(m.verdictClass, /\bpass\b/);
    assert.equal(eavgShown(page).toFixed(2), g.avg.toFixed(2));     // 6.44 fc from the closed form
    assert.match(m.text, /meets the user-specified thresholds/);
    assert.deepEqual(page.rec.errors, [], 'the page raised script errors');
    page.close();
  });

  test('[control] thresholds not met -> the memo says so', async () => {
    const page = await open(constantIES(300));                      // Eavg far below 0.6 fc
    const m = memo(page);
    assert.match(m.verdictClass, /\bfail\b/);
    assert.match(m.text, /does not meet one or more user-specified thresholds/);
    page.close();
  });

  test('[regression F2] a rejected file does not leave the previous memo on screen or printable', async () => {
    const page = await open(constantIES(10000));
    assert.ok(memo(page).visible);
    await page.upload(BROKEN, 'broken.ies');
    let m = memo(page);
    assert.ok(m.parseError, 'the parse error is shown');
    // 065f62c: memo still visible ("meets … thresholds"), print enabled, status "Live",
    // upload card still showing the previous luminaire with a tick.
    assert.equal(m.visible, false, 'the previous memo is still displayed');
    assert.equal(m.printEnabled, false, 'the previous memo is still printable');
    assert.notEqual(m.status, 'Live');
    assert.doesNotMatch(m.drop, /Review16 synthetic/);
    // Editing an input afterwards must not resurrect or silently keep it.
    await page.set('spacing', 600);
    m = memo(page);
    assert.equal(m.visible, false);
    assert.equal(m.printEnabled, false);
    assert.notEqual(m.status, 'Live');
    // A supported file brings it back.
    await page.upload(constantIES(10000), 'good.ies');
    m = memo(page);
    assert.ok(m.visible && m.printEnabled);
    assert.match(m.title, /600 ft/);
    page.close();
  });

  test('[regression F2] an out-of-range input withholds the memo instead of leaving the last valid one up', async () => {
    const page = await open(constantIES(10000));
    await page.set('spacing', 65);
    assert.match(memo(page).title, /65 ft/);
    await page.set('spacing', 650);                                 // bounds are 20-600 ft
    let m = memo(page);
    // 065f62c: memo for 65 ft stays up and printable while the field shows 650.
    assert.equal(m.visible, false, 'a memo for a different spacing than the one entered is displayed');
    assert.equal(m.printEnabled, false);
    await page.set('spacing', 200);
    m = memo(page);
    assert.ok(m.visible && m.printEnabled);
    assert.match(m.title, /200 ft/);
    page.close();
  });

  test('[regression F2] printing always reflects the inputs, even inside the 150 ms rebuild debounce', async () => {
    const page = await open(constantIES(10000));
    await page.set('spacing', 200, 0);                              // edit, no wait
    page.document.getElementById('printBtn').click();               // Download / Print PDF
    assert.equal(page.rec.prints.length, 1);
    assert.match(page.rec.prints[0].docTitle, /200 ft/);            // 065f62c prints the 150 ft memo
    await page.set('spacing', 300, 0);
    page.window.dispatchEvent(new page.window.Event('beforeprint'));   // Ctrl/Cmd+P path
    assert.match(memo(page).title, /300 ft/);
    await sleep(200);
    page.close();
  });

  test('[regression F2] the document number is bound to the photometric data, not only to the luminaire name', async () => {
    const a = await open(constantIES(10000, { name: 'Review16 same-name luminaire' }));
    const b = await open(constantIES(20000, { name: 'Review16 same-name luminaire' }));
    const c = await open(constantIES(10000, { name: 'Review16 same-name luminaire' }));
    assert.notEqual(eavgShown(a), eavgShown(b));                    // different results…
    assert.notEqual(memo(a).memoNo, memo(b).memoNo);                // …must not share a number (065f62c: identical)
    assert.equal(memo(a).memoNo, memo(c).memoNo);                   // same data + config + day -> same number
    a.close(); b.close(); c.close();
  });

  test('[regression F1/F3] unsupported photometric input produces no memo', async () => {
    const cases = {
      'no data below horizontal (va 90-180)': constantIES(10000, { va: range(90, 180, 10) }),
      'vertical angles stop at 60°': constantIES(10000, { va: range(0, 60, 10) }),
      'horizontal set 90-270': planeIES([90, 180, 270], [10000, 0, 10000]),
      'Type B photometry': constantIES(10000, { photoType: 2, va: range(-90, 90, 30), ha: range(-90, 90, 30) }),
    };
    for (const [name, text] of Object.entries(cases)) {
      const page = await open(text);
      const m = memo(page);
      // 065f62c: each of these prints "The representative section meets the user-specified thresholds."
      assert.equal(m.visible, false, `${name}: a memo is displayed`);
      assert.equal(m.printEnabled, false, `${name}: a memo is printable`);
      assert.ok(m.parseError, `${name}: no error is shown`);
      page.close();
    }
  });

  test('[regression F3] file factors that are read but not applied are stated inside the memo and qualify the verdict', async () => {
    for (const [name, text, re] of [
      ['ballast factor 0.50', constantIES(10000, { ballastFactor: 0.5 }), /ballast factor 0\.50/i],
      ['TILT=INCLUDE factors 0.50', constantIES(10000, TILT_05), /TILT=INCLUDE/],
    ]) {
      const page = await open(text);
      const m = memo(page);
      assert.ok(m.visible, name);
      // 065f62c: the warning exists only in the (unprinted) inputs panel and the verdict is a plain pass.
      assert.match(m.text, re, `${name}: not stated in the memo`);
      assert.match(m.text, /not applied/i, `${name}: memo does not say the factor was not applied`);
      assert.doesNotMatch(m.verdictClass, /\bpass\b/, `${name}: verdict is an unqualified pass`);
      assert.doesNotMatch(m.text, /The representative section meets the user-specified thresholds\./, name);
      page.close();
    }
  });

  test('[regression F3] the methodology text describes the file actually used (no "TILT=NONE" for a TILT=INCLUDE file)', async () => {
    const page = await open(constantIES(10000, TILT_05));
    assert.doesNotMatch(memo(page).text, /TILT=NONE/);              // 065f62c prints "…with TILT=NONE per IES LM-63"
    page.close();
    const unity = await open(constantIES(10000, { tilt: 'TILT=INCLUDE', tiltBlock: ['1', '3', '0 45 90', '1 1 1'] }));
    assert.doesNotMatch(memo(unity).text, /TILT=NONE/);
    assert.match(memo(unity).verdictClass, /\bpass\b/);             // unity factors change nothing -> plain pass
    unity.close();
  });

  test('[regression F3] a passing memo makes no claim about S/MH that the tool does not compute', async () => {
    const page = await open(constantIES(10000));
    assert.doesNotMatch(memo(page).text, /within the practical range/);
    page.close();
  });

  test('[regression F5] staggered memo states what "spacing" means; single-side memo is unchanged', async () => {
    const page = await open(constantIES(10000));                    // default arrangement: staggered, 150 ft
    // The model places a luminaire every 75 ft along the road; 065f62c says only "150 ft pole-to-pole spacing".
    assert.match(memo(page).text, /same side/i);
    assert.match(memo(page).text, /75 ft/);
    await page.set('arr', 'single');
    assert.match(memo(page).text, /150 ft pole-to-pole spacing/);
    page.close();
  });
});
