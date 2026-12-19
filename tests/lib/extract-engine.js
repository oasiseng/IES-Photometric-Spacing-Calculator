'use strict';
// Loads the inline <script> of a single-file HTML tool and returns its
// photometric engine functions WITHOUT modifying or slicing the source.
//
// How: the whole inline script is evaluated in an empty vm context that
// has no DOM. Top-level function declarations are instantiated before
// any statement runs, so the engine functions exist on the context even
// though the first DOM statement aborts the script with
// "ReferenceError: document is not defined". Any other abort reason
// (for example a SyntaxError) is reported as a failure.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ENGINE_FUNCTIONS = ['integrateFlux', 'parseIES', 'getCandela', 'calcE', 'analyzeSpacing'];
const OPTIONAL = ['buildDemoIES', 'polesPerMile', 'iesFingerprint', 'evaluateSpacings', 'buildCsvLines', 'memoVerdict', 'hash36'];

// Files under test. Override with R16_CALC_HTML / R16_MEMO_HTML to run the
// same suite against another revision (for example the pinned original).
const ROOT = path.resolve(__dirname, '..', '..');
const CALC_HTML = process.env.R16_CALC_HTML || path.join(ROOT, 'ies-spacing-calculator.html');
const MEMO_HTML = process.env.R16_MEMO_HTML || path.join(ROOT, 'Memo Generator', 'index.html');

function inlineScripts(html) {
  const out = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

function loadEngine(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const scripts = inlineScripts(html);
  if (scripts.length !== 1) {
    throw new Error(`expected exactly one inline <script> in ${htmlPath}, found ${scripts.length}`);
  }
  const ctx = vm.createContext({ console });
  let abort = null;
  try {
    vm.runInContext(scripts[0], ctx, { filename: htmlPath, timeout: 20000 });
  } catch (e) {
    abort = e;
  }
  if (abort && !(abort.name === 'ReferenceError' && /\bdocument\b/.test(abort.message))) {
    throw new Error(`inline script of ${htmlPath} did not evaluate: ${abort.name}: ${abort.message}`);
  }
  const api = {};
  for (const name of ENGINE_FUNCTIONS) {
    if (typeof ctx[name] !== 'function') throw new Error(`${htmlPath}: engine function ${name}() not found`);
    api[name] = ctx[name];
  }
  for (const name of OPTIONAL) if (typeof ctx[name] === 'function') api[name] = ctx[name];
  api.__source = scripts[0];
  return api;
}

// Text between the ENGINE-BEGIN / ENGINE-END markers, or null if absent.
function engineBlock(htmlPath) {
  const src = inlineScripts(fs.readFileSync(htmlPath, 'utf8'))[0] || '';
  const a = src.indexOf('// >>> ENGINE-BEGIN'), b = src.indexOf('// <<< ENGINE-END');
  return a >= 0 && b > a ? src.slice(a, b) : null;
}

module.exports = { loadEngine, engineBlock, inlineScripts, ENGINE_FUNCTIONS, CALC_HTML, MEMO_HTML };
