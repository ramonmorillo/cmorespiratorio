// Adaptador Respiratorio para el CMO Clinical Extractor (núcleo común, DS 0.4.0).
// Las reglas léxicas y las referencias a los umbrales del modelo se conservan literalmente del extractor v2.0.0
// (src/extractor.js, fijado por hash); la negación, la atribución familiar, la incertidumbre, la temporalidad y
// los medicamentos los resuelve ahora el núcleo común. NO contiene ni modifica pesos, puntos de corte ni reglas de
// clasificación: el cálculo sigue en src/clinical.js, intacto.
import {VARIABLES, PATHOLOGIES, calculate} from '../clinical.js';
import {WORSENING_CATALOG, ISMP_CATALOG, ISMP_CATALOG_VERSION} from '../extractor.js';
import {evidenceOf, contextOf as coreContextOf, evalWindow, prepare} from '../cmo-ds/cmo-extractor-core.js';

export const ADAPTER_VERSION = '3.0.0';

// ---- Fragmentos conservados de v2.0.0 (sin cambios) --------------------------------------------------------------
const normalize = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const NUM_WORDS = {un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, ningun: 0, ninguno: 0, ninguna: 0};
const NUM = '(\\d+|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)';
const toNumber = s => { if (s === undefined || s === null) return null; const k = String(s).trim(); if (k in NUM_WORDS) return NUM_WORDS[k]; const n = Number(k.replace(',', '.')); return Number.isFinite(n) ? n : null; };
const SENTENCE_SEP = /[.;\n]\s|[;\n]|\.$/g;
const CLAUSE_SEP = /[.;:,\n()]|\s(?:pero|aunque|sin embargo|mientras que|y)\s/g;

const HOSPITAL_DRUGS = 'omalizumab|mepolizumab|benralizumab|reslizumab|dupilumab|tezepelumab|biologico|pirfenidona|nintedanib|ivacaftor|lumacaftor|tezacaftor|elexacaftor|bosentan|ambrisentan|macitentan|riociguat|selexipag|treprostinil|epoprostenol|iloprost|tobramicina|colistimetato|colistina|aztreonam|dornasa';
const TREATMENT_CUE = /(en tratamiento|en tto|tto\.? con|tratad[oa]|controlad[oa] con|toma |recibe |\b\w+(pril|sartan|olol|statina|gliptina|gliflozina|formina|dipino|semida|tiazida)\b|insulina|levotiroxina|alopurinol|acenocumarol|apixaban|rivaroxaban|edoxaban|dabigatran|antihipertensiv|antidiabetic|hipolipemiante)/;
const PSY_TREATMENT_CUE = /(en tratamiento|en tto|tratad|antidepresiv|ansiolitic|antipsicotic|isrs|sertralina|escitalopram|citalopram|fluoxetina|paroxetina|venlafaxina|duloxetina|mirtazapina|trazodona|bupropion|quetiapina|olanzapina|risperidona|aripiprazol|haloperidol|litio|lamotrigina|lorazepam|alprazolam|diazepam|clonazepam|lormetazepam|metilfenidato)/;

