// Punto de entrada del extractor v3 (CMO Clinical Extractor 1.0.0 + adaptador Respiratorio).
// Local, determinista, sin red. Propone; nunca decide ni calcula la estratificación.
import {extract} from '../cmo-ds/cmo-clinical-extractor.js';
import {adapter, ADAPTER_VERSION, detectPathologies} from './adapter.js';
export {adapter, ADAPTER_VERSION, detectPathologies};
export const analyze = (text, opts = {}) => extract(text, adapter, opts);

/** Vista compatible con las filas del panel actual / el arnés de evaluación (status v2: detectado, ausencia_explicita, dudoso, contradictorio, no_atribuible, no_mencionado). */
export function prestratify(text, context = {}) {
  const res = analyze(text, {pathologies: context.pathologies || [], referenceDate: context.referenceDate || null});
  return Object.values(res.variables).map(r => {
    const best = r.proposals.find(p => !p.review && p.value !== null) || r.proposals[0];
    const base = {variableId: r.id, finding: best?.supporting?.length ? '' : (best?.evidence?.matched || ''), rule: best?.reason || (r.notes[0] || 'Sin mención en el texto'), fragment: best?.evidence?.text || '', evidence: r.proposals.map(p => ({fragment: p.evidence?.text || '', rule: p.reason || p.rule, start: p.evidence?.start, end: p.evidence?.end})), confidence: best?.confidence || null, v3: r};
    if (r.status === 'green' && r.value !== null) {
      const isNum = typeof r.value === 'number';
      const proposal = isNum ? (r.id === 'age' ? 'set_age' : 'set_bmi') : r.value;
      const absent = r.id === 'pharmGoals' ? proposal === 'yes' : proposal === 'no';
      return {...base, status: absent ? 'ausencia_explicita' : 'detectado', proposal, value: isNum ? r.value : null};
    }
    if (r.status === 'red') return {...base, status: 'contradictorio', proposal: 'pending', value: null};
    if (r.status === 'amber') return {...base, status: 'dudoso', proposal: 'pending', value: null};
    return {...base, status: r.excluded?.length || r.proposals.length ? 'no_atribuible' : 'no_mencionado', proposal: 'pending', value: null};
  });
}

/** Misma forma que analyzeText() de v2: {items, pathologies}. Permite conmutar el panel actual sin cambiar su interfaz. */
export function analyzeTextV3(text, context = {}) {
  const res = analyze(text, {pathologies: context.pathologies || [], referenceDate: context.referenceDate || null});
  const items = prestratify(text, context);
  return {items, pathologies: detectPathologies(text), result: res};
}
