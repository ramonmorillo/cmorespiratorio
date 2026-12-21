# Evaluación del extractor v3 (CMO Respiratorio) — diciembre de 2026

**Alcance y límites (léase primero).** Todos los casos son **sintéticos** (textos ficticios redactados por el equipo de desarrollo, sin historias clínicas reales). La referencia («gold») la fija un criterio clínico aplicado al texto y a las definiciones del modelo, no la salida del extractor, pero **la redactó el mismo equipo que el extractor**: hay riesgo de sobreajuste y de sesgo de redacción. Los tamaños son pequeños (40 casos, ≈880 decisiones). Estas cifras **no constituyen validación clínica** ni permiten extrapolar rendimiento a textos reales de Diraya; sirven como prueba de regresión y de comparación relativa entre versiones.

## Qué se compara
- **v1.1.0** (congelado en `tests/fixtures/extractor-v1.1.0.js`), **v2.0.0** (`src/extractor.js`, fijado por hash, sin cambios) y **v3** (`src/extractor-v3/`, CMO Clinical Extractor 1.0.0 + adaptador).
- Mismo arnés (`tests/extractor-eval.js`, parametrizado con `cases`; comportamiento por defecto idéntico) y mismas reglas de lectura: *propuesta firme* = estado verde (explícita y consistente) sin revisión pendiente; ámbar/rojo/gris = no firme.
- Casos: A–J (ya usados para desarrollar v2.0), **Dev v3** (12 casos, usados para ajustar) y **Eval v3** (18 casos, redactados antes de ejecutar el adaptador sobre ellos).

## Resultados (`npm run eval:v3`)
| Conjunto | Versión | Sensibilidad detección | VPP detección | F1 | FN | FP | Firmes correctas/esperadas | Firmes indebidas | Errores negación | Errores puntuación | ms/caso |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A–J (10, desarrollo previo) | v1.1.0 | 45.0 % (36/80) | 100.0 % | 62.1 | 44 | 0 | 32/69 | 2 | 2 | 4 | 0.5 |
| A–J (10, desarrollo previo) | v2.0.0 | 98.8 % (79/80) | 100.0 % | 99.4 | 1 | 0 | 68/69 | 0 | 0 | 0 | 2.3 |
| A–J (10, desarrollo previo) | v3 | 98.8 % (79/80) | 100.0 % | 99.4 | 1 | 0 | 54/69 | 0 | 0 | 0 | 7.1 |
| Dev v3 (12) | v1.1.0 | 62.5 % (20/32) | 100.0 % | 76.9 | 12 | 0 | 18/28 | 1 | 1 | 2 | 0.1 |
| Dev v3 (12) | v2.0.0 | 100.0 % (32/32) | 100.0 % | 100.0 | 0 | 0 | 28/28 | 1 | 0 | 1 | 0.3 |
| Dev v3 (12) | v3 | 100.0 % (32/32) | 100.0 % | 100.0 | 0 | 0 | 22/28 | 0 | 0 | 0 | 1.4 |
| Eval v3 (18, no usados para ajustar) | v1.1.0 | 51.8 % (29/56) | 100.0 % | 68.2 | 27 | 0 | 27/47 | 0 | 1 | 0 | 0.2 |
| Eval v3 (18, no usados para ajustar) | v2.0.0 | 98.2 % (55/56) | 98.2 % | 98.2 | 1 | 1 | 46/47 | 2 | 0 | 2 | 0.3 |
| Eval v3 (18, no usados para ajustar) | v3 | 100.0 % (56/56) | 100.0 % | 100.0 | 0 | 0 | 41/47 | 0 | 0 | 0 | 1.3 |
| Total (40) | v1.1.0 | 50.6 % (85/168) | 100.0 % | 67.2 | 83 | 0 | 77/144 | 3 | 4 | 6 | 0.1 |
| Total (40) | v2.0.0 | 98.8 % (166/168) | 99.4 % | 99.1 | 2 | 1 | 142/144 | 3 | 0 | 3 | 0.3 |
| Total (40) | v3 | 99.4 % (167/168) | 100.0 % | 99.7 | 1 | 0 | 117/144 | 0 | 0 | 0 | 1.1 |