const R = (re, on, rule, extra = {}) => ({re, on, rule, ...extra});
const RULES = {
  pregnancyPuerperium: [
    R(/\b(test|prueba) de embarazo negativ[oa]\b/, 'no', 'Prueba de embarazo negativa', {negatable: false}),
    R(/\b(embarazos? previos?|gestaciones previas|deseo gestacional|planifica(ndo)? embarazo)\b/, 'review', 'Mención obstétrica no actual', {negatable: false}),
    R(/\b(embarazada|gestante|embarazo|gestacion|semanas de gestacion|puerperio|puerpera|posparto|postparto)\b/, 'yes', 'Embarazo o puerperio documentado')
  ],
  age: [R(/(?:\bedad\s*(?:de|:|=)?\s*(\d{1,3})\b|\b(?:varon|mujer|hombre|paciente|nino|nina|chico|chica|senor|senora)\s*,?\s*(?:de\s+)?(\d{1,3})\s*(?:anos|a)\b|\b(\d{1,3})\s*anos\s+de\s+edad\b|\b(\d{1,3})\s*(?:anos|a)\s*,?\s*(?:varon|mujer|hombre)\b)/, 'set_age', 'Edad explícita', {negatable: false, family: false,
    when: (ctx, m) => { const n = toNumber(m.slice(1).find(Boolean)); return n === null || n > 120 ? {polarity: 'review', rule: 'Edad fuera de rango plausible'} : {value: n, finding: `${n} años`}; }})],
  bmi: [R(/\b(?:imc|indice de masa corporal|bmi)\s*(?:actual\s*)?(?:de|:|=)?\s*(\d{1,2}(?:[.,]\d{1,2})?)\b/, 'set_bmi', 'IMC explícito', {negatable: false, family: false,
    when: (ctx, m) => { const n = toNumber(m[1]); return n < 10 || n > 80 ? {polarity: 'review', rule: 'IMC fuera de rango plausible'} : {value: n, finding: `IMC ${String(n).replace('.', ',')}`}; }})],
  respComorbidity: [R(/\bsin otras (patologias|enfermedades) respiratorias\b/, 'no', 'Ausencia explícita de otras patologías respiratorias', {negatable: false})],
  nonRespComorbidity: [
    R(/\b(sin (otras )?comorbilidades|sin otros antecedentes( medicos| personales)?( de interes)?|no (presenta|tiene) comorbilidades)\b/, 'no', 'Ausencia explícita de comorbilidades', {negatable: false}),
    R(/(\bhta\b|hipertension arterial(?! pulmonar)|diabetes( mellitus)?|\bdm ?[12]?\b|dislipemia|dislipidemia|hipercolesterolemia|\bdlp\b|insuficiencia cardiaca|cardiopatia|fibrilacion auricular|insuficiencia renal|enfermedad renal cronica|\berc\b|hipotiroidismo|hipertiroidismo|osteoporosis|artritis reumatoide|epilepsia|parkinson|reflujo gastroesofagico|\berge\b|hiperuricemia|\bvih\b|neoplasia|cancer)/, 'yes', 'Comorbilidad no respiratoria', {negated: 'review',
      when: ctx => TREATMENT_CUE.test(ctx.sentence) ? {rule: 'Comorbilidad no respiratoria con tratamiento documentado'} : {polarity: 'review', rule: 'Comorbilidad mencionada sin tratamiento farmacológico documentado'}})
  ],
  mentalDisorder: [
    R(/\b(sin (antecedentes|patologia|trastornos?) psiquiatric|sin patologia mental)/, 'no', 'Ausencia explícita de patología psiquiátrica', {negatable: false}),
    R(/(depresion|trastorno depresivo|sindrome depresivo|trastorno de ansiedad|ansiedad generalizada|\bansiedad\b|trastorno bipolar|esquizofrenia|psicosis|trastorno psicotico|\btdah\b|trastorno de (la )?personalidad|trastorno obsesivo|\btoc\b|anorexia nerviosa|bulimia|trastorno mental)/, 'yes', 'Trastorno mental', {
      when: ctx => /(reactiv|transitori|puntual|en remision|resuelt|previo|pasad)/.test(ctx.sentence) ? {polarity: 'review', rule: 'Trastorno posiblemente transitorio o resuelto'} : PSY_TREATMENT_CUE.test(ctx.sentence) ? {rule: 'Trastorno mental con tratamiento específico documentado'} : {polarity: 'review', rule: 'Trastorno mental sin tratamiento específico documentado'}})
  ],
  cognitiveSensory: [
    R(/\bsin deterioro (cognitivo[- ]sensorial|cognitivo ni sensorial|cognitivo ni (deficit )?sensorial)\b/, 'no', 'Ausencia explícita de deterioro cognitivo-sensorial', {negatable: false}),
    R(/(deterioro cognitivo|demencia|alzheimer|hipoacusia|sordera|ceguera|baja vision|deficit (visual|auditivo|cognitivo|sensorial)|amaurosis)/, 'yes', 'Deterioro cognitivo o sensorial documentado', {negated: 'review'}),
    R(/(glaucoma|retinopatia|degeneracion macular|catarata)/, 'review', 'Patología ocular: verificar déficit funcional')
  ],
  severityOxygen: [
    R(/(oxigenoterapia|oxigeno ?terapia|\bocd\b|\bo2 domicil|oxigeno domicil|oxigeno cronico)/, 'yes', 'Necesidad de oxigenoterapia', {negated: 'review'}),
    R(/(asma (grave )?(no controlada|mal controlada|no control)|gold e\b|gesepoc (de )?alto riesgo|alto riesgo (segun )?gesepoc|clase funcional (iii|iv|3|4)\b|\bcf (iii|iv)\b)/, 'yes', 'Criterio de gravedad del modelo', {negated: 'review'}),
    R(/(caida|descenso|disminucion|perdida) (de (la )?)?(fvc|cvf)[^.;\d]{0,20}(\d+(?:[.,]\d+)?)\s*%/, 'yes', 'Caída de FVC', {negated: 'review', when: (ctx, m) => toNumber(m[5]) >= 10 ? {finding: `Caída FVC ${m[5]} %`, rule: 'Caída de FVC ≥10 %'} : {polarity: 'review', finding: `Caída FVC ${m[5]} %`, rule: 'Caída de FVC <10 %: no cumple este criterio'}}),
    R(/(caida|descenso|disminucion|perdida) (de (la )?)?dlco[^.;\d]{0,20}(\d+(?:[.,]\d+)?)\s*%/, 'yes', 'Caída de DLCO', {negated: 'review', when: (ctx, m) => toNumber(m[4]) >= 15 ? {finding: `Caída DLCO ${m[4]} %`, rule: 'Caída de DLCO ≥15 %'} : {polarity: 'review', finding: `Caída DLCO ${m[4]} %`, rule: 'Caída de DLCO <15 %: no cumple este criterio'}}),
    R(/\b(snot-?22|vas|eva nasal|fvc|cvf|dlco|fev1|vems|bsi|faced|cat)\b[^.;\d\n]{0,25}?(\d+(?:[.,]\d+)?)/, 'yes', 'Parámetro cuantitativo de gravedad', {negated: 'review', when: (ctx, m, env) => severityThreshold(m, ctx, env)}),
    R(/(asma (grave )?(bien )?controlada|sin oxigenoterapia)/, 'review', 'Información parcial: no excluye otros criterios de gravedad', {negatable: false})
  ],
  nonAdherence: [
    R(/\btai(?:[- ]?1[02])?\b[^.;\d\n]{0,20}(\d{1,2})\b/, 'yes', 'TAI', {negatable: false, when: (ctx, m) => toNumber(m[1]) < 45 ? {finding: `TAI ${m[1]}`, rule: 'TAI <45 (criterio del modelo en asma grave/EPOC)'} : {proposal: 'no', finding: `TAI ${m[1]}`, rule: 'TAI ≥45: no cumple el criterio de falta de adherencia'}}),
    R(/\bmpr\b[^;\d\n]{0,15}(\d+(?:[.,]\d+)?)\s*(%)?/, 'yes', 'MPR', {negatable: false, when: (ctx, m) => { let v = toNumber(m[1]); if (m[2] || v > 1) v = v / 100; const shown = String(v).replace('.', ','); return v < 0.8 ? {finding: `MPR ${shown}`, rule: 'MPR <0,8'} : {proposal: 'no', finding: `MPR ${shown}`, rule: 'MPR ≥0,8: no cumple el criterio'}; }}),
    R(/morisky(?:-green)?(?:-levine)?[^.;\n]{0,40}?(no adherente|incumplidor|no cumplidor|positivo|negativo|adherente|cumplidor)/, 'yes', 'Morisky-Green-Levine', {negatable: false, when: (ctx, m) => /^(no adherente|incumplidor|no cumplidor|positivo)$/.test(m[1]) ? {finding: `Morisky-Green: ${m[1]}`} : {proposal: 'no', finding: `Morisky-Green: ${m[1]}`, rule: 'Morisky-Green-Levine compatible con adherencia'}}),
    R(/((mala|baja|escasa|irregular|deficiente|insuficiente|pobre) adherencia|no adherente|falta de adherencia|incumplimiento( terapeutico)?|no cumplidor|olvidos (frecuentes|habituales)|olvida (con frecuencia|dosis|tomas)|abandon(o|a) (del|el) tratamiento|no toma (la|su) medicacion)/, 'yes', 'Expresión clínica de falta de adherencia', {negated: 'no'}),
    R(/((buena|correcta|adecuada|optima|excelente) adherencia|adherencia (buena|correcta|adecuada|optima)|adherente al tratamiento|\badherente\b|buen cumplimiento|\bcumplidor[a]?\b)/, 'no', 'Adherencia documentada', {negated: 'review'})
  ],
  worseningMeds: [R(new RegExp(WORSENING_CATALOG.map(c => c.re.source).join('|')), 'yes', 'Medicamento del anexo', {negated: 'review', when: (ctx, m, env) => catalogMatch(m[0], ctx, env)})],
  ismpHighRisk: [R(new RegExp(ISMP_CATALOG.map(c => c.re.source).join('|')), 'yes', 'Medicamento de alto riesgo', {negated: 'review', family: false, when: (ctx, m) => ismpMatch(m[0], ctx)})],
  pharmGoals: [
    R(/(objetivos? (farmacoterapeuticos? |terapeuticos? )?no (alcanzados?|conseguidos?|logrados?|cumplidos?)|no (alcanza|ha alcanzado|consigue|logra) (los )?objetivos|mal control|control (insuficiente|inadecuado|deficiente|suboptimo)|no controlad[ao]|respuesta (insuficiente|parcial|inadecuada)|fracaso (terapeutico|del tratamiento)|inicio reciente de(l)? tratamiento|inicia(do)? (recientemente )?(el )?tratamiento)/, 'no', 'Objetivos farmacoterapéuticos no alcanzados o inicio reciente', {negatable: false}),
    R(/(objetivos? (farmacoterapeuticos? |terapeuticos? )?(alcanzados?|cumplidos?|conseguidos?|logrados?)|buen control|bien controlad[ao]|control (adecuado|optimo|correcto|total)|\bcontrolad[ao]\b|respuesta (completa|adecuada|favorable))/, 'yes', 'Objetivos farmacoterapéuticos alcanzados', {negated: 'review'}),
    R(/(persistencia de (los )?sintomas|sintomas persistentes|persiste (la )?(disnea|tos|clinica)|exacerbaciones frecuentes)/, 'review', 'Síntomas persistentes: no equivale por sí solo a objetivos no alcanzados', {negatable: false})
  ],
  polypharmacy: [
    R(new RegExp(`\\b${NUM}\\s+(?:principios activos|p\\.?a\\.?(?=\\s|$|[,.;]))`), 'yes', 'Número de principios activos', {negatable: false, when: (ctx, m) => { const n = toNumber(m[1]); return n >= 6 ? {finding: `${n} principios activos`} : {proposal: 'no', finding: `${n} principios activos`, rule: '<6 principios activos'}; }}),
    R(new RegExp(`\\b${NUM}\\s+(farmacos|medicamentos|medicaciones|envases|especialidades|productos)\\b`), 'review', 'Recuento de medicamentos', {negatable: false, when: (ctx, m) => ({finding: `${toNumber(m[1])} ${m[2]}`, rule: 'El recuento no está expresado en principios activos: verificar'})}),
    R(/mrci[^.;\d\n]{0,10}(\d+(?:[.,]\d+)?)/, 'yes', 'MRCI', {negatable: false, when: (ctx, m) => toNumber(m[1]) > 11 ? {finding: `MRCI ${m[1]}`, rule: 'MRCI >11 (criterio complementario)'} : {polarity: 'review', finding: `MRCI ${m[1]}`, rule: 'MRCI ≤11: verificar número de principios activos'}}),
    R(/(polimedicad[oa]|polimedicacion|polifarmacia)/, 'review', 'Término genérico de polimedicación: verificar ≥6 principios activos', {negated: 'no'})
  ],
  complexHospitalMeds: [
    R(new RegExp(`(nebuliza(do|da|dor|cion|ciones)|via nebulizada|autoinyector|pluma precargada|\\bpluma\\b|jeringa precargada|via subcutanea|subcutane[ao]|perfusion|intravenos[ao]|\\bvia iv\\b|\\bi\\.v\\.|bomba de infusion|infusor|omalizumab|mepolizumab|benralizumab|reslizumab|dupilumab|tezepelumab|treprostinil|epoprostenol|dornasa|colistimetato|tobramicina inhalada|aztreonam (lisina )?inhalado)`), 'yes', 'Medicamento que requiere dispositivo o manipulación', {negated: 'review'}),
    R(/(inhalador(es)?|cartucho presurizado|polvo seco|camara espaciadora|turbuhaler|accuhaler|ellipta|respimat|breezhaler|nexthaler|spiromax)/, 'review', 'Inhaladores convencionales: no cumplen el criterio por sí solos', {negatable: false})
  ],
  naiveHospitalTherapy: [
    R(new RegExp(`(\\bnaive\\b|sin tratamiento hospitalario previo|no ha recibido (previamente )?(tratamiento|terapia)s? (de uso )?hospitalari|primera dispensacion|inicio de (tratamiento con )?(${HOSPITAL_DRUGS})|inicia (tratamiento con )?(${HOSPITAL_DRUGS}))`), 'yes', 'Paciente naïve a terapia hospitalaria', {negatable: false}),
    R(new RegExp(`(previamente tratad[oa] con|tratamiento previo con|cambio de (biologico|${HOSPITAL_DRUGS})|\\bswitch\\b|(en )?(tratamiento|tto\\.?) con (${HOSPITAL_DRUGS})[^.;]{0,30}desde)`), 'no', 'Tratamiento hospitalario previo documentado', {negatable: false})
  ],
  medicationChanges6m: [
    R(/(sin cambios (en el |de |del )?(tratamiento|medicacion)?\s*(en|durante) (los |el )?(ultimos? )?(6|seis|doce|12) meses|sin cambios (en el |de |del )?(tratamiento|medicacion)?\s*en el ultimo ano|tratamiento estable desde hace (mas de )?(\d+|un|uno|dos|tres) anos?)/, 'no', 'Ausencia de cambios en el periodo', {negatable: false}),
    R(/(sin cambios (en el |de |del )?(tratamiento|medicacion)|tratamiento estable)/, 'review', 'Sin cambios: periodo no especificado', {negatable: false}),
    R(/(se (inicia|anade|suspende|retira|cambia|modifica|ajusta|aumenta|reduce|sustituye|introduce)|cambio de (tratamiento|inhalador|dispositivo|dosis|biologico|pauta)|ajuste de (dosis|tratamiento)|inicio de (tratamiento|terapia)|nueva prescripcion|suspension de|modificacion del tratamiento)/, 'yes', 'Cambio de medicación', {negatable: false, when: ctx => changePeriod(ctx.sentence)})
  ],
  activeSmoking: [
    R(/(ex-?\s?fumador(a)?|extabaquismo|ex tabaquismo|tabaquismo (previo|pasado|abandonado|inactivo)|dejo de fumar|no fumador(a)?|nunca (ha )?fumad[oa]|nunca fumador(a)?|niega (habito )?tabaquic|niega tabaquismo|no fuma\b)/, 'no', 'No fumador o exfumador', {negatable: false}),
    R(/(fumador(a)? pasiv[oa]|tabaquismo pasivo|vapea|cigarrillo electronico|vapeador)/, 'review', 'Exposición pasiva o vapeo: no equivale a tabaquismo activo', {negatable: false}),
    R(/(fumador(a)? activ[oa]|tabaquismo activo|(?<!ex)(?<!ex-)(?<!ex )\bfumador(a)?\b|\bfuma\b|cigarrillos? (al|\/|por|diarios|cada) ?(dia)?|cig\/dia|\bfumando\b)/, 'yes', 'Tabaquismo activo', {negated: 'no'}),
    R(/(paquetes?[- ]anos?|\bipa\b)/, 'review', 'Índice paquetes-año sin estado actual', {negatable: false})
  ],
  alcoholDrugs: [
    R(/(bebedor(a)? ocasional|consumo (ocasional|social|esporadico|moderado|leve) de alcohol|alcohol (de forma )?ocasional|no (bebe|consume alcohol)|abstemi[oa]|niega (consumo|habitos) (de )?(toxicos|alcohol|drogas)|niega (el )?consumo problematico|sin habitos toxicos|no habitos toxicos|niega habitos toxicos)/, 'no', 'Consumo ocasional o ausencia de consumo problemático', {negatable: false}),
    R(/(exenolismo|ex-?enolismo|ex-?alcoholic|exadvp|ex-?advp|alcoholismo en remision|deshabituad)/, 'review', 'Consumo previo: verificar si es activo', {negatable: false}),
    R(/(\bcannabis\b|\bporros?\b|marihuana)/, 'review', 'Consumo de cannabis: verificar patrón de adicción', {negatable: false}),
    R(/(alcoholismo|enolismo|etilismo|dependencia (alcoholica|al alcohol|del alcohol)|abuso de (alcohol|sustancias|drogas)|consumo (perjudicial|de riesgo|excesivo|problematico) de alcohol|trastorno por (uso|consumo) de (alcohol|sustancias)|drogadiccion|adiccion a|\badvp\b|consumo (activo |habitual )?de (cocaina|heroina|drogas)|cocainomano|politoxicoman)/, 'yes', 'Alcoholismo o drogadicción', {negated: 'no'})
  ],
  occupationalExposure: [
    R(/\bsin exposicion (laboral|profesional|ocupacional)\b/, 'no', 'Ausencia explícita de exposición laboral', {negatable: false}),
    R(/(humo de lena|biomasa|cocina (de|con) lena|estufa de lena|brasero)/, 'review', 'Exposición doméstica: no es exposición laboral', {negatable: false}),
    R(/(exposicion (laboral|profesional|ocupacional)|trabaj(a|o|aba|ado) (en|como) [^.;]{0,40}(mina|miner|construccion|cantera|soldad|carpinter|agricult|granja|ganader|panader|peluquer|limpieza|pintor|fundicion|textil|quimic|amianto|silice)|\bminero\b|\bsoldador\b|amianto|asbesto|\bsilice\b|exposicion a (humos|polvo|gases|vapores|particulas))/, 'yes', 'Exposición laboral', {negated: 'no',
      when: ctx => /(previa|pasada|antigua|jubilad|hace (\d+|un|dos|tres|cuatro|cinco|diez) anos|durante (\d+|un|dos|tres|cuatro|cinco|diez) anos|trabajo (previo|anterior)|anteriormente)/.test(ctx.sentence) ? {polarity: 'review', rule: 'Exposición pasada: verificar si es reiterada y actual'} : !/(laboral|profesional|ocupacional|trabaj|miner|soldador)/.test(ctx.sentence) ? {polarity: 'review', rule: 'Exposición sin contexto laboral documentado'} : {}})
  ],
  socioeconomic: [
    R(/(sin (dificultades|problemas) (socioeconomic|economic)|situacion socioeconomica (adecuada|estable|buena|favorable)|buena situacion socioeconomica)/, 'no', 'Situación socioeconómica no desfavorable', {negatable: false}),
    R(/(vive sol[oa]|sin apoyo (familiar|social)|escaso apoyo|apoyo sociofamiliar (escaso|insuficiente)|trabajador(a)? social|trabajo social)/, 'review', 'Indicador social indirecto: verificar condición socioeconómica', {negatable: false}),
    R(/(situacion (socioeconomica|social|economica) (desfavorable|precaria|dificil)|precariedad|dificultades (economicas|socioeconomicas)|bajos (recursos|ingresos)|sin recursos|riesgo de exclusion|exclusion social|sin hogar|indigen|no puede (costear|pagar|permitirse)|desemplead[oa]|\ben paro\b|problematica social|vulnerabilidad social)/, 'yes', 'Condición socioeconómica desfavorable', {negated: 'no'})
  ],
  qualityOfLife: [
    R(/eq-?5d(?:-?5l)?[^.;\n]{0,60}?(problemas? (moderados?|graves?|severos?|extremos?)|sin problemas)/, 'yes', 'EQ-5D-5L', {negatable: false, when: (ctx, m) => /sin problemas/.test(m[1]) ? {polarity: 'review', finding: 'EQ-5D-5L sin problemas', rule: 'EQ-5D-5L sin problemas: verificar EQ-VAS'} : {finding: `EQ-5D-5L: ${m[1]}`, rule: 'EQ-5D-5L con problemas moderados o superiores'}}),
    R(/(eq-?vas|valoracion (global )?del estado de salud|escala visual analogica del eq)[^.;\d\n]{0,20}(\d{1,3})/, 'yes', 'EQ-VAS', {negatable: false, when: (ctx, m) => toNumber(m[2]) < 50 ? {finding: `EQ-VAS ${m[2]}`, rule: 'Valoración <50'} : {polarity: 'review', finding: `EQ-VAS ${m[2]}`, rule: 'Valoración ≥50: verificar dimensiones EQ-5D'}}),
    R(/(buena calidad de vida|calidad de vida (conservada|buena|no afectada|preservada)|sin afectacion de (la |su )?calidad de vida)/, 'no', 'Calidad de vida no afectada', {negatable: false}),
    R(/(calidad de vida (afectada|deteriorada|limitada|muy afectada|mala|reducida|alterada|disminuida)|mala calidad de vida|afectacion de (la |su )?calidad de vida|impacto (importante |significativo )?en (su |la )?calidad de vida)/, 'yes', 'Calidad de vida afectada', {negated: 'no'})
  ],
  hospitalUrgency: [] // regla específica (recuento, periodo y causa): ver utilizationMentions
};

