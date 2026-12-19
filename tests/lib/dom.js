'use strict';
// Runs one of the single-file HTML tools in jsdom, unmodified, with the
// few browser features jsdom lacks stubbed so the page's own code runs:
//   canvas 2D context  -> no-op recorder (heatmap drawing is not under test)
//   alert/confirm/print -> recorded, never shown
//   Blob + URL.createObjectURL + <a>.click -> capture the CSV export text
// No network: jsdom does not fetch external resources by default.
const fs = require('node:fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const sleep = ms => new Promise(r => setTimeout(r, ms));

function ctx2dStub() {
  const store = {};
  return new Proxy(store, {
    get: (t, k) => (k in t ? t[k] : () => {}),
    set: (t, k, v) => { t[k] = v; return true; },
  });
}

function loadPage(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const rec = { alerts: [], prints: [], csv: [], errors: [] };
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', e => rec.errors.push(String(e && e.message || e)));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    url: 'http://localhost/review16/',
    virtualConsole,
    beforeParse(window) {
      window.alert = m => { rec.alerts.push(String(m)); };
      window.confirm = () => true;
      // Record what a print would capture at the moment it is requested.
      window.print = () => {
        const d = window.document, memo = d.getElementById('memo');
        rec.prints.push({
          memoVisible: !!memo && memo.style.display !== 'none',
          docTitle: (d.getElementById('docTitle') || {}).textContent || null,
        });
      };
      window.HTMLCanvasElement.prototype.getContext = () => ctx2dStub();
      class BlobStub { constructor(parts) { this.__text = (parts || []).join(''); } }
      window.Blob = BlobStub;
      window.URL.createObjectURL = b => { rec.csv.push(b && b.__text); return 'blob:review16'; };
      window.URL.revokeObjectURL = () => {};
      window.HTMLAnchorElement.prototype.click = function () {};
    },
  });
  const { window } = dom;
  const d = window.document;
  const page = {
    window, document: d, rec,
    text: sel => { const e = d.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; },
    // Set a form control the way a user edit does (fires the page's own listeners).
    async set(id, value, waitMs = 320) {
      const el = d.getElementById(id);
      el.value = String(value);
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
      if (waitMs) await sleep(waitMs);            // > the pages' 150 ms debounce
    },
    // Upload through the page's real <input type=file> -> FileReader path.
    async upload(text, name = 'synthetic.ies', waitMs = 320) {
      const input = d.getElementById('iesInput');
      const file = new window.File([text], name, { type: 'text/plain' });
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
      await sleep(waitMs);
    },
    close() { window.close(); },
  };
  return page;
}

module.exports = { loadPage, sleep };
