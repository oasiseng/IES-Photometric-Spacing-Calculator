# Regression tests

These tests exercise the two single-file tools exactly as shipped — nothing is
extracted, rebuilt or mocked out of the pages:

| File | What it checks | Needs |
|---|---|---|
| `engine.test.js` | `parseIES`, `integrateFlux`, `getCandela`, `calcE`, `analyzeSpacing` of **both** pages against closed-form values | Node only |
| `calculator-ui.test.js` | what `ies-spacing-calculator.html` displays and exports (summary, badge, table, CSV) | jsdom |
| `memo-ui.test.js` | what `Memo Generator/index.html` shows and would print | jsdom |

```bash
node --test tests/engine.test.js      # no install required
npm install && npm test               # everything (jsdom is a dev-only dependency)
```

Tested with Node 22.23.5 and jsdom 31.3.0 (jsdom 31 needs Node ≥ 22.22.2).

## Where the expected values come from

Every expected number is derived independently of the code under test, in
`lib/oracle.js`, from the inverse-square cosine law for a point source over a
horizontal plane:

```
E = I · cosγ / d²  =  I · h / (dx² + dy² + h²)^1.5      (cd, ft  ->  fc)
```

Fixtures (`lib/fixtures.js`) are synthetic LM-63-style files of constant
intensity unless a test says otherwise, so the expected illuminance has a closed
form. No manufacturer data is used. Two reference points:

* directly below the luminaire, `I = 10 000 cd`, `h = 25 ft` → `10 000 / 25² = 16.000 fc`
* off-axis, `h = 30 ft`, `(dx, dy) = (24, 32) ft` → `d = 50 ft`, `cosγ = 0.6` → `10 000 · 0.6 / 50² = 2.400 fc`

## Reading the test names

* `[control]` — behaviour that was already correct and must stay correct.
* `[regression Fn]` — a Review 16 finding. These fail on commit `065f62c` and pass on v2.2.
* `[v2.2 design]` — a property the v2.2 design relies on (not a defect in `065f62c`).

## Running the same suite against another revision

```bash
R16_CALC_HTML=/path/to/ies-spacing-calculator.html \
R16_MEMO_HTML="/path/to/Memo Generator/index.html" \
npm test
```

Against the pinned `065f62c` files every `[control]` passes and every
`[regression …]` fails, which is how each fix was confirmed.

## How the pages are loaded

* `lib/extract-engine.js` evaluates the page's whole inline `<script>` in an
  empty `vm` context. Function declarations are hoisted, so the engine functions
  exist even though the first DOM statement stops the script
  (`ReferenceError: document is not defined`). Any other failure is an error.
* `lib/dom.js` runs the unmodified page in jsdom and stubs only what jsdom
  lacks: the canvas 2D context, `alert`/`confirm`/`print`, and
  `Blob`/`URL.createObjectURL` (to capture the CSV text). Files are uploaded
  through the page's own `<input type="file">` → `FileReader` path.