function severityThreshold(m, ctx, env) {
  const name = m[1], v = toNumber(m[2]);
  const pct = /^\s*%/.test(ctx.after) || /%/.test(m[0]);
  const T = {'snot-22': ['>', 50], snot22: ['>', 50], vas: ['>', 7], 'eva nasal': ['>', 7], fvc: ['<', 50, true], cvf: ['<', 50, true], dlco: ['<', 30, true], fev1: ['<', 40, true, 'cf'], vems: ['<', 40, true, 'cf'], bsi: ['>', 8], faced: ['>', 5], cat: ['>', 21]}[name];
  if (!T || v === null) return {polarity: 'review'};
  const [op, limit, needsPct, onlyFor] = T;
  const finding = `${name.toUpperCase()} ${String(m[2])}${needsPct ? ' %' : ''}`;
  if (needsPct && !pct) return {polarity: 'review', finding, rule: 'Valor sin porcentaje del teórico: verificar'};
  const met = op === '>' ? v > limit : v < limit;
  if (!met) return {polarity: 'review', finding, rule: `${finding}: no cumple ${op}${limit}; otros criterios de gravedad no evaluados`};
  if (onlyFor && !env.pathologies.has(onlyFor)) return {polarity: 'review', finding, rule: `${finding}: umbral definido para fibrosis quística`};
  return {finding, rule: `${finding} (${op}${limit}${needsPct ? ' %' : ''})`};
}