Definiciones: sensibilidad = variables con información en la referencia en las que el extractor produjo algo (firme o para revisión); VPP = detecciones con información en la referencia; F1 = 2TP/(2TP+FP+FN) (sobre detección, no sobre exactitud del valor); *firmes correctas/esperadas* = propuestas firmes con el valor de la referencia; *firmes indebidas* = propuesta firme donde la referencia exige revisión o no hay dato; *errores de puntuación* = variables con puntos distintos a la referencia si se confirmaran todas las propuestas firmes (puntuación calculada siempre por `clinical.js` original).

## Lectura honesta
1. **Lo que mejora v3 frente a v2.0.0:** cero propuestas firmes indebidas (v2.0.0: 3), cero errores de puntuación (v2.0.0: 3), un FP clínicamente relevante menos (v2.0.0 leía «EQ-VAS 45» como VAS nasal de gravedad y proponía «Sí» en gravedad), no atribuye al paciente un antecedente solo familiar (E07), reconoce «se suspendió» (pretérito) como tratamiento suspendido (D04; defecto del léxico, corregido en el DS), y propone polifarmacia a partir del recuento de principios activos de una lista de medicación (E16), siempre como propuesta derivada pendiente de confirmación.
2. **Lo que empeora (a propósito):** las propuestas *firmes* correctas bajan de 142/144 a 117/144. Las 27 restantes siguen detectadas pero pasan a **ámbar** (requieren confirmación): variables derivadas por regla (p. ej. EPOC ⇒ naïve a terapia hospitalaria = Sí, ≥2 patologías respiratorias, polifarmacia por lista) y variables de juicio profesional/entrevista (objetivos farmacoterapéuticos, consumo de alcohol/drogas, situación socioeconómica), que el núcleo común nunca marca como verdes ni confirmables en bloque. Es una decisión de seguridad (principio del encargo: ninguna información incierta se convierte en decisión sin confirmación), no un defecto; aumenta el trabajo de confirmación.
3. **Coste:** ≈1 ms/caso (v2.0.0: ≈0,3 ms); 500 repeticiones de un párrafo (~50 kB) < 4 s en la prueba.
4. **Contaminación parcial del conjunto «Eval v3»:** tras la primera ejecución se (a) corrigieron **5 errores de redacción de la referencia** (E01: naïve «No» no estaba anotado y faltaba worseningMeds; E08 y E10: se había anotado un valor no sustentado por el texto; E14 y E15: «inhalador» ⇒ `review` de complexHospitalMeds, coherente con el caso C de A–J) y (b) se corrigió el defecto del EQ-VAS detectado en E13. Por tanto, **Eval v3 no es un conjunto ciego estricto**. Una evaluación ciega real exige casos redactados por otras personas y, después, textos reales desidentificados con aprobación del comité.
5. **Techo de la medida:** sensibilidad/VPP ≈100 % en conjuntos pequeños y redactados por el mismo equipo indican que no se han roto casos conocidos, no que el rendimiento real sea ese.

## Regresión de la clasificación
`tests/fixtures/calc-snapshot.json` guarda total, pendientes, cota máxima y prioridad (original) de las 40 referencias; `tests/extractor-v3.test.js` verifica que `calculate()` devuelve exactamente lo mismo, y `tests/assessment.test.js` mantiene los hashes de `src/clinical.js` y `src/extractor.js`. Ningún peso, punto de corte, regla de clasificación ni criterio de prioridad automática se ha modificado.

## Pendiente
- Integración del panel de revisión (confirmar/corregir/rechazar/localizar/deshacer, contadores, entrevista, incertidumbre) con v3 en `src/app.js`: **no realizada en esta rama**; el panel actual sigue usando v2.0.0 (`analyzeTextV3()` ofrece una vista compatible para conmutarlo).
- Catálogos ISMP/MARC y diccionario de fármacos: `[PENDIENTE: revisión por farmacéutico de hospital]`.
- Validación clínica con textos reales desidentificados: `[PENDIENTE: protocolo y aprobación]`.
