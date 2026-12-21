// Genera el informe comparativo v1.1.0 / v2.0.0 / v3 (Markdown) sobre los bancos sintéticos. Reproducible: npm run eval:v3
import {evaluate} from '../tests/extractor-eval.js';
import {prestratify as v2} from '../src/extractor.js';
import {prestratify as v3} from '../src/extractor-v3/index.js';
import {prestratify as v1} from '../tests/fixtures/extractor-v1.1.0.js';
import {GOLD_CASES} from '../tests/fixtures/extractor-gold.js';
import {GOLD_V3} from '../tests/fixtures/extractor-gold-v3.js';
const sets = [['A–J (10, desarrollo previo)', GOLD_CASES], ['Dev v3 (12)', GOLD_V3.filter(c => c.set === 'dev')], ['Eval v3 (18, no usados para ajustar)', GOLD_V3.filter(c => c.set === 'eval')], ['Total (40)', [...GOLD_CASES, ...GOLD_V3]]];
const f1 = t => { const d = 2 * t.tp + t.fp + t.fn; return d ? (200 * t.tp / d).toFixed(1) : '—'; };
const pct = (a, b) => b ? (100 * a / b).toFixed(1) : '—';
const impls = [['v1.1.0', v1], ['v2.0.0', v2], ['v3', v3]];
const lines = ['| Conjunto | Versión | Sensibilidad detección | VPP detección | F1 | FN | FP | Firmes correctas/esperadas | Firmes indebidas | Errores negación | Errores puntuación | ms/caso |', '|---|---|---|---|---|---|---|---|---|---|---|---|'];
for (const [name, cases] of sets) for (const [label, fn] of impls) {
  const t0 = performance.now(); const r = evaluate(fn, {cases}); const ms = (performance.now() - t0) / cases.length; const t = r.totals;
  lines.push(`| ${name} | ${label} | ${pct(t.tp, t.tp + t.fn)} % (${t.tp}/${t.tp + t.fn}) | ${pct(t.tp, t.tp + t.fp)} % | ${f1(t)} | ${t.fn} | ${t.fp} | ${t.correct}/${t.goldFirm} | ${t.unsafeFirm} | ${t.negation} | ${t.scoring} | ${ms.toFixed(1)} |`);
}
console.log(lines.join('\n'));