const PATHOLOGY_LABEL = id => PATHOLOGIES.find(p => p[0] === id)?.[1].split(' (')[0] || id;
function catalogMatch(text, ctx, env) {
  const entry = WORSENING_CATALOG.find(c => c.re.test(text));
  if (!entry) return {polarity: 'review'};
  if (/(alergi|intoleran|evitar|contraindicad|reaccion adversa|\bram\b|suspendid|retirad)/.test(ctx.sentence)) return {polarity: 'review', finding: text, rule: `${entry.label}: mención de alergia, contraindicación o retirada (no implica uso actual)`};
  const relevant = entry.pathologies.filter(p => env.pathologies.has(p));
  if (relevant.length) return {finding: text, rule: `${entry.label}: incluido en el anexo SEFH para ${relevant.map(PATHOLOGY_LABEL).join(', ')}`};
  const review = [...entry.pathologies, ...(entry.reviewFor || [])];
  if (!env.pathologies.size) return {polarity: 'review', finding: text, rule: `${entry.label}: su pertinencia depende de la patología (no registrada)`};
  if ((entry.reviewFor || []).some(p => env.pathologies.has(p))) return {polarity: 'review', finding: text, rule: `${entry.label}: requiere valoración profesional`};
  return review.length ? null : {polarity: 'review', finding: text, rule: entry.label};
}
function ismpMatch(text, ctx) {
  const entry = ISMP_CATALOG.find(c => c.re.test(text));
  if (!entry) return {polarity: 'review'};
  if (/(alergi|intoleran|contraindicad|suspendid|retirad)/.test(ctx.sentence)) return {polarity: 'review', finding: text, rule: `${entry.label}: mención no implica uso actual`};
  return entry.core ? {finding: text, rule: `${entry.label} (${ISMP_CATALOG_VERSION})`} : {polarity: 'review', finding: text, rule: `${entry.label}: incluido en la lista MARC; verificar pauta/duración (${ISMP_CATALOG_VERSION})`};
}
function changePeriod(sentence) {
  const m = new RegExp(`hace ${NUM} (semanas?|dias?|meses?|anos?)`).exec(sentence);
  if (m) { const n = toNumber(m[1]), unit = m[2]; const inPeriod = unit.startsWith('mes') ? n <= 6 : !unit.startsWith('ano'); return inPeriod ? {finding: `Cambio hace ${n} ${unit}`, rule: 'Cambio dentro de los últimos 6 meses'} : {polarity: 'review', finding: `Cambio hace ${n} ${unit}`, rule: 'Cambio fuera del periodo de 6 meses'}; }
  if (/(recientemente|reciente|este mes|el (ultimo|pasado) mes|en (la|esta) (ultima )?(visita|consulta|revision)|desde la ultima (visita|consulta|revision)|ultimos (6|seis|tres|3|dos|2) meses|hoy|esta consulta)/.test(sentence)) return {rule: 'Cambio reciente (dentro de 6 meses)'};
  return {polarity: 'review', rule: 'Cambio de medicación sin fecha: verificar si es de los últimos 6 meses'};
}


