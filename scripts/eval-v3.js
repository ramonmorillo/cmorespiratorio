import {evaluate} from '../tests/extractor-eval.js';
import {prestratify as v2} from '../src/extractor.js';
import {prestratify as v3} from '../src/extractor-v3/index.js';
import {prestratify as v1} from '../tests/fixtures/extractor-v1.1.0.js';
import {GOLD_CASES} from '../tests/fixtures/extractor-gold.js';
import {GOLD_V3} from '../tests/fixtures/extractor-gold-v3.js';
const sets = process.argv[2] === 'ab' ? {AJ: GOLD_CASES} : {dev: GOLD_V3.filter(c => c.set === 'dev'), eval: GOLD_V3.filter(c => c.set === 'eval')};
for (const [name, cases] of Object.entries(sets)) {
  console.log('## ', name, cases.length);
  const r = {v1: evaluate(v1, {cases}), v2: evaluate(v2, {cases}), v3: evaluate(v3, {cases})};
  for (const k of Object.keys(r)) { const x = r[k]; console.log(k, 'sens', x.sensitivity, 'ppv', x.ppv, 'tp/fn/fp', x.totals.tp, x.totals.fn, x.totals.fp, 'firm', x.totals.correct + '/' + x.totals.goldFirm, 'cons', x.totals.conservative, 'neg', x.totals.negation, 'unsafe', x.totals.unsafeFirm, 'score', x.totals.scoring); }
  r.v3.cases.forEach((c, i) => console.log(c.id, '| v3:', c.errors.join('; ') || '—', '| v2:', r.v2.cases[i].errors.join('; ') || '—'));
}
