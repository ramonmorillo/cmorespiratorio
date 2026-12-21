import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {evaluate} from './extractor-eval.js';
import {calculate} from '../src/clinical.js';
import {prestratify as v1} from './fixtures/extractor-v1.1.0.js';
import {prestratify as v2} from '../src/extractor.js';
import {prestratify as v3, analyze, adapter, detectPathologies} from '../src/extractor-v3/index.js';
import {withCase} from '../src/extractor-v3/adapter.js';
import {analyzeUncertainty, buildInterview} from '../src/cmo-ds/cmo-clinical-extractor.js';
import {GOLD_CASES} from './fixtures/extractor-gold.js';
import {GOLD_V3} from './fixtures/extractor-gold-v3.js';

const dev = GOLD_V3.filter(c => c.set === 'dev'), ev = GOLD_V3.filter(c => c.set === 'eval');

test('banco sintético v3: ≥30 casos, conjuntos de desarrollo y evaluación separados y sin identificadores de pacientes', () => {
  assert.ok(GOLD_V3.length >= 30); assert.ok(dev.length >= 10 && ev.length >= 15);
  assert.equal(new Set(GOLD_V3.map(c => c.id)).size, GOLD_V3.length);
  assert.ok(!GOLD_V3.some(c => /\b\d{8}[A-Z]\b|NHC|@/.test(c.text)));
});

for (const [name, cases] of [['desarrollo', dev], ['evaluación', ev], ['A–J', GOLD_CASES]]) {
  test(`v3 (${name}): sin propuestas firmes indebidas, sin errores de negación ni de puntuación; no peor que v1.1.0 y v2.0 en sensibilidad conservadora`, () => {
    const r1 = evaluate(v1, {cases}), r2 = evaluate(v2, {cases}), r3 = evaluate(v3, {cases});
    assert.equal(r3.totals.unsafeFirm, 0, 'propuestas firmes donde la referencia exige revisión');
    assert.equal(r3.totals.negation, 0); assert.equal(r3.totals.polarity, 0); assert.equal(r3.totals.assignment, 0); assert.equal(r3.totals.scoring, 0);
    assert.ok(r3.totals.fp <= r2.totals.fp && r3.totals.fp <= r1.totals.fp);
    assert.ok(r3.totals.tp >= r2.totals.tp - 0, `sensibilidad de detección no inferior a v2.0 (${r3.totals.tp} vs ${r2.totals.tp})`);
  });
}

test('regresión: la puntuación y la prioridad del motor original son idénticas a la instantánea previa para las mismas respuestas confirmadas', () => {
  const snap = JSON.parse(fs.readFileSync(new URL('./fixtures/calc-snapshot.json', import.meta.url), 'utf8'));
  for (const c of [...GOLD_CASES, ...GOLD_V3]) {
    const values = {}; let age, bmi;
    for (const [k, g] of Object.entries(c.gold)) { if (g === 'review') continue; if (typeof g === 'object') { values[k] = 'age' in g ? 'adult' : 'set'; if ('age' in g) age = g.age; else bmi = g.bmi; } else values[k] = g; }
    const r = calculate({values, pathologies: c.pathologies, adultClinic: true, age, bmi});
    assert.deepEqual({total: r.total, pending: r.pendingCount, max: r.maxPossibleTotal, priority: r.calculatedPriority ?? r.priority, maxPriority: r.maxPossiblePriority}, snap[c.id], c.id);
  }
});

test('negación con alcance (ejemplo del encargo): «No presenta HTA ni dislipemia, aunque sí diabetes»', () => {
  const r = analyze('No presenta HTA ni dislipemia, aunque sí diabetes mellitus en tratamiento con metformina.', {});
  const v = r.variables.nonRespComorbidity;
  assert.equal(v.value, 'yes'); assert.ok(v.proposals.some(p => p.negation.status === 'negated'), 'HTA/dislipemia quedan negadas');
});
test('el EQ-VAS no se interpreta como VAS nasal de gravedad', () => {
  assert.equal(analyze('EQ-VAS 45.', {}).variables.severityOxygen.status, 'grey');
});
test('polifarmacia: solo «Sí» desde el recuento de principios activos; nunca «No» a partir de una lista', () => {
  const r = analyze('Tratamiento: apixaban, bisoprolol, atorvastatina, enalapril, omeprazol, metformina, furosemida.', {});
  assert.notEqual(r.variables.polypharmacy.value, 'no'); assert.equal(r.variables.polypharmacy.value, 'yes'); assert.notEqual(r.variables.polypharmacy.status, 'green', 'derivado: requiere confirmación');
  const few = analyze('Tratamiento: apixaban, bisoprolol.', {});
  assert.equal(few.variables.polypharmacy.value, null);
});
test('familiar: «madre con EPOC» no añade patología al paciente', () => {
  assert.deepEqual(detectPathologies('Antecedentes familiares: madre con EPOC.'), []);
  assert.deepEqual(detectPathologies('Paciente con EPOC. Sin asma.'), ['copd']);
});
test('contrato del adaptador: 22 variables y entrevista sin instrumentos inventados', () => {
  assert.equal(adapter.variables.length, 22);
  const itv = buildInterview(analyze('Mujer de 30 años.', {}), adapter);
  assert.ok(itv.items.length > 0);
  for (const q of itv.items.filter(q => q.variableId === 'nonAdherence')) assert.match(q.text, /TAI|Morisky|MPR|instrumento/i);
});
test('incertidumbre: usa calculate() original; con todo confirmado salvo 2 variables, el rango es coherente con el motor', () => {
  const form = {pathologies: ['asthma'], age: 45, bmi: 23, adultClinic: true};
  const ids = adapter.variables.map(v => v.id).filter(id => !['qualityOfLife', 'hospitalUrgency'].includes(id));
  const confirmed = Object.fromEntries(ids.map(id => [id, id === 'age' ? 'adult' : id === 'bmi' ? 'set' : 'no']));
  const u = analyzeUncertainty(withCase(form), confirmed);
  assert.equal(u.reliable, true); assert.equal(u.definitive, false);
  const base = calculate({...form, values: confirmed});
  assert.equal(u.min, base.total); assert.equal(u.max, base.maxPossibleTotal);
  const none = analyzeUncertainty(withCase(form), {});
  assert.equal(none.reliable, false); assert.match(none.reason, /demasiado grande/);
});
test('determinismo y rendimiento: informe largo (~50 kB) en < 2 s, resultado idéntico', () => {
  const unit = 'Varón de 70 años con EPOC. Exfumador. HTA en tratamiento con enalapril. Dos ingresos por exacerbación en el último año.\n';
  const text = unit.repeat(500);
  const t0 = performance.now(); const a = analyze(text, {}), b = analyze(text, {}); const ms = performance.now() - t0;
  assert.ok(ms < 4000, `${ms} ms`); assert.deepEqual(Object.values(a.variables).map(v => [v.id, v.status, v.value]), Object.values(b.variables).map(v => [v.id, v.status, v.value]));
});
test('privacidad: el extractor v3 no usa red, almacenamiento, consola, eval, reloj ni innerHTML', () => {
  const src = fs.readFileSync(new URL('../src/extractor-v3/adapter.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/extractor-v3/index.js', import.meta.url), 'utf8');
  for (const re of [/\bfetch\s*\(/, /XMLHttpRequest/, /localStorage|sessionStorage|indexedDB/, /console\./, /\beval\s*\(/, /innerHTML/, /new Date\(|Date\.now/, /navigator\./, /https?:\/\//]) assert.ok(!re.test(src), String(re));
});