// ---- Nuevo: conversión de reglas v2 al formato declarativo del núcleo común ----------------------------------------
const PATHOLOGY_RULES = {
  asthma: /\basma\b/, copd: /\b(epoc|enfermedad pulmonar obstructiva cronica|enfisema|bronquitis cronica|deficit de alfa-?1)/, crsnp: /(rinosinusitis cronica|poliposis nasal|polipos nasales|rsccpn)/,
  cf: /(fibrosis quistica|\bfq\b|mucoviscidosis)/, bronchiectasis: /bronquiectasi/, ipf: /(fibrosis pulmonar idiopatica|\bfpi\b)/,
  ild: /(\bepid\b|enfermedad pulmonar intersticial|neumopatia intersticial|fibrosis pulmonar(?! idiopatica))/, ph: /(hipertension (arterial )?pulmonar|\bhap\b|\bhtp\b)/
};

// Variables "de lista": la negación de UN elemento no demuestra ausencia de la variable → revisión (mejora metodológica
// respecto a v2.0, que proponía «No»). No altera ninguna regla de puntuación.
const LIST_VARIABLES = new Set(['respComorbidity', 'nonRespComorbidity', 'mentalDisorder', 'cognitiveSensory', 'alcoholDrugs', 'occupationalExposure', 'socioeconomic', 'complexHospitalMeds', 'worseningMeds', 'ismpHighRisk']);

