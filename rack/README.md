# the rack

a simple rebirth-like rack environment stocked with roland instruments
that pass the rule — roland, letters-dash-numbers, no samplers — built
so the roland in the deep cover can be orchestrated inside it, visibly.
spec: [`../RACK-SPEC.md`](../RACK-SPEC.md). slice 1 is the rebirth core:
tr-808, tr-909, tb-303 ×2, and an original demo groove (not the cover).

## run it

any static server over this directory, e.g. from the repo root:

```
python3 -m http.server 8000 --directory rack
```

then open `http://localhost:8000/`. vanilla js + webaudio, no build
step, no network deps, system font stack. phone-usable.

## test it

```
node --test rack/tests/core.test.mjs
```

pure logic only (registry, eligibility validator, pattern/section/chain
resolution, automation, swing math, json round-trip) — no audio, no dom.
the ear check is a human's job; headless green is not a groove verdict.

## layout

- `index.html` — page + css (faceplates evoke hardware; no logos)
- `js/core.js` — registry, eligibility rule, resolution, serialization
- `js/demo.js` — the original demo groove (void → stack → void → stack)
- `js/voices.js` — caricature synth voices, synthesized live, no samples
- `js/app.js` — rack ui + lookahead scheduler over the webaudio clock
- `tests/core.test.mjs` — node tests for the pure core

projects are json (export/import in the transport bar) and autosave to
indexeddb. adding a bench unit = one registry entry in `core.js` plus a
voice factory in `voices.js`; the eligibility validator will reject it
loudly if it breaks the rule.
