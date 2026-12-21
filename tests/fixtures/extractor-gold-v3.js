// Banco sintético adicional (v3): 30 casos con referencia manual, TOTALMENTE FICTICIOS (ningún dato procede de historias reales).
// Separación de conjuntos: «dev» (12 casos) se usó para ajustar el adaptador; «eval» (18 casos) se redactó antes de ejecutar
// el adaptador sobre ellos y NO se ha utilizado para ajustar reglas (ver docs/EVALUACION_EXTRACTOR_V3.md).
// Codificación idéntica a extractor-gold.js: 'yes'/'no' (en pharmGoals 'yes' = alcanzados), {age}/{bmi}, 'review' (debe quedar
// para revisión, también menciones solo familiares), ausente = sin información. La referencia se fijó por criterio clínico
// a partir del texto y de las definiciones del modelo, no de la salida del extractor. No es validación clínica externa.
const dev = (id, title, pathologies, text, gold) => ({id, set: 'dev', title, pathologies, text, gold});
const ev = (id, title, pathologies, text, gold) => ({id, set: 'eval', title, pathologies, text, gold});
export const GOLD_V3 = [
  dev('D01', 'Negación con enumeración y adversativa', [], 'Paciente de 58 años. No presenta HTA ni dislipemia, aunque sí diabetes mellitus tipo 2 en tratamiento con metformina.', {age: {age: 58}, nonRespComorbidity: 'yes'}),
  dev('D02', 'Antecedente familiar y no fumadora', [], 'Mujer de 44 años. Antecedentes familiares: madre con EPOC y hermano con asma. La paciente no fuma.', {age: {age: 44}, activeSmoking: 'no'}),
  dev('D03', 'Diagnóstico descartado', [], 'Varón de 61 años. Se descarta fibrosis pulmonar tras TC. Sin otras patologías respiratorias.', {age: {age: 61}, respComorbidity: 'no'}),
  dev('D04', 'Tratamiento suspendido', ['asthma'], 'Mujer de 50 años con asma. Se suspendió el tratamiento con enalapril por tos.', {age: {age: 50}, worseningMeds: 'review'}),
  dev('D05', 'Erratas', [], 'Varón de 63 años. Fumadro activo de 15 cigarrillos al día. Oxigenoterapia domiciliaria.', {age: {age: 63}, activeSmoking: 'yes', severityOxygen: 'yes'}),
  dev('D06', 'Contradicción tabáquica', [], 'Varón de 55 años, fumador activo de 10 cigarrillos al día. En la entrevista refiere que es exfumador desde hace años.', {age: {age: 55}, activeSmoking: 'review'}),
  dev('D07', 'Abreviaturas', ['copd'], 'Varón 67 a. IMC 28,1. EPOC GOLD E. HTA, DM2 y ERC en tto. TAI 38.', {age: {age: 67}, bmi: {bmi: 28.1}, nonRespComorbidity: 'yes', severityOxygen: 'yes', nonAdherence: 'yes', naiveHospitalTherapy: 'yes'}),
  dev('D08', 'Ingresos y urgencias último año', ['asthma'], 'Mujer de 39 años con asma. En el último año, dos ingresos por exacerbación de asma y una visita a urgencias.', {age: {age: 39}, hospitalUrgency: 'yes'}),
  dev('D09', 'Ingresos antiguos', ['copd'], 'Varón de 70 años con EPOC. Tres ingresos por neumonía hace 4 años. En el último año sin ingresos ni urgencias.', {age: {age: 70}, hospitalUrgency: 'no', naiveHospitalTherapy: 'yes'}),
  dev('D10', 'Polifarmacia en principios activos', [], 'Mujer de 72 años. Tratamiento crónico: 7 principios activos.', {age: {age: 72}, polypharmacy: 'yes'}),
  dev('D11', 'Recuento de fármacos no equivale a principios activos', [], 'Varón de 66 años. Toma 8 fármacos.', {age: {age: 66}, polypharmacy: 'review'}),
  dev('D12', 'Puntos de corte límite', ['copd'], 'Varón de 59 años con EPOC. TAI 45. CAT 21.', {age: {age: 59}, nonAdherence: 'no', severityOxygen: 'review', naiveHospitalTherapy: 'yes'}),

  ev('E01', 'Informe completo de asma grave', ['asthma'], 'Mujer de 41 años con asma grave en tratamiento con dupilumab (pluma precargada) desde hace dos años. IMC 26,3. HTA con enalapril. Ansiedad en tratamiento con escitalopram. No fumadora. Buena adherencia (TAI 51). Sin exposición laboral. Dos ingresos por exacerbación de asma en el último año. Objetivos farmacoterapéuticos no alcanzados.', {age: {age: 41}, bmi: {bmi: 26.3}, nonRespComorbidity: 'yes', mentalDisorder: 'yes', nonAdherence: 'no', activeSmoking: 'no', occupationalExposure: 'no', hospitalUrgency: 'yes', complexHospitalMeds: 'yes', pharmGoals: 'no', naiveHospitalTherapy: 'no', worseningMeds: 'yes'}),
  ev('E02', 'Informe mínimo', [], 'Mujer, 31 años.', {age: {age: 31}}),
  ev('E03', 'Embarazo', ['asthma'], 'Gestante de 28 semanas con asma. IMC 24,0.', {bmi: {bmi: 24}, pregnancyPuerperium: 'yes'}),
  ev('E04', 'Prueba de embarazo negativa', ['asthma'], 'Mujer de 29 años con asma. Test de embarazo negativo.', {age: {age: 29}, pregnancyPuerperium: 'no'}),
  ev('E05', 'Negación de hábitos tóxicos', [], 'Varón de 48 años. Niega tabaquismo. Niega consumo de alcohol y otras drogas.', {age: {age: 48}, activeSmoking: 'no', alcoholDrugs: 'no'}),
  ev('E06', 'Sospecha no confirmada', [], 'Mujer de 52 años. Posible depresión, pendiente de valoración por psiquiatría.', {age: {age: 52}, mentalDisorder: 'review'}),
  ev('E07', 'Solo antecedentes familiares', [], 'Varón de 36 años. Padre fallecido por EPOC y fumador. Hermana con depresión.', {age: {age: 36}, activeSmoking: 'review', mentalDisorder: 'review'}),
  ev('E08', 'Fibrosis quística con umbral específico', ['cf'], 'Varón de 24 años con fibrosis quística. FEV1 35 % del teórico. IMC 19,5. Tratamiento con elexacaftor/tezacaftor/ivacaftor.', {age: {age: 24}, bmi: {bmi: 19.5}, severityOxygen: 'yes'}),
  ev('E09', 'FEV1 bajo en EPOC: umbral no aplicable', ['copd'], 'Varón de 68 años con EPOC. FEV1 35 % del teórico.', {age: {age: 68}, severityOxygen: 'review', naiveHospitalTherapy: 'yes'}),
  ev('E10', 'Caída de FVC y DLCO en fibrosis pulmonar', ['ipf'], 'Mujer de 71 años con fibrosis pulmonar idiopatica en tratamiento con nintedanib. Descenso de FVC de 12 % en el último año.', {age: {age: 71}, severityOxygen: 'yes'}),
  ev('E11', 'Medicación de alto riesgo', [], 'Varón de 77 años. Anticoagulado con acenocumarol. Insulina glargina. Tramadol si dolor.', {age: {age: 77}, ismpHighRisk: 'yes'}),
  ev('E12', 'Alergia a fármaco (no es tratamiento)', ['asthma'], 'Mujer de 33 años con asma. Alergia a ibuprofeno.', {age: {age: 33}, worseningMeds: 'review'}),
  ev('E13', 'Calidad de vida con instrumento', [], 'Varón de 62 años. EQ-5D-5L con problemas moderados en movilidad. EQ-VAS 45.', {age: {age: 62}, qualityOfLife: 'yes'}),
  ev('E14', 'Cambio de tratamiento reciente y antiguo', [], 'Mujer de 57 años. Se cambia el inhalador hace 2 meses.', {age: {age: 57}, medicationChanges6m: 'yes', complexHospitalMeds: 'review'}),
  ev('E15', 'Cambio antiguo', [], 'Mujer de 57 años. Se cambia el inhalador hace 2 años.', {age: {age: 57}, medicationChanges6m: 'review', complexHospitalMeds: 'review'}),
  ev('E16', 'Informe largo con secciones', ['copd'], 'MOTIVO DE CONSULTA: revisión.\nANTECEDENTES PERSONALES: Varón de 73 años con EPOC. HTA, dislipemia y fibrilación auricular en tratamiento. Exfumador desde hace diez años.\nANTECEDENTES FAMILIARES: madre con asma.\nTRATAMIENTO ACTUAL: tiotropio/olodaterol, apixaban, bisoprolol, atorvastatina, enalapril, omeprazol, metformina, furosemida.\nEVOLUCIÓN: sin ingresos ni urgencias en el último año.', {age: {age: 73}, nonRespComorbidity: 'yes', activeSmoking: 'no', worseningMeds: 'yes', ismpHighRisk: 'yes', polypharmacy: 'yes', hospitalUrgency: 'no', naiveHospitalTherapy: 'yes'}),
  ev('E17', 'Variables solo por entrevista', [], 'Mujer de 46 años. Consulta de revisión sin otros datos clínicos.', {age: {age: 46}}),
  ev('E18', 'Adherencia: MPR y expresión clínica contradictoria', [], 'Varón de 64 años. MPR 0,92. Refiere olvidos frecuentes de las tomas.', {age: {age: 64}, nonAdherence: 'review'})
];