const sentenceText = (doc, index) => { const s = doc.sentenceAt(index); return doc.t.slice(s.start, s.end); };
function shimCtx(doc, m) {
  const s = doc.sentenceAt(m.index), end = m.index + m[0].length;
  return {sentence: doc.t.slice(s.start, s.end), before: doc.t.slice(Math.max(s.start, m.index - 45), m.index), after: doc.t.slice(end, Math.min(s.end, end + 40)), sentenceBefore: doc.t.slice(Math.max(s.start, m.index - 80), m.index)};
}
const envOf = opts => ({pathologies: opts.pathologySet || new Set()});

/** Correcciones de extracción (no clínicas) sobre expresiones v2.0: «EQ-VAS» no es la escala VAS nasal del modelo. */
function patchRegex(varId, re) {
  if (varId !== 'severityOxygen') return re;
  return new RegExp(re.source.replace('\\b(snot-?22|vas|', '(?<!eq-)(?<!eq )\\b(snot-?22|vas|'), re.flags);
}

/** Convierte una regla v2 (on, negated, negatable, family, when) en una regla declarativa del núcleo. */
function convert(varId, r, i) {
  const rule = {
    id: `${varId}.${i + 1}`, re: patchRegex(varId, r.re), description: r.rule,
    ignoreNegation: r.negatable === false, ignoreFamily: r.family === false,
    value: (m, doc, opts) => {
      let w = {};
      if (r.when) { w = r.when(shimCtx(doc, m), m, envOf(opts)); if (w === null) return undefined; w = w || {}; }
      const pol = w.polarity || r.on, reason = w.rule || r.rule;
      if (pol === 'review') return {review: true, value: w.value ?? null, reason, finding: w.finding};
      const proposal = w.proposal || pol;
      if (proposal === 'set_age' || proposal === 'set_bmi') return {value: w.value, reason, finding: w.finding};
      return {value: proposal, reason, finding: w.finding};
    }
  };
  if (r.negatable !== false) rule.whenNegated = LIST_VARIABLES.has(varId) ? 'review' : (r.negated || 'no');
  return rule;
}

// ---- Clasificación de automatización y entrevista (sin inventar preguntas: el modelo nombra instrumentos) -----------
const SPEC = {
  pregnancyPuerperium: {resolution: 'extractable', interview: {category: 'clinical', question: '¿Está embarazada o en puerperio actualmente?', why: 'Criterio de prioridad automática 1 del modelo.'}},
  age: {resolution: 'extractable', kind: 'number', interview: {category: 'other', question: 'Confirme la edad actual del paciente.', why: 'Edad <18 años: derivación a otro circuito; ≥ umbral del modelo puntúa.'}},
  bmi: {resolution: 'extractable', kind: 'number', interview: {category: 'other', question: 'Confirme peso y talla recientes (IMC).', why: 'Puntúa según el umbral del modelo.'}},
  respComorbidity: {resolution: 'derivable', interview: {category: 'clinical', question: '¿Tiene otras patologías respiratorias que requieran medicación?', why: 'El criterio del modelo exige ≥2 patologías con tratamiento.'}},
  nonRespComorbidity: {resolution: 'extractable', interview: {category: 'clinical', question: '¿Qué otras enfermedades crónicas tiene y con qué tratamiento?', why: 'Comorbilidad con tratamiento farmacológico.'}},
  mentalDisorder: {resolution: 'extractable', interview: {category: 'clinical', question: '¿Tiene o ha tenido algún problema de salud mental en tratamiento?', why: 'Trastorno mental con tratamiento específico.'}},
  cognitiveSensory: {resolution: 'extractable', interview: {category: 'function', question: '¿Tiene dificultades de memoria, de visión o de audición que afecten al manejo de su medicación?', why: 'Deterioro cognitivo-sensorial (capacidad).'}},
  severityOxygen: {resolution: 'extractable', interview: {category: 'clinical', question: '¿Usa oxígeno en casa? Datos de gravedad según la patología (pruebas funcionales, escalas del modelo).', why: 'Criterios de gravedad definidos por patología.'}},
  nonAdherence: {resolution: 'extractable', interview: {category: 'adherence', instrument: 'TAI / Morisky-Green-Levine / MPR', question: 'Aplique el instrumento de adherencia indicado en el modelo.', why: 'La adherencia se evalúa con instrumento validado; no se sustituye por preguntas ad hoc.'}},
  worseningMeds: {resolution: 'extractable', interview: {category: 'clinical', question: 'Revise con el paciente si toma fármacos del anexo que pueden empeorar su patología respiratoria (incluida automedicación).', why: 'Incluye medicación no prescrita.'}},
  ismpHighRisk: {resolution: 'extractable', interview: {category: 'clinical', question: 'Revise la medicación completa en busca de medicamentos de alto riesgo.', why: 'Lista MARC (subconjunto local, pendiente de verificación).'}},
  pharmGoals: {resolution: 'manual', interview: {category: 'preferencesBarriers', question: 'Valore los objetivos farmacoterapéuticos acordados con el paciente y su grado de consecución.', why: 'Juicio profesional; el texto solo orienta.'}},
  polypharmacy: {resolution: 'derivable', interview: {category: 'clinical', question: 'Confirme el número de principios activos del tratamiento crónico actual.', why: 'El umbral se expresa en principios activos, no en envases ni formas.'}},
  complexHospitalMeds: {resolution: 'extractable', interview: {category: 'clinical', question: '¿Utiliza medicación de dispensación hospitalaria o vías/dispositivos complejos?', why: 'Complejidad de la medicación hospitalaria.'}},
  naiveHospitalTherapy: {resolution: 'derivable', interview: {category: 'clinical', question: '¿Es la primera vez que recibe un tratamiento de uso hospitalario?', why: 'Regla del modelo (EPOC: siempre Sí).'}},
  medicationChanges6m: {resolution: 'extractable', interview: {category: 'clinical', question: '¿Se le ha cambiado algún tratamiento respiratorio en los últimos 6 meses?', why: 'Ventana de 6 meses del modelo.'}},
  activeSmoking: {resolution: 'extractable', interview: {category: 'other', question: '¿Fuma actualmente?', why: 'Hábito tabáquico activo.'}},
  alcoholDrugs: {resolution: 'manual', interview: {category: 'other', question: '¿Cómo es su consumo de alcohol u otras sustancias?', why: 'Consumo problemático: valoración profesional.'}},
  occupationalExposure: {resolution: 'extractable', interview: {category: 'other', question: '¿Trabaja o ha trabajado expuesto a polvo, humos o sustancias irritantes?', why: 'Exposición laboral reiterada.'}},
  socioeconomic: {resolution: 'manual', interview: {category: 'socialSupport', question: '¿Tiene dificultades económicas o sociales que afecten a su tratamiento?', why: 'Determinante social: solo por entrevista/trabajo social.'}},
  qualityOfLife: {resolution: 'extractable', interview: {category: 'preferencesBarriers', instrument: 'EQ-5D-5L', question: 'Aplique el EQ-5D-5L (y EQ-VAS).', why: 'Instrumento indicado en el modelo.'}},
  hospitalUrgency: {resolution: 'derivable', interview: {category: 'clinical', question: '¿Cuántos ingresos y visitas a urgencias por problemas respiratorios ha tenido en el último año?', why: 'Recuento por periodo y causa.'}}
};

const VOCAB = ['fibrosis', 'bronquiectasias', 'oxigenoterapia', 'exacerbacion', 'polimedicado', 'adherencia', 'tratamiento', 'omalizumab', 'mepolizumab', 'benralizumab', 'dupilumab', 'hipertension', 'dislipemia', 'diabetes', 'fumador', 'exfumador', 'tabaquismo', 'embarazada', 'urgencias', 'ingresos', 'nebulizado', 'pirfenidona', 'nintedanib'];

export const variables = VARIABLES.map(v => ({
  id: v.id, label: v.label, dimension: v.dim, ...SPEC[v.id], rules: (RULES[v.id] || []).map((r, i) => convert(v.id, r, i)),
  windowMonths: v.id === 'medicationChanges6m' ? 6 : v.id === 'hospitalUrgency' ? 12 : undefined
}));

// ---- Utilización de recursos (≥2 ingresos y/o ≥2 urgencias por descompensación respiratoria, último año) ------------
const IN_PERIOD = /(ultimo ano|ultimos (12|doce) meses|este ano|en el ano|durante el ano|ultimos (6|seis|\d) meses|ultimo semestre)/;
const OUT_PERIOD = /(hace (\d+|un|dos|tres|cuatro|cinco) anos|en (19|20)\d\d|anos previos|anos anteriores|previamente|en el pasado|antecedentes? de)/;
const RESP_CAUSE = /(exacerbacion|descompensacion|agudizacion|reagudizacion|neumonia|respiratori|insuficiencia respiratoria|crisis (asmatica|de asma)|broncoespasmo|disnea|epoc|asma|infeccion respiratoria|bronquiectasias|hemoptisis)/;
const NON_RESP_CAUSE = /(fractura|traumat|cirugia|quirurgic|cardiolog|ictus|abdominal|urolog)/;
const UNC = /(sospech|posible|probable|dudos|a descartar|no se (puede )?descart|sin descartar|en estudio|a valorar|\?)/;

function utilizationMentions(doc, referenceDate) {
  const out = [], t = doc.t;
  const add = (m, kind, n, extraRule) => {
    const s = m.index, e = s + m[0].length, sent = sentenceText(doc, s);
    let period = IN_PERIOD.test(sent) ? 'in' : OUT_PERIOD.test(sent) ? 'out' : 'unknown';
    const c = coreContextOf(doc, s, e, {referenceDate});
    if (period === 'unknown' && c.date) { const w = evalWindow(c.date, 12, referenceDate); if (w === 'in' || w === 'out') period = w; }
    out.push({kind, n, period, cause: RESP_CAUSE.test(sent) ? 'resp' : NON_RESP_CAUSE.test(sent) ? 'other' : 'unknown', uncertain: UNC.test(sent) || c.uncertain, family: c.family, start: s, end: e, extraRule});
  };
  const scan = (re, fn) => { for (const m of t.matchAll(new RegExp(re.source, 'g'))) fn(m); };
  scan(new RegExp(`\\b${NUM}\\s+(?:ingresos?|hospitalizacion(?:es)?)\\b`), m => add(m, 'ingresos', toNumber(m[1])));
  scan(new RegExp(`\\b${NUM}\\s+(?:visitas?|consultas?|asistencias?|veces|ocasiones|episodios|atenciones)\\s+(?:a |en |al )?(?:el )?(?:servicio de )?urgencias\\b`), m => add(m, 'urgencias', toNumber(m[1])));
  scan(new RegExp(`\\b${NUM}\\s+urgencias\\b`), m => add(m, 'urgencias', toNumber(m[1])));
  scan(new RegExp(`\\b${NUM}\\s+(?:exacerbaciones|agudizaciones|reagudizaciones|descompensaciones)\\b([^.;]{0,60})`), m => {
    if (/(ingres|hospitaliz)/.test(m[2])) add(m, 'ingresos', toNumber(m[1]));
    else if (/urgencias/.test(m[2])) add(m, 'urgencias', toNumber(m[1]));
    else add(m, 'ambulatorias', toNumber(m[1]), 'Exacerbaciones sin ingreso ni urgencias documentados: no computan');
  });
  scan(/\b(?:sin|no ha (?:presentado|requerido|tenido|precisado)|ningun|ninguna|no precisa|no requiere|0)\s+(?<first>ingresos?|hospitalizacion(?:es)?|visitas? a urgencias|urgencias)(?<second> ni (?:visitas? a )?(?:urgencias|ingresos?|hospitalizacion(?:es)?))?/, m => {
    add(m, /urgencias/.test(m.groups.first) ? 'urgencias' : 'ingresos', 0);
    if (m.groups.second) add(m, /urgencias/.test(m.groups.second) ? 'urgencias' : 'ingresos', 0);
  });
  return out.filter(x => !x.family);
}
function utilizationProposal(doc, mentions, api) {
  if (!mentions.length) return [];
  const ev = x => evidenceOf(doc, x.start, x.end, null);
  const label = x => `${x.n} ${x.kind} · periodo: ${{in: 'último año', out: 'fuera del último año', unknown: 'no especificado'}[x.period]} · causa: ${{resp: 'respiratoria', other: 'no respiratoria', unknown: 'no especificada'}[x.cause]}`;
  const valid = mentions.filter(x => x.period === 'in' && x.cause !== 'other' && x.kind !== 'ambulatorias' && !x.uncertain);
  const supporting = mentions.map(x => ({text: ev(x).text, rule: x.extraRule || label(x)}));
  const positive = valid.filter(x => x.n >= 2 && x.cause === 'resp');
  const mk = (value, review, rule, x, reason) => api.derived('hospitalUrgency', {rule, value, review, reason, derived: false, evidence: ev(x), supporting});
  if (positive.length) return [mk('yes', false, 'hospitalUrgency.recuento', positive[0], '≥2 ingresos y/o ≥2 visitas a urgencias por causa respiratoria en el último año.')];
  const known = k => valid.some(x => x.kind === k && x.n < 2);
  if (known('ingresos') && known('urgencias') && !mentions.some(x => x.n >= 2 && x.period !== 'out' && x.cause !== 'other' && x.kind !== 'ambulatorias')) return [mk('no', false, 'hospitalUrgency.recuento', valid[0], '<2 ingresos y <2 visitas a urgencias en el último año.')];
  const why = mentions.some(x => x.n >= 2 && x.period === 'unknown') ? 'periodo no especificado' : mentions.some(x => x.n >= 2 && x.cause === 'unknown') ? 'causa no especificada' : 'información incompleta (ingresos o urgencias)';
  return [mk(null, true, 'hospitalUrgency.recuento', mentions[0], `Requiere revisión: ${why}.`)];
}

function pathologiesIn(doc) {
  const detected = [];
  for (const [id, re] of Object.entries(PATHOLOGY_RULES)) for (const m of doc.t.matchAll(new RegExp(re.source, 'g'))) {
    const c = coreContextOf(doc, m.index, m.index + m[0].length);
    if (!c.family && !c.negated && !c.uncertain && !c.noInfo) { detected.push(id); break; }
  }
  return detected;
}
/** Patologías respiratorias afirmadas en el texto (para proponer al formulario; nunca se aplican sin confirmación). */
export const detectPathologies = text => pathologiesIn(prepare(String(text || ''), {vocabulary: []}));

// ---- Adaptador ----------------------------------------------------------------------------------------------------
export const adapter = {
  id: 'cmo-respiratorio', name: 'CMO Respiratorio', version: ADAPTER_VERSION, vocabulary: VOCAB, variables,
  /** Patologías respiratorias afirmadas (no negadas, no familiares, no sospechadas) + las ya registradas en el formulario. */
  context(doc, o) {
    const detected = pathologiesIn(doc);
    return {pathologySet: new Set([...(o.pathologies || []), ...detected]), pathologiesDetected: detected};
  },
  derive({doc, meds, opts}, api) {
    const out = [];
    // Utilización de recursos
    out.push(...utilizationProposal(doc, utilizationMentions(doc, opts.referenceDate), api));
    // ≥2 patologías respiratorias (criterio del modelo exige tratamiento de cada una)
    const det = opts.pathologiesDetected || [];
    if (det.length >= 2) {
      const both = /\b(ambas|ambos|las dos|los dos|todas)\b[^.;]{0,25}(en tratamiento|en tto|tratad|con tratamiento)/.exec(doc.t);
      const names = det.map(id => PATHOLOGIES.find(p => p[0] === id)?.[1].split(' (')[0] || id).join(' + ');
      out.push(api.derived('respComorbidity', both
        ? {rule: 'respComorbidity.dos-patologias', value: 'yes', evidence: evidenceOf(doc, both.index, both.index + both[0].length, null), reason: `≥2 patologías respiratorias con tratamiento documentado (${names}).`, derived: true}
        : {rule: 'respComorbidity.dos-patologias', value: null, review: true, evidence: {text: names, matched: names, start: 0, end: 0, section: null}, reason: `≥2 patologías respiratorias mencionadas (${names}): verifique que cada una requiere medicación (criterio del modelo).`}));
    }
    // Regla del modelo: en EPOC, naïve a terapia hospitalaria = Sí en todos los casos
    if ((opts.pathologySet || new Set()).has('copd')) {
      const m = /\b(epoc|enfermedad pulmonar obstructiva cronica|enfisema|bronquitis cronica)\b/.exec(doc.t);
      if (m) out.push(api.derived('naiveHospitalTherapy', {rule: 'naiveHospitalTherapy.regla-epoc', value: 'yes', evidence: evidenceOf(doc, m.index, m.index + m[0].length, null), reason: 'Regla del modelo: en EPOC se marca Sí en todos los casos (no se dispone de medicamentos de uso hospitalario).', derived: true}));
    }
    return out;
  },
  /** Polifarmacia: solo se propone «Sí» si el recuento de PRINCIPIOS ACTIVOS activos alcanza el umbral; nunca «No» con listas posiblemente incompletas. */
  fromMeds(meds, api) {
    const n = meds.counts?.activePrinciples ?? 0;
    if (n < 6) return [];
    const first = meds.entries.find(e => e.status === 'active');
    return [api.derived('polypharmacy', {rule: 'polypharmacy.lista-medicacion', value: 'yes', review: false, reason: `${n} principios activos distintos con estado activo en la medicación listada (≥6).`, evidence: first ? evidenceOf({...api.doc}, first.start, first.end, null) : {text: '', matched: '', start: 0, end: 0, section: null}, supporting: meds.entries.filter(e => e.status === 'active').slice(0, 12).map(e => ({text: e.product, rule: 'principio activo'}))})];
  }
};

/**
 * Adaptador con análisis de incertidumbre ligado al caso (patologías, edad, IMC registrados). Usa calculate() ORIGINAL de
 * clinical.js como único motor de puntuación y prioridad: no hay reglas de clasificación nuevas.
 * Si hay demasiadas variables pendientes (>200 000 combinaciones) devuelve reliable:false; en ese caso la cota máxima
 * que ya calcula el propio modelo (calculate().maxPossibleTotal) sigue siendo la referencia.
 */
export function withCase(form = {}) {
  const domain = Object.fromEntries(VARIABLES.map(v => [v.id, v.type === 'age' ? ['adult', 'pediatric'] : v.type === 'bmi' ? ['set'] : ['yes', 'no']]));
  return {
    ...adapter,
    uncertainty: {
      domain, levelOrder: ['P3', 'P2', 'P1'],
      evaluate: values => { const r = calculate({...form, values: {...values}, adultClinic: form.adultClinic !== false}); return {score: r.total, level: r.calculatedPriority ?? r.priority}; }
    }
  };
}
export const ISMP = ISMP_CATALOG_VERSION;
void WORSENING_CATALOG;
