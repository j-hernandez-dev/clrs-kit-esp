# Contrato de precisión del análisis algorítmico · v1

Bloque 1. Punto de partida: CLRS Kit Español 2.1.2, commit `62985c1`, Node.js
24.16.0 en Windows. El contrato se aplica al [motor de análisis](complexity.md),
no a la semántica del lenguaje. Esta auditoría no modifica las reglas de inferencia.

## Qué se afirma

La unidad de evaluación es **función, escenario, dominio y medidas de entrada**.
Se analiza trabajo bajo el modelo de costos CLRS, no segundos, memoria ni
latencia del sistema. Un resultado Θ expresa un orden ajustado, no un número
exacto de instrucciones. Los costos de línea y las fórmulas exactas requieren
sus propias pruebas.

Para cada vector de tamaños admisible `s`, sea `D(s)` la familia no vacía de
entradas que cumplen las precondiciones y `C(x)` el trabajo de una ejecución.
El mejor caso es el mínimo de `C` en `D(s)` y el peor, su máximo, cuando
existen. Un caso base de tamaño fijo no prueba un mejor caso constante para
tamaños crecientes. Las dimensiones son independientes salvo relación justificada.
Por ejemplo, `n = Longitud(A)` y `m = Longitud(B)` no implican `n = m`.

| Afirmación | Mejor caso | Peor caso |
|---|---|---|
| O(f) | Existe una entrada con costo ≤ c·f(s). | Toda entrada cuesta ≤ c·f(s). |
| Ω(f) | Toda entrada cuesta ≥ c·f(s). | Existe una entrada con costo ≥ c·f(s). |
| Θ(f) | Se justifican ambas direcciones para el mínimo. | Se justifican ambas direcciones para el máximo. |

Las constantes son positivas, independientes de la entrada y válidas para
todos los tamaños suficientemente grandes del dominio declarado. La existencia
exige una familia realizable para esos tamaños, no una sola medición. Las
condiciones del camino, los efectos de las llamadas y las mutaciones deben ser
compatibles. Si sólo se justifica una dirección, se conserva exclusivamente
esa cota. El techo del peor caso puede acotar el mejor; el piso del mejor puede
acotar el peor. Ninguna de esas transferencias basta por sí sola para afirmar Θ.

### Obligaciones de comunicación

- **Terminación:** no publicar un techo finito incondicional si la terminación
  de las entradas cubiertas por ese techo no está justificada. Distinguir no
  terminación demostrada de falta de prueba. Agotar un presupuesto de pasos
  sólo deja la medición inconclusa.
- **Condiciones:** conservar medida, hipótesis y alcance. Una conclusión
  condicionada nunca cuenta como Θ incondicional. Si falta evidencia, informar
  la cota válida o «no determinado». Un error semántico no es una cota.
- **Notación:** el campo histórico `O(...)` no identifica la dirección.
  Se interpreta junto con `outcome`, confianza, tipo de cota y condiciones.
  `verified` por sí solo tampoco significa Θ. El informe y la cabecera deben
  coincidir con la función y el escenario de la cobertura.
- **Independencia:** el motor no puede consultar el catálogo ni identificar
  algoritmos por su nombre. Los órdenes de referencia se justifican por el
  algoritmo, no por el informe, el ajuste numérico ni la instantánea anterior.

## Línea base inicial

| Corpus | Mejor Θ | Peor Θ | Ambos Θ | Contradicciones detectadas |
|---|---:|---:|---:|---:|
| [Referencias](../../test/fixtures/complexity-reference-baseline.json) | 77/83 | 72/83 | 72/83 (86,7 %) | 0 |
| [Variantes](../../test/fixtures/complexity-variants-baseline.json) | 26/30 | 24/30 | 24/30 (80 %) | 0 |

Los 226 escenarios son contrastes sobre dos corpus relacionados, no 226
algoritmos independientes. Los [casos por resultado](../../test/fixtures/complexity-outcomes.js)
caracterizan aparte 31 programas, incluidos errores semánticos y no terminación;
no se suman al denominador de aciertos. La selección inicial de 41 archivos de
análisis produjo 327 pruebas correctas y una expectativa desactualizada:
`OPCIONAL(n, detener)` admite `detener = 1` para todo n grande (mejor Θ(1)).
La recurrencia sola no fuerza el descenso; el informe sólo demuestra O(n)
para el peor caso. Se corrigió la expectativa, no el motor.

### Muestreo diferencial

Semillas 1–1500 de cada generador. Los contrastes cuentan combinaciones de
familia de entrada y cota, no programas adicionales.

| Familia | Semillas | Fuentes distintas por texto | Con contraste | Sin afirmación | Contrastes consistentes |
|---|---:|---:|---:|---:|---:|
| Ciclos | 1500 | 1447 | 1425 | 75 | 12 612 |
| Recursión | 1500 | 259 | 1495 | 5 | 11 845 |

No se observaron contradicciones. Esta prueba sólo contrasta el piso del
mejor caso y el techo del peor. No comprueba que los extremos se alcancen.
La suite habitual ejecuta 80 y 40 semillas respectivamente, no las 3000.

## Límites reproducibles, fuera de la puntuación

Los [controles negativos](../../test/complexity.precision.test.js) comprueban
que el banco **rechaza** las conclusiones siguientes. Que pasen estos controles
no significa que el motor esté corregido.

| Bloque | Programa | Conclusión en la auditoría inicial | Justificación del objetivo |
|---|---|---|---|
| 7–8 | `B = A`, escritura en `B[n*n-1]` dentro de `mientras i < Longitud(A)` | Θ(n) | Para n ≥ 1, la primera vuelta deja longitud n²; i avanza de uno en uno: Θ(n²). |
| 9 | `FALSO y COSTOSA(A) > 0` y `VERDAD o COSTOSA(A) > 0` | Θ(n) | No se evalúa la llamada: Θ(1). |
| 10 | n repeticiones de `Copiar([1, 2, 3])` | Θ(n²) | Cada llamada recorre tres elementos: Θ(n) en total. |

El primer control dejó de arrojar Θ(n) en el bloque 7. Desde el
[bloque 8](#efectos-de-mutación-y-estabilidad-de-medidas--bloque-8)
se exige Θ(n²) en ambos escenarios.

Al resolver cada defecto, conservar el programa y exigir el resultado correcto
en una prueba de regresión. No añadir excepciones a los catálogos.

El bloque 3 sustituye el comparador numérico de órdenes de la auditoría
inicial. El bloque 4 complementa los marcadores de ubicación con unidades
de trabajo de biblioteca, incluido el recorrido de `Copiar(A)`.

## Métricas multidimensionales · bloque 2

```sh
npm run report:complexity-quality
npm run --silent report:complexity-quality -- --json
```

El [informe](../../scripts/complexity/report-quality.mjs) analiza las fuentes actuales,
no calcula aciertos leyendo las instantáneas. Es de sólo lectura. Si se incumple
el contrato de alguno de los dos catálogos, informa la infracción y devuelve
un código distinto de cero. Un error inesperado de análisis interrumpe la
ejecución. No se publica una puntuación global que compense una pérdida de
solidez con una mejora de velocidad.

### Cómo interpretar los resultados

[Las métricas](../../test/support/ComplexityQualityMetrics.js) separan los catálogos.
Para cada uno, se informa el mejor y el peor caso por separado y el conjunto
de escenarios. Cada tasa contiene `numerator`, `denominator` y `percent` (un decimal;
`null` si no hay denominador). Se cuentan escenarios, no mediciones de tamaños.

| Dimensión | Numerador / denominador o unidad |
|---|---|
| Exactitud | Θ correcta sin condiciones / escenarios. La tasa conjunta exige Θ en **ambos** escenarios del mismo algoritmo. |
| Solidez observada | Cotas útiles / (cotas útiles + afirmaciones refutadas). No contar abstenciones como aciertos. Una tasa del 100 % sólo describe lo contrastado. |
| Cobertura útil | Θ, O u Ω incondicionales y compatibles con la evidencia / escenarios. Una O holgada puede ser útil sin ser exacta. |
| Generalización | Pares que conservan Θ en ambos escenarios / pares cuyo original alcanzó ambas Θ **en esta ejecución**. Se listan pérdidas y ganancias; varias variantes pueden compartir original. |
| Terminación local | Funciones con progreso demostrado / funciones con ciclo o recurrencia analizados. La tasa de decisión incluye además la no terminación demostrada. |
| Incertidumbre | Escenarios desconocidos, condicionados o no verificables / escenarios. Una contradicción se cuenta aparte. Cada código explicativo cuenta como máximo una vez por escenario; puede haber varios o ninguno. |
| Rendimiento | Tiempo total, p50, p95 y máximo del análisis de costo por programa. Los percentiles usan el rango superior entero. El JSON incluye el cambio neto de heap en bytes por muestra. |

La incertidumbre se calcula con el resultado del motor además de la clasificación
del oráculo. Por ejemplo, si la terminación es condicional pero no hay fórmula
publicable (`O(?)`), aquí aparece como condicionado, no como desconocido.
La terminación combina los estados de los ciclos de la función objetivo y su
perfil recursivo una vez por función. Se prioriza no terminación, luego
condicional, desconocida y por último terminación demostrada. No aplica si
no hay ninguno de esos mecanismos; un error semántico se excluye. No se
deduce terminación por medir una ejecución ni se certifican todos los llamados.

### Lectura inicial con el motor 2.1.2

| Corpus | Exactitud por escenario | Solidez observada | Cobertura útil | Incertidumbre | Terminación local demostrada |
|---|---:|---:|---:|---:|---:|
| Referencias | 149/166 | 162/162 | 162/166 | 4/166 | 79/81 |
| Variantes | 50/60 | 53/53 | 53/60 | 7/60 | 26/30 |

Se conservan ambas Θ en 24 de 30 pares de 22 originales distintos.
La matriz de caracterización se informa aparte: 16 funciones con terminación
demostrada y dos con no terminación de 28 aplicables. Los cuatro controles
negativos aportan ocho escenarios fuera de la puntuación. El muestreo
diferencial tiene otro denominador y se ejecuta por separado.

En el JSON v1, comparar `references`, `variants`, `generalization`,
`characterization` y `controls` por identificador y escenario. La sección
`performance` es observacional: una muestra por fuente de los dos catálogos,
sin precalentamiento, sólo construcción y ejecución del visitante con el AST
ya validado. No incluye análisis sintáctico, semántica, oráculos ni presentación.
El recolector puede producir deltas negativos; no son picos de memoria. Comparar
varias corridas con la misma plataforma, versión de Node y carga similar.
No se imponen umbrales de tiempo ni se guardan mediciones en las líneas base.

## Oráculo matemático independiente · bloque 3

El [oráculo](../../test/support/AsymptoticOrderOracle.js) contrasta **el orden
publicado frente al esperado**, no deduce el costo del algoritmo ni verifica
por sí solo que una implementación lo alcance. Sólo recibe árboles de la
[gramática de notaciones](../../test/support/AsymptoticNotation.js) y el
dominio declarado. No importa el motor, cuenta pasos, consulta la línea base
ni decide por muestreo o tolerancia.

- `dimensions` lista medidas positivas independientes, por defecto `["n"]`.
  `variables(size)` sólo alimenta el contraste empírico. Aunque todos los
  ejemplos usen dos arreglos de igual longitud, `n·m` y `n²` son incomparables:
  en las familias `m = n²` y `n = m²` el cociente se invierte.
- `definitions` expresa identidades afines del problema. En el MCD recursivo
  la medida `n` representa a `b`. En mezcla y partición `r = p + n - 1`
  por tratarse de un intervalo inclusivo. Se cancela primero
  `(q - p) + (r - q) = r - p = n - 1`; un índice auxiliar sin cancelar no
  se convierte en tamaño de entrada.
- Los coeficientes y exponentes se operan como racionales exactos a partir
  de las cifras escritas: `n^1.005` crece más que `n`. Una base decimal
  aproximada como `1.618034` se compara como tal, no como prueba de que
  coincida con un número irracional.
- Por cada dimensión `x`, los productos se comparan en el orden
  `(x!)^f · b^x · x^p · log(x)^q · log(log(x))^r · …`. Se admiten, entre
  otros, exponentes racionales de polinomios, exponenciales de base racional
  positiva con pendiente entera y factoriales con desplazamiento entero fijo.
  Los logaritmos de base fija mayor que uno sólo difieren por constantes.
  Una resta no afín sólo pierde el sustraendo si es de orden estrictamente menor
  de manera uniforme.
- En sumas positivas finitas se conservan los términos no dominados.
  Para demostrar una inclusión basta que cada término esté acotado por uno
  del otro lado en todas las dimensiones. Para refutarla se exige separación
  estricta o una dimensión que supere todos los términos contrarios manteniendo
  las demás fijas y suficientemente grandes. No encontrar una dominación
  término a término no refuta la cota: `nm ≤ (n² + m²)/2` es un ejemplo.

En el JSON de calidad, `cases[].symbolic` conserva el resultado. La dirección
de la afirmación (Θ, O u Ω) se comprueba por separado.

| `relation` | `comparison` | Significado |
|---|---:|---|
| `equivalent` | 0 | Se demuestran las dos inclusiones. |
| `smaller` / `larger` | −1 / 1 | Inclusión propia en el sentido indicado, no sólo un cociente en la diagonal. |
| `incomparable` | null | Se refutan ambas inclusiones. Contradice una cota incondicional en ese dominio. |
| `unverified` | null | Prueba insuficiente. `reason` identifica el límite, por ejemplo una cancelación posible, una dimensión sin declarar o un presupuesto agotado. |
| `not-applicable` | null | No se dispone de un orden afirmado comparable. |

El [corpus del oráculo](../../test/asymptotic.oracle.test.js) comprueba
órdenes cercanos, cambios de escala, independencia y abstenciones. Los
[controles de integración](../../test/complexity.precision.test.js) verifican
que las mediciones compatibles no sustituyan la prueba matemática. Se
conservan los resultados de los dos catálogos del bloque 2 sin reescribir
las instantáneas.

## Oráculo empírico · bloque 4

El [banco de medición](../../test/support/EmpiricalComplexityOracle.js)
ejecuta con CLRS VM, y desde cero, cada invocación. Las entradas y el estado
global se reconstruyen por muestra. Se acota también la inicialización,
pero su costo no se atribuye a la función.

### Unidades y límites

- `steps`: los pasos de la llamada: instrucciones, condiciones e incrementos, incluidos los
  de las funciones que llama.
- `work`: lo que trabajan las bibliotecas. Lo cuenta CLRS VM mientras ejecuta: una unidad por
  elemento de entrada para `Copiar`, `Invertir`, `Unir` y `Ordenar`, que suma también
  sus comparaciones.
  `Contiene` e `IndiceDe` cuentan las posiciones consultadas; `Insertar` y `Eliminar`,
  las desplazadas. En cadenas se cuentan los caracteres leídos y los escritos: la longitud
  de la entrada para conversiones de mayúsculas/minúsculas, recorte, división y comprobación
  numérica; además, lo que se escribe nuevo en una sustitución; hasta el primer carácter
  distinto para prefijo/sufijo, y la longitud del resultado para `Subcadena`. Son unidades de trabajo CLRS, no instrucciones de la CPU. Las primitivas constantes como `Longitud` no añaden recorridos.
- El costo es la suma. El presupuesto predeterminado es de 3 000 000 por
  invocación. Sólo `returned` permite medir. `exhausted` y `error` no
  demuestran no terminación ni refutan por sí mismos una cota. Es un banco
  para casos locales controlados, no un entorno de ejecución arbitraria.
  No se simulan la entrada interactiva ni la GUI.

### Qué decide una serie

El [contraste](../../test/support/EmpiricalGrowth.js) requiere tres o más
tamaños positivos, distintos y crecientes, todos con pasos positivos y
notaciones evaluables. Para cada punto calcula `r = ln(pasos) − ln(f)`.
Comprueba la mayor subida (O), la mayor bajada (Ω) o ambas (Θ) entre
**todos** los pares ordenados de tamaños. Mantener el mínimo y el máximo
previos permite hacerlo en tiempo lineal.

1. Dentro de una tolerancia multiplicativa de 1,6: `consistent`. No prueba Θ.
2. Para `contradiction`, el desvío entre extremos debe superar la tolerancia
   y un punto interior debe separar dos tramos con desvío en la misma
   dirección de al menos √1,6 cada uno, sin una inversión mayor que 1,6.
3. Si al contrastar un piso los dos últimos cocientes `Δpasos/Δf` positivos
   se mantienen o caen por un factor no mayor que 1,6, un término aditivo
   podría explicar la desviación. La evidencia es insuficiente. Se registra
   `unverifiable`, igual que para picos, saltos aislados y muestras incompletas.
   No se recortan prefijos ni se imputan mediciones.

En las cinco referencias de dos dimensiones, además de la diagonal
(`joint`), se varía cada medida manteniendo la otra en el menor tamaño.
Los generadores reciben las dimensiones en el orden de `domain.dimensions`.
Se exige compatibilidad en todos los perfiles. Si el propio Θ de referencia
no explica la ejecución, el contrato bloquea el resultado sin imputárselo
al analizador. `cases[].empirical` conserva los perfiles, las mediciones y
los veredictos del catálogo y de la afirmación.

### Resultados reproducibles

Con las entradas del bloque 4, las 83 referencias y 30 variantes aportan
226 escenarios, 246 series y 1230 mediciones, sin cambiar las líneas base.
En el muestreo diferencial habitual (80 semillas de ciclos y 40 de recursión),
898 contrastes son compatibles, 53 agotan presupuesto y 14 tienen tendencia
inestable; cero contradicciones y errores. Las 3000 semillas del bloque 1
son un registro histórico con otra metodología. La semilla 37 de ciclos
ejemplifica por qué no se debe confundir un término transitorio grande con
un piso falso. Los inconclusos no suman aciertos. Un error de ejecución hace
fallar el muestreo, por separado de las contradicciones.

El [corpus específico](../../test/complexity.empirical.test.js) incluye
recorridos de biblioteca, picos interiores, presupuestos, aislamiento y
agregación.

## Pruebas metamórficas y adversariales · bloque 5

Una transformación metamórfica cambia la forma del programa preservando su
comportamiento y el **orden** de trabajo en el dominio indicado. No exige
igual número de instrucciones. Por ejemplo, asignar el retorno a una
variable temporal añade una operación por salida, no un recorrido nuevo.

```sh
node --test test/complexity.metamorphic.test.js
npm run report:complexity-metamorphic
npm run report:complexity-metamorphic -- --case insertion-sort --rule return-temporary
npm run report:complexity-metamorphic -- --count 10 --seed 1 --json
npm run report:complexity-metamorphic -- --count 1 --seed 2 --case recursion-2 --rule for-while
```

El [informe](../../scripts/complexity/report-metamorphic.mjs) es de sólo lectura.
Sin opciones ejecuta referencias y controles. `--count` añade esa cantidad
de semillas **por generador** (ciclos y recursión) desde `--seed`. `--case` y
`--rule` filtran los pares. Una selección vacía es error. El JSON v1
separa los grupos e incluye el identificador, regla, número de comparaciones
de comportamiento, escenarios y ejemplos no estables. Una ejecución
incompleta o un cambio de comportamiento impide validar el par y da salida
distinta de cero. En modo exploratorio los hallazgos del analizador se
informan sin abortar; `--strict` sólo acepta estabilidad o ganancia, por lo
que también rechaza los controles negativos al seleccionarlos.

### Generación y validación

El [catálogo](../../test/fixtures/complexity-metamorphic-catalog.js) usa once
referencias de desarrollo, no las variantes reservadas. Las
[reglas](../../test/support/ComplexityTransformations.js) actúan sobre el
primer punto aplicable de una función elegida, usando el AST, tokens y
símbolos del lenguaje. Se trabaja con los programas controlados del banco,
no con documentos de usuario. Cada regla se aplica por separado.

| Regla | Invariante |
|---|---|
| `rename-local` | Renombra sólo las ocurrencias del mismo símbolo local, con un nombre fresco. |
| `return-temporary` | Evalúa la expresión de retorno una sola vez en el mismo punto. |
| `reverse-comparison` | Intercambia identificadores o literales numéricos simples e invierte el comparador. No permuta llamadas. |
| `guard-identity` | `VERDAD y (guarda)` conserva la evaluación de la guarda de un `si` o `mientras`. |
| `for-while` | Explicita el inicializador, la prueba del límite en cada vuelta y el avance ascendente o descendente del `para`. |

El [comparador](../../test/support/ComplexityMetamorphic.js) ejecuta ambas
formas sobre copias independientes de las mismas entradas (tamaños 4, 8,
16 y 32). Usa las familias del catálogo y sus perfiles por eje, o las cinco
familias diferenciales. En recursión generada transforma el auxiliar `R` y
observa la entrada pública `F`. Se contrastan retorno, argumentos finales,
identidad del arreglo devuelto respecto a los argumentos y secuencia de
`escribir`. Un fallo, 50 000 pasos agotados o más de 128 marcos no
demuestran equivalencia ni no terminación. Estas comprobaciones finitas
sirven para rechazar transformaciones defectuosas, no para demostrar que dos
programas arbitrarios son equivalentes.

El contraste estático compara el mejor y el peor caso **por separado** con
el oráculo matemático. Un cambio de Θ a O del mismo orden pierde evidencia
pero no contradice el orden. Un piso superior al techo opuesto sí es una
contradicción. Una medida incomparable o sin prueba no se iguala por texto.
Se registra además la terminación local. Cuando hay un Θ de referencia,
se contrasta cada lado con él para distinguir un supuesto acierto que en
realidad ya era falso. Dos abstenciones no cuentan como estabilidad.

### Reducción y línea base de hallazgos

Para conflictos, refutaciones, pérdidas y cambios de cota se intentan
eliminar grupos de sentencias hermanas del original y **regenerar** la
variante con la misma regla. Se conservan la función objetivo, las
declaraciones utilizadas y las salidas de recursión directa. Se descartan
eliminaciones inválidas o que cambien la conducta observada. Sólo se acepta
una reducción si el par es más corto y reproduce los mismos estados,
direcciones, órdenes y terminación de ambos escenarios. La búsqueda es
determinista, acotada por `--max-attempts` (32 candidatos por defecto; 0
la desactiva), sin garantía de mínimo global. El par reducido es un
reproductor del síntoma, no una nueva referencia matemática.

| Grupo | Observación al introducir el banco |
|---|---|
| Desarrollo | 38 pares: 36 estables y dos pérdidas. En inserción el retorno temporal deja O(n²) en vez de Θ(n²) para el peor caso. En la suma recursiva por índice la identidad lógica oculta la prueba de terminación y ambas Θ(n). |
| Controles negativos | Tres conflictos de orden (los dos cortocircuitos y la suma de un literal) y una refutación del orden inicial frente al Θ conocido (escritura por alias frente a escritura directa). Los cuatro controles continúan fuera de la puntuación. |
| Exploración, semillas 1–10 de cada generador | 86 pares: 48 estables, 8 pérdidas en funciones recursivas y 30 inconclusos. No es una estimación de precisión sobre algoritmos independientes. |

Las [pruebas](../../test/complexity.metamorphic.test.js) comprueban los
controles, reproducen los ejemplos reducidos y detectan nuevas pérdidas en
las referencias por identificador, regla y escenario. Ninguno de estos
pares se añade a los denominadores de los bloques anteriores.

## Representación intermedia y normalización semántica · bloque 6

La [IR por función](../../src/complex/ir/FunctionIR.js) es una vista de
evidencia para el análisis, no una segunda sintaxis de CLRS. Se construye
por análisis, sin caché global. Conserva referencias a las definiciones,
lecturas, condiciones, ciclos e incrementos originales. El CFG, las llamadas
y la tabla de costos siguen indexados por el AST fuente. El informe cuenta
la asignación de un temporal y las operaciones de su expresión donde se
escribieron: equivalencia de orden asintótico no significa igualdad de
costos por línea.

| Evidencia | Regla y límite |
|---|---|
| Expresiones y comparaciones | Se omiten agrupaciones para reconocer operandos y se orienta la relación respecto al índice: `n >= i` y `i <= n` describen el mismo límite. No se reordenan los cálculos, no se convierte `n + 0` en `n` si se desconoce el tipo y no se acepta una cota que dependa del propio índice. |
| Guardas | Sólo en posición lógica se eliminan dobles negaciones y neutros de `y` y `o` a ambos lados. `VERDAD y P` conserva la evaluación de `P`; `FALSO y P` no es esa regla. La condición fuente sigue identificando las decisiones de cada camino. |
| Temporales | Una definición y una lectura contiguas en el mismo bloque, sin más menciones en la función, permiten seguir una cadena de copias hasta el retorno o una guarda simple de `si`. Se cuentan también los parámetros. Una copia únicamente devuelta no invalida el origen ordenado del arreglo. No se propagan llamadas arbitrarias ni se sustituye la condición de un `mientras` por una expresión calculada una sola vez. |
| Ciclos | Se comparte la evidencia de entrada de `para` y su expansión con asignación previa, prueba inclusiva y avance final unitario en la dirección correcta. Para reconocer la expansión se descartan, entre otros, lecturas, llamadas no modeladas y escrituras adicionales al índice o a las dependencias del límite. El hecho de entrada a escala no demuestra por sí mismo ni el número de vueltas ni la terminación. |

Las [pruebas de normalización](../../test/complexity.normalization.test.js)
incluyen un AST congelado, correspondencia de líneas y llamadas, temporales
no sustituibles y ciclos en ambos sentidos. Las reglas no dependen del
nombre de la función, del algoritmo ni de las semillas del banco.

### Contraste con el bloque 5

Mismo comando `npm run report:complexity-metamorphic -- --count 10 --seed 1`,
128 pares y 2120 ejecuciones. Las cuatro entradas adversariales se mantienen
separadas: tres conflictos y una refutación.

| Grupo | Estables antes → después | Pérdidas antes → después | Inconclusos antes → después |
|---|---:|---:|---:|
| Desarrollo (38 pares) | 36 → 38 | 2 → 0 | 0 → 0 |
| Generados (86 pares) | 48 → 53 | 8 → 0 | 30 → 33 |

En inserción, la copia devuelta recupera Θ(n²) en el peor caso. En la suma
recursiva, la guarda con identidad recupera la terminación y Θ(n) en ambos
escenarios. De las ocho pérdidas exploratorias, cinco pasan a estabilidad.
En las semillas recursivas 5, 6 y 8 la variante recupera el peor caso, pero
el mejor sigue desconocido en **ambas** formas; el par es inconcluso.
Los 155 originales y variantes de estos dos grupos se contrastaron por
identificador, escenario y terminación: sólo cambiaron esas diez variantes.

Como contraste adicional, `--seed 11 --count 20 --max-attempts 0` produjo
159 pares **generados**: 129 estables y 30 inconclusos, sin pérdidas ni
conflictos en 3180 ejecuciones. No se vuelven a sumar los pares fijos.

No se ajustaron los oráculos ni las líneas base. En el informe de calidad
se mantienen 72/83 referencias y 24/30 variantes con Θ en ambos escenarios,
246 series y 1230 mediciones sin violaciones del contrato. No se extrapola
el resultado de desarrollo al resto del lenguaje.

### Muestreo ampliado con el oráculo del bloque 4

`npm run report:complexity-differential -- --count 1500 --seed 1`
(también por separado con `--family ciclos` y `--family recursion`).
Se observaron cero contradicciones y cero errores de ejecución.

| Familia | Semillas | Fuentes distintas | Con contraste | Consistentes | Presupuesto agotado | Tendencia inestable |
|---|---:|---:|---:|---:|---:|---:|
| Ciclos | 1500 | 1447 | 1398 | 11 526 | 683 | 411 |
| Recursión | 1500 | 259 | 1451 | 11 412 | 433 | 0 |

«Con contraste» cuenta semillas; las tres columnas finales cuentan
contrastes de cotas por familia de entrada. Los 1527 inconclusos no forman
parte de los 22 938 consistentes. A diferencia del bloque 1, se descartan
las series incompletas o inestables. El muestreo no prueba exactitud.
En un contraste estático separado, las 1706 fuentes distintas conservaron
el resultado de terminación local y, por escenario, el tipo de cota, la
notación y las condiciones del motor previo. Son los originales generados,
no sus reescrituras metamórficas.

## Memoria abstracta y análisis de alias · bloque 7

El [dominio de referencias](../../src/complex/abstract-domain/ReferenceMemory.js)
distingue el nombre local de la región que identifica al contenedor.
El [análisis por sitio](../../src/complex/control-flow/ReferenceAnalysis.js)
reutiliza el grafo de control de cada función y modela el bloque global por
separado. Se consulta en `report.references` (no enumerable) con los nodos
originales: `relation(sitio, izquierda, derecha)`, `receiver(destino)` para
la última dimensión escrita y `argument(expresión)` para un argumento.

| Relación | Uso permitido |
|---|---|
| `must` | La única referencia es la misma región no resumida. Si `B = A`, una prueba de `i < Longitud(A)` también protege `B[i]`. |
| `may` | Hay una coincidencia posible, por ejemplo después de una rama o entre parámetros compatibles. Puede invalidar hechos, nunca justificar que dos longitudes sean iguales. |
| `none` | No se detecta una referencia común en el dominio modelado. Una copia escalar no prueba identidad de contenedor. |

- Se unen las alternativas de las ramas y de las aristas de vuelta hasta un
  punto fijo. La reasignación de un nombre no reescribe el objeto anterior.
  Un sitio de creación repetido en un ciclo no certifica identidad de sus
  instancias. El retorno interrumpe la propagación por ese camino.
- Las celdas distinguen índices constantes y escrituras a índice variable.
  En `M[i][j]` se modifica la fila, no necesariamente la longitud de `M`. Su
  contenido sí cambia, también si se escribe con otro nombre de la fila, como
  `q = M[0]`.
- Los corchetes que declara un parámetro no bastan: el lenguaje no los
  comprueba, y `F(M[])` puede leer `M[i][j]`. Los [niveles de cada arreglo](../../src/complex/control-flow/ArrayRanks.js)
  se deducen de cómo se usa, también en las funciones que lo reciben o que
  devuelven una de sus filas.
  Los literales crean contenedores. `Copiar` crea uno por cada arreglo que
  contiene su argumento, a cualquier nivel: ninguna fila se comparte con el
  original, y las que coincidían en él coinciden en la copia. Un puntero de
  `clrs.lib.mem` sí sigue llevando al mismo bloque. `Agregar`,
  `Eliminar`, `Insertar`, `Ordenar` e `Invertir` devuelven el contenedor recibido.
- Un arreglo global que usa una función puede ser el mismo que recibe por
  un parámetro. Escribir en una de sus posiciones cambia ese arreglo, no uno
  local, y quien llama a la función cuenta con ese cambio aunque ocurra en
  otra función a la que esta llame.
- Una escritura `B[e] = v` no alarga A si `e < Longitud(A)`, aunque B pueda
  ser A: si son el mismo arreglo, la posición ya existe.
- Los retornos que proceden de parámetros se instancian en cada llamada.
  Las obligaciones de escritura siguen el origen del parámetro y las
  referencias del llamador. En `PON(B, k)`, con `B = A`, se puede comprobar
  `k < Longitud(A)`. Una reasignación local a `[]` rompe la relación.
- Los costos por línea permanecen en el AST original. Si un límite leído
  en cada vuelta puede cambiar, el informe y el modelo de iteraciones
  comparten el diagnóstico `CLRS_ITERATION_BOUND_MUTATED` y la evidencia
  de la escritura o llamada. No se infiere no terminación.

### Resultados y límites

La [regresión de alias](../../test/complexity.references.test.js) comprueba
que con `n = Longitud(A)`, `B = A` y `B[n * n - 1] = 0` dentro del recorrido
de `A` el runtime da 16, 64, 256 y 1024 vueltas para tamaños 4, 8, 16 y
32. Antes se certificaba Θ(n) en ambos escenarios. Ahora ambos accesos,
directo y por alias, quedan sin cota demostrada y sin garantía de
terminación. La referencia sigue siendo Θ(n²); esa demostración corresponde
al bloque 8. El caso sigue fuera de la puntuación.

Con las semillas 1–10 del informe metamórfico se conservan los 38 pares
estables de desarrollo y los 53 estables y 33 inconclusos de exploración.
En los cuatro controles negativos, una refutación pasa a inconclusa y
permanecen los tres conflictos de los bloques 9 y 10. Los 113 casos de
referencia y variantes mantienen los resultados por escenario y terminación
del bloque 6. No se modifican oráculos, objetivos matemáticos ni líneas base.

Para verificar el índice de una escritura se conservan las cotas afines
de asignaciones con `Piso` y divisiones por constantes positivas, no una
igualdad inventada. Con longitud positiva, un índice que sólo desciende
desde `Piso(Longitud(A) / 2)` es menor que la longitud. Empezar en `Longitud(A)`
no ofrece esa garantía, ni por acceso directo ni por alias.

Comparación estática con el bloque 6 (semillas 1–1500 de cada familia):
no cambian las 259 fuentes recursivas y cambian 32 de las 1447 de ciclos.
El motor clasifica 35 escenarios adicionales como exactos sin perder ninguno
de los anteriores. Demuestra terminación local en 1447 casos de ciclos
frente a 1444. En tres escenarios ya sin cota, el estado pasa de condicionado
a desconocido porque se resuelve la terminación, no el costo.
El contraste diferencial de las 32 fuentes que cambiaron produjo 257
contrastes consistentes en 31 fuentes, 18 inconclusos y ninguna contradicción
ni error. La semilla 466 no ofreció una cota contrastable. No son 35 nuevas
demostraciones independientes del orden exacto ni una repetición empírica
de las 3000 semillas.

El dominio limita las alternativas por referencia a 24, la profundidad de
celdas a 6 y el trabajo por grafo a 64 veces su número de bloques. Si se
agota un límite no se usa un estado parcial como prueba de independencia.
La recursión o una cadena de llamadas no resuelta puede dejar referencias
desconocidas. Los resúmenes no especializan el cuerpo para cada llamador
ni reconstruyen todas las mutaciones de celdas anidadas entre funciones.
La estabilidad temporal de las medidas es un problema distinto de la
identidad de los contenedores.

## Efectos de mutación y estabilidad de medidas · bloque 8

[MeasureStability](../../src/complex/iteration/MeasureStability.js) registra
las escrituras que pueden cambiar la longitud de cada región. El visitante
combina esos efectos con el contexto de hechos de la instrucción. El mismo
análisis corregido llega al conteo, la trayectoria, la terminación y los
costos por escenario. No se modifica el programa ni se ejecuta para inferir
su complejidad.

### Longitud de entrada, captura y consulta

- `n = Longitud(A)` captura un valor. Una escritura posterior en `B`, si
  `B = A`, puede modificar tanto `Longitud(A)` como `Longitud(B)`, pero no `n`.
- Una escritura dentro de rango conserva la longitud. Puede invalidar
  hechos sobre el contenido. Reordenar una fila no redimensiona la matriz.
- Las llamadas conservan el sitio, el parámetro afectado y, para filas de
  parámetros matriz, la secuencia de índices que lleva al receptor. Se
  distingue la posibilidad de escribir de la certeza de hacerlo. Una
  obligación del tipo `k < Longitud(X)` no demuestra por sí sola que se llegue
  a ejecutar `X[k] = v`.

### Prueba para un límite que se estabiliza

En un recorrido desde cero, de paso +1, con guarda `i < Longitud(A)` o
`para i = 0 hasta Longitud(A) - 1`, considérese una o varias escrituras
obligatorias en índices enteros fijos `k₁, …, kᵣ` de esa misma región.
No debe haber salidas anticipadas, efectos de tamaño no resueltos ni
dependencias de esos índices que se recalculen en el cuerpo.

Si la longitud de entrada L es cero, no se entra. Si es positiva, la
primera vuelta deja la longitud en `max(L, k₁ + 1, …, kᵣ + 1)`. Repetir
las mismas escrituras es idempotente respecto de esa longitud. El contador
avanza una unidad y su distancia al nuevo límite decrece hasta cero.
Se reutiliza el analizador de progresiones con el límite estabilizado.

En el control de alias, `L = n` y `k = n * n - 1`, por lo que para n ≥ 1
el máximo es n². El costo por vuelta es constante. El análisis demuestra
**Θ(n²) en ambos escenarios**, tanto en acceso directo como por alias.
La [prueba de ejecución](../../test/complexity.references.test.js) contrasta
16, 64, 256 y 1024 vueltas para tamaños 4, 8, 16 y 32. El control sigue
fuera de la puntuación de los catálogos.

### Alcance y validación

La [suite de mutaciones](../../test/complexity.mutations.test.js) cubre
además llamadas lineales, capturas antes y después del cambio, escrituras
en filas, ciclos sucesivos y el efecto de una vuelta sobre la siguiente.
Un índice recalculado como `Longitud(A)`, una escritura condicional, un alias
sólo posible o una mezcla de efectos no acreditan el máximo anterior.
Sin prueba suficiente se conserva `CLRS_ITERATION_BOUND_MUTATED`: no es
una prueba de divergencia. No se intenta resolver en general un recorrido
interno con distintos costos en la primera vuelta y en las siguientes.

Queda para el bloque 10 la sustitución del costo paramétrico de biblioteca:
con una variable local llamada `n`, el costo propio de `Copiar(A)` puede
quedar sin resolver aunque se demuestre que escribir en la copia no altera
el límite del ciclo sobre A.

El [informe de calidad](../../scripts/complexity/report-quality.mjs)
conserva 72/83 referencias y 24/30 variantes con Θ en ambos escenarios,
sin contradicciones en los 215 escenarios contrastables. Con semillas
1–10 se mantienen los 38 pares de referencia estables, 53 generados
estables y 33 inconclusos. El control de alias cambia de inconcluso a
estable; los tres conflictos de cortocircuito y suma de literal siguen
pendientes en los bloques 9 y 10.

La comparación estática con el bloque 7 (semillas 1–1500 por familia)
conserva la terminación local, el tipo de cota, la notación y las condiciones
de las 1447 fuentes distintas de ciclos y las 259 recursivas. No es un
nuevo contraste empírico de las 3000 semillas. La semilla 175 protege el
caso descendente: `k ≤ Longitud(A) - 1` se propone como invariante y se verifica
al terminar una vuelta, en vez de presuponerlo o descartarlo por escribir
en el arreglo.

## Evaluación semántica de expresiones y cortocircuito · bloque 9

[ExpressionEvaluation](../../src/complex/ir/ExpressionEvaluation.js) separa
el valor lógico del trabajo necesario para calcularlo. En `x y z` se evalúa
`z` sólo si `x` es verdadero; en `x o z`, sólo si es falso. El valor
desconocido del analizador no es el literal CLRS `NULO`. Los grupos y `no`
conservan el orden. La proyección de guardas del bloque 6 no reescribe el AST.

Si `COSTOSA(A)` recorre un arreglo de longitud n, sin salida anticipada:

| Expresión | Mejor | Peor | Motivo |
|---|---|---|---|
| `FALSO y COSTOSA(A) > 0` | Θ(1) | Θ(1) | Se omite la derecha. |
| `VERDAD o COSTOSA(A) > 0` | Θ(1) | Θ(1) | Se omite la derecha. |
| `COSTOSA(A) > 0 y FALSO` | Θ(n) | Θ(n) | El resultado es falso, pero se ejecutó la izquierda. |
| `b y COSTOSA(A) > 0`, con bandera libre | Θ(1) | Θ(n) | Hay entradas del mismo tamaño para ambos recorridos. |

Los argumentos se recorren de izquierda a derecha antes de la llamada
exterior, incluidos los argumentos de una instrucción sin GUI. Se conservan
los sitios originales de llamada, también en índices de escritura y lectura.
Cada llamada del lado derecho lleva las condiciones que permiten alcanzarla.
Si una es imposible, no aporta costo, recursión ni una mutación de longitud
en ese sitio. Una llamada que aún es posible puede invalidar la estabilidad
de una medida aunque no esté garantizada en la cota inferior.

Las [cotas por testigo](../../src/complex/scenario/ExecutionBounds.js) incluyen
las llamadas obligatorias por abajo y todas las posibles por arriba. El mismo
criterio rige en los prefijos de `si / sino si` y las cabeceras de ciclo,
incluida la última evaluación. Una asignación local sólo decide la guarda si
el estado de entrada en ese punto conserva el valor. La autorrecursión
condicional distingue la salida sin llamada del descenso recursivo; una
salida opcional no demuestra por sí misma un mejor caso constante.
No se resuelven en general todas las correlaciones entre guardas ni todas
las combinaciones de múltiples autorreferencias opcionales.

### Contraste con el bloque 8

Las [pruebas de evaluación](../../test/complexity.evaluation.test.js) incluyen
un programa que registra el orden y número de llamadas mediante
escrituras en un arreglo. Ambos controles de cortocircuito pasan de la
afirmación incorrecta Θ(n) a Θ(1) en los dos escenarios. No se suman al
catálogo: se mantienen 72/83 referencias y 24/30 variantes con Θ en ambos
escenarios y ninguna contradicción en los 215 escenarios contrastables.

Con semillas 1–10, los 38 pares de referencia permanecen estables; de los
86 generados, 53 son estables y 33 inconclusos. De los cuatro controles
adversariales, tres son estables. Queda el conflicto de `Copiar([1, 2, 3])`
para los contratos paramétricos de biblioteca del bloque 10.
La comparación estática con el bloque 8 (semillas 1–1500 por familia)
conserva terminación, tipo de cota, notación y condiciones en las 1447 fuentes
distintas de ciclos y 259 recursivas. No equivale a ejecutar las 3000 semillas.

## Contratos paramétricos de la biblioteca estándar · bloque 10

El [catálogo](../../src/standard-library/StandardLibraryCatalog.js) conserva
la familia de costo y el efecto simbólico de cada operación. La consulta
genérica sin argumentos conserva sus fórmulas históricas. Al analizar un
programa, [LibraryCallContracts](../../src/complex/LibraryCallContracts.js)
instancia el trabajo propio en cada sitio con la información anterior a la
llamada. Se aplican las unidades del bloque 4, no tiempos de CPU, memoria
asignada ni el costo de todas las operaciones internas de V8.

| Familia | Medida y límites |
|---|---|
| `Copiar` | Los elementos de todos los niveles de su argumento. Si no contiene otros arreglos, su longitud: Θ(n). Una matriz recibida cuesta O(n + m), con n filas y m celdas en total; no se afirma Θ porque una fila que esté en varias posiciones se copia una sola vez. Si no se conoce el tamaño de lo que contiene, sólo queda la cota inferior. El espacio de la copia sigue la misma medida; el analizador no calcula el costo en memoria. |
| `Invertir`, `Unir` | Longitud exterior del primer argumento. `Longitud` consulta la longitud en tiempo constante. |
| `BuscarBinario` | Logaritmo de la longitud, en el mejor y en el peor caso: siempre llega hasta donde estaría el primero. |
| `Rellenar` | La cantidad. Si el valor es un arreglo, cada posición recibe una copia, y se suman los elementos de todos sus niveles. De un parámetro que puede ser un arreglo o no, sólo se afirma la cantidad como cota inferior. |
| `Mapear`, `Filtrar`, `Reducir`, `Alguno`, `Todos`, `IndiceSi` | Lo que cuesta la función que reciben, con cada elemento ([cómo](complexity.md#funciones-que-reciben-otras)). Si no se sabe cuál es, el costo es desconocido, y tampoco se supone que no cambie un arreglo ni que termine. |
| `Asegurar`, `ObtenerError`, `EscribirError`, `LanzarError`, `TerminarPrograma` | Constante. Las dos últimas, y `Asegurar` si su condición no se cumple, salen además de la función y de quien la llamó ([cómo](complexity.md#errores)). |
| `Intentar` | Lo que cuesta la función que recibe, también si falla. Si no se sabe cuál es o con qué se la llama, el costo es desconocido, y tampoco se supone que no cambie un arreglo ni que termine. |
| `EmpiezaCon`, `TerminaCon` | Como mucho, la longitud del texto que se busca: paran en el primer carácter distinto. Con un texto escrito ahí, constante. |
| `Reemplazar`, `ReemplazarPrimero` | La longitud de la cadena, y la del texto nuevo cada vez que se escribe. Con uno escrito ahí, Θ(n). Con uno que también varía, O(n·m) y O(n + m): cuántas veces aparece el viejo depende de los datos. |
| `IndiceDe`, `Contiene` | Prefijo examinado: desde una posición hasta el arreglo completo. Los testigos uniformes sin escrituras permiten demostrar coincidencia inmediata o ausencia. |
| `UltimoIndiceDe` | Sufijo examinado: lo mismo, desde el final. |
| `Insertar`, `Eliminar` | Sufijo desplazado según el índice, incluidos índices negativos. Una posición desconocida no demuestra un recorrido completo. |
| `Ordenar` | Para tamaño variable, recorrido lineal y cota superior del catálogo n log n. No se supone el mismo número de comparaciones para todas las entradas. |
| `Subcadena` | Longitud del resultado de `slice`, con final exclusivo, ajuste de índices y recorte. Un rango acotado puede ser constante sin conocer su longitud exacta. |
| Demás recorridos de texto | Longitud de la entrada. Se cuentan unidades UTF-16 después de interpretar los escapes. |
| `Comparar` | Las longitudes de las dos cadenas. |
| `Repetir`, `RellenarInicio`, `RellenarFin` | La longitud del resultado: la de la cadena por la cantidad, o la mayor entre la cadena y el ancho. La cantidad es lo que vale justo antes de la llamada; si depende de un dato, el costo queda desconocido. |
| `LeerEnteroEnBase`, `CodificarUTF8`, `DecodificarUTF8` | Longitud de la cadena o del arreglo de bytes. |
| Archivos | `AnexarTexto` y `SobrescribirArchivo` miden el contenido, y `EscribirBytes`, el arreglo. `LeerArchivo`, `LeerBytes`, `CopiarArchivo` y `MoverArchivo` cuestan lo que mida el archivo, así que su costo queda desconocido: el análisis no usa la ruta como sustituto del tamaño externo ni abre el archivo. |

Los nombres cortos n, m, … sólo se asignan al presentar el orden. La
expresión conserva `Longitud(A)` y `Longitud(B)` por separado: con arreglos
independientes, copiar B en cada vuelta sobre A cuesta Θ(n·m); copiar
`[1, 2, 3]` en ese mismo ciclo cuesta Θ(n). El recorrido de `Copiar(A)` y
el de `Unir` en `Unir(Copiar(A), "")` se cobran una vez cada uno. El marcador
algebraico de longitud conserva el tamaño al pasar datos por una función
auxiliar; no convierte un arreglo CLRS en un número.

Los alias comparten las ampliaciones demostradas; la copia conserva su
longitud exterior. Las escrituras inciertas, las reasignaciones entre
vueltas y los escapes pueden impedir una sustitución. No se deduce el
ancho de una fila a partir del número de filas: una matriz literal estable
permite usar un índice fijo o un ancho uniforme demostrado. Sin evidencia
suficiente se conserva una cota o un resultado desconocido.

Convertir un valor, compararlo o escribirlo cuenta 1, también si es un arreglo:
`ACadena(A)`, `ANumero(s)` y `escribir A` son operaciones elementales.

Las [pruebas de contratos](../../test/complexity.library.test.js) contrastan
también `Unir`, `Copiar` e `Invertir` con lo que cuenta CLRS VM al ejecutarlas, y
[otra prueba](../../test/library.costs.test.js) lo hace con las 106 funciones: ninguna
entrada cuesta más que el peor caso ni menos que el mejor, y alguna los alcanza. Que ese
trabajo crece como el tiempo de verdad lo comprueba el SDK.

### Contraste con el bloque 9

El control `sum-literal` pasa de Θ(n²) a Θ(n) en ambos escenarios y
coincide con la sustitución de la llamada por 3. Los cuatro controles de
auditoría quedan estables y fuera del denominador de precisión. Se
conservan 72/83 referencias y 24/30 variantes con Θ en ambos escenarios,
sin contradicciones en los 215 escenarios contrastables. La comparación
estática de las semillas 1–1500 de cada familia no cambia el tipo de
cota, la notación, las condiciones ni la terminación local de las 1447
fuentes distintas de ciclos y las 259 recursivas. Esta comparación no
equivale a una nueva ejecución empírica de las 3000 semillas.

## Dominio abstracto relacional avanzado · bloque 11

[Octagon](../../src/complex/abstract-domain/Octagon.js) razona sobre
escalares numéricos actuales con desigualdades `±x ±y ≥ c` o `> c`.
Cada símbolo tiene dos signos en una matriz de diferencias. El cierre
transitivo acumula holguras y conserva la estrictitud de cualquier eslabón;
el cierre fuerte combina cotas unarias. Dos desigualdades opuestas pueden
probar igualdad. Una diagonal positiva, o cero estricto, demuestra que el
camino no tiene estados. Una consulta sin prueba conserva ambas opciones.

- El entorno simbólico del CFG mantiene estas relaciones separadas de las
  expresiones históricas del costo. Una copia con desplazamiento introduce
  una igualdad; `i = ±i + c` traslada las cotas. Una lectura, una asignación
  opaca y el ensanchamiento descartan información sobre los valores
  sustituidos. Proyectar después del cierre conserva consecuencias entre
  símbolos no modificados. La unión toma la cota más débil común a todos
  los predecesores alcanzables, también en una unión phi.
- Las guardas del flujo y el informe usan el mismo criterio. Por ejemplo,
  tras `a < b y b <= c y c <= d`, la rama `d <= a` no se ejecuta.
  Cambiar el primer `<` por `<=` permite la igualdad y obliga a mantenerla.
  El análisis respeta el cortocircuito y el costo de evaluar la guarda.
  Si se prueban cero vueltas, un retorno del cuerpo no puede evitar el
  trabajo posterior; se conservan inicialización y comprobación de entrada.
- En los escenarios, `FactContext` reutiliza el cierre de los hechos de
  cada contexto, además del razonamiento afín y a escala anterior. Aquí
  sí se admiten longitudes, sujetas a invalidación por mutaciones y alias.
  El CFG escalar no asume que dos lecturas de `Longitud(A)` miden lo mismo.
  Los testigos a escala no sirven para podar el CFG. Las relaciones que
  cruzan ciclos siguen sujetas a la comprobación de invariantes.

El cierre usa como máximo 16 símbolos (32 filas) y 128 hechos por lote;
la prueba conjunta de una guarda visita hasta 64 nodos y la proyección
reintroduce hasta 32 desigualdades adicionales. El costo del cierre es
cúbico en las filas y el espacio, cuadrático. Sólo se usan coeficientes
de magnitud común 1 o 2 y cotas representables en una rejilla binaria de
16 bits fraccionarios, sin redondear. En los límites se omiten deducciones.
No se representan productos entre variables, agujeros como `x != y` ni
disyunciones arbitrarias como un solo octágono.

Las [pruebas específicas](../../test/complexity.relational.test.js) incluyen
un contraste determinista sobre 343 puntos por sistema de restricciones.
Una deducción debe respetar todos los puntos admisibles; que la rejilla
quede vacía no prueba una contradicción.

### Contraste con el bloque 10

Se mantienen 72/83 referencias y 24/30 variantes con Θ en ambos escenarios
y ninguna contradicción entre los 215 escenarios contrastables. Siguen
estables los 38 pares de referencia y los cuatro controles. En la muestra
metamórfica de diez semillas desde la 1 pasan de 53 a 58 los pares generados
estables; 28 de los 86 siguen inconclusos.

La comparación estática de las semillas 1–1500 por familia cambia 117 de
las 1447 fuentes distintas de ciclos y ninguna de las 259 recursivas.
No cambia la terminación local ni se pierde una clasificación exacta.
En las fuentes de ciclos, las clasificadas con Θ en ambos escenarios
pasan de 1045 a 1150. Es cobertura de resultados, no exactitud medida.
En 22 escenarios de mejor caso se pasa de techo a Θ y en 100 de peor caso,
de desconocido a Θ. Son **clasificaciones del motor**, no 122 demostraciones
independientes. En 108 de las 117 fuentes aparece la prueba de una bandera
contra 2 cuando sólo se le asignaron 0 y 1; las otras nueve incluyen rangos
vacíos con retorno.

Se ejecutaron las 117 fuentes modificadas con las cinco familias y los
siete tamaños de `checkRandomProgram`. Para las direcciones contrastables
(piso del mejor caso y techo del peor), 1031 series fueron consistentes y
84 inconclusas (36 por presupuesto y 48 por crecimiento inestable), sin
errores de ejecución ni contradicciones. Esta muestra no valida la
dirección opuesta de una Θ ni sustituye al oráculo matemático.

## Inferencia de invariantes de ciclo · bloque 12

Un invariante de cabecera es un hecho que vale **antes de evaluar la
guarda**, también si el ciclo no entra. La prueba tiene dos obligaciones:

1. **Iniciación.** La entrada implica el hecho. En `para` se comprueba
   después de inicializar el índice, sin suponer cierta la guarda.
2. **Preservación.** Desde la cabecera y la guarda verdadera, cada ruta
   que vuelve a la cabecera conserva el hecho. Se respeta el orden de las
   asignaciones y el incremento de `para`. Un `retornar` no vuelve; un
   `si` sin `sino` sí admite la ruta que no ejecuta ninguna instrucción.

El CFG une la entrada y las retroaristas que continúan. Al formar una
phi de ciclo se pierde la expresión individual del valor que cambia,
no todas sus relaciones. Tras la primera unión, el ensanchamiento del
[octágono](../../src/complex/abstract-domain/Octagon.js) conserva sólo
cotas anteriores implicadas por la nueva unión. No se cierran de nuevo
las celdas descartadas en ese paso. El límite general de revisitas del
CFG sigue descartando información si hace falta.

[LoopInvariants](../../src/complex/scenario/LoopInvariants.js) propone
además relaciones afines a [Houdini](../../src/complex/scenario/FactTransfer.js).
Para avances `da` y `db` de dos contadores, cada sentido de
`db·(a-a₀) − da·(b-b₀) = 0` se comprueba por separado. Una suma puede
conservarse cuando los índices se acercan; si alguno avanza sólo a veces,
quizá sobreviva una desigualdad y no la igualdad. Los umbrales de las
ramas, asignaciones y reflexiones como `m = 1 - m` también son candidatos,
no premisas. Se prueban hasta 32 plantillas escalares nuevas por ciclo,
con un máximo de cuatro símbolos y ocho contadores para las parejas
adicionales. Los pasos proporcionales usan enteros seguros reducidos
por su máximo común divisor.

Cuando una hipótesis falla se retira y se repite la comprobación de las
restantes. Si se agotan las 24 rondas sin punto fijo, se descartan las
hipótesis no certificadas. Para excluir una rama del costo se comprueba
su condición en el sitio exacto, sin testigos, sin suponer tamaños grandes
ni imponer precondiciones recursivas. Esta segunda pasada se hace sólo
cuando hace falta y como máximo una vez por función. Una llamada que
cambia una longitud al evaluar una guarda invalida los hechos afectados
incluso en la ruta falsa, salvo que el cortocircuito evite la llamada.

Ejemplo: al empezar con `j = 0` y ejecutar `j = j + 2` en cada vuelta de
un `para i = 0 hasta Longitud(A) - 1`, la cabecera cumple `j = 2 * i`. Un
`Unir(A, "")` dentro de `si j != 2 * i` al inicio del cuerpo no se evalúa.
El trabajo pasa de una cota O(n²) a Θ(n) en ambos escenarios. Si el
avance de `j` cambia o depende de los datos se vuelve a comprobar la
relación. **Conservar una relación no demuestra terminación.**

Las [pruebas del bloque](../../test/complexity.invariants.test.js) incluyen
también ciclos anidados, lecturas, ramas con retorno, estados de entrada
distintos para un mismo ciclo y la retirada iterativa de candidatos.

### Contraste con el bloque 11

No cambian las clasificaciones del catálogo: Θ en ambos escenarios para
72/83 referencias y 24/30 variantes, sin contradicciones en 215 escenarios
contrastables. La muestra metamórfica (diez semillas desde la 1) conserva
los 38 pares de referencia y los cuatro controles estables. Entre los 86
pares generados, los estables pasan de 58 a 63 y 23 quedan inconclusos.

En el ejemplo del paso doble, el medidor independiente registra 68, 132,
260, 516, 1028 y 2052 pasos para tamaños 16, 32, 64, 128, 256 y 512.
Al sustituir sólo el avance por `j = j + 3`, la desigualdad activa la suma
desde la segunda vuelta: se observan 323, 1155, 4355, 16899, 66563 y
264195 pasos, respectivamente. Se mide trabajo del modelo, no tiempo real.

La comparación estática con el bloque 11 (semillas 1–1500 de cada
familia) conserva los resultados de las 259 fuentes recursivas distintas.
En las 1447 fuentes de ciclos, 43 peores casos pasan de desconocidos a
Θ sin modificar el mejor caso ni la terminación. Las fuentes clasificadas
con Θ en ambos escenarios pasan de 1150 a 1190 (79.5 % a 82.2 %).
Es cobertura del motor, no exactitud frente a un oráculo independiente.

El contraste con `checkRandomProgram` de esas 43 fuentes, cinco familias
de entradas y siete tamaños produjo 374 series consistentes, 41 inconclusas
(20 por presupuesto y 21 por crecimiento inestable), sin errores de
ejecución ni contradicciones. El contraste prueba las direcciones
observables, no la igualdad asintótica para toda entrada.

## Transiciones compuestas y demostración de terminación · bloque 13

La pregunta es si **toda** secuencia de `k` vueltas que puede continuar
reduce la misma medida. No basta con simular las primeras `k` vueltas del
programa. En la cabecera recurrente se olvidan los valores iniciales de las
variables escritas por el cuerpo. Los temporales se reconstruyen en orden.
Una lectura que afecta al control deja un efecto desconocido: no autoriza
a borrar esa ruta. La primera vuelta se puede estudiar por separado para
demostrar una salida inmediata.

Cuando no basta el análisis de una vuelta, [la composición](../../src/complex/iteration/CompositeTransitions.js)
parte de cualquier cabecera admisible. [El análisis de rango](../../src/complex/iteration/RankingAnalysis.js)
transfiere el estado simbólico de cada prefijo al cuerpo siguiente y
vuelve a comprobar la guarda entre vueltas. Los símbolos con prefijo `^`
refieren al inicio del bloque. Una rama que ejecuta `retornar` no vuelve
a la cabecera. Sólo se podan contradicciones demostradas: restricciones
afines incompatibles, igualdad forzada frente a `!=`, signos lógicos
opuestos o paridades incompatibles sobre magnitudes enteras. No se
interpreta una bandera como valor numérico de la medida.

Para una holgura entera `M ≥ 1` mientras la guarda vale, el certificado
`composed-transition` registra la medida, la longitud del bloque, la
cantidad de caminos conservados por nivel y el tipo de descenso:

- Si `M' ≤ M − 1`, hay a lo sumo `k · max(0, M₀)` vueltas.
- Si `M' ≤ M/2`, hay a lo sumo `k · ⌈log₂(1 + max(0, M₀))⌉` vueltas.

El último bloque puede acabar antes. El certificado no implica conteo
exacto, un valor de salida determinado ni una trayectoria uniforme por
vuelta. La cota inferior necesita su propia prueba: por ejemplo, el mayor
paso aditivo posible acota por abajo las vueltas necesarias para agotar la
distancia si no hay salidas anticipadas. Para una bandera en una conjunción,
un testigo puede forzar su desactivación en todos los caminos factibles
(una vuelta como máximo). Para acreditar la cota inferior por la distancia
debe asegurar su valor a la entrada y su preservación en todos esos caminos.

La búsqueda usa bloques de dos a cuatro vueltas, hasta 64 caminos por
nivel y 256 extensiones en total. No se certifica una frontera vacía o
incompleta. Se excluyen de esta composición los ciclos internos, las
escrituras indexadas, las longitudes reasignadas y las llamadas sin
transferencia admitida. Se conservan las demás vías de análisis del
motor. Agotar el presupuesto no demuestra divergencia.

### Contraste con el bloque 12

Las [pruebas del bloque](../../test/complexity.transitions.test.js)
incluyen fases, retrocesos compensados, intercambios, lecturas, ramas
de salida y un último bloque parcial medido en CLRS. Un oráculo finito
combina pasos −1, 0, 1 y 2 y dos destinos posibles en cada uno de dos
estados. Hay terminación para cualquier fase inicial y tamaño si y sólo
si cada ciclo del grafo tiene avance neto positivo. Se demuestran los
30 casos que cumplen la condición y no se certifican los otros 34.

Dos variantes recuperan Θ en ambos escenarios sin modificar los órdenes
esperados:

- **Potencia por paridad.** Si el exponente positivo es impar, restarle
  uno lo vuelve par. Las tres combinaciones restantes de dos vueltas
  dejan el exponente como máximo en la mitad. Cada vuelta baja a lo sumo
  hasta `n/2 − 1`, que aporta la Ω logarítmica. El medidor registra 39,
  71 y 135 pasos en los tamaños del catálogo. Restar dos a un impar no
  permite eliminar la secuencia impar–impar.
- **Búsqueda con bandera.** Si todos los elementos coinciden, el cuerpo
  desactiva la guarda en la primera vuelta. Si ninguno coincide, se
  mantiene la bandera y el índice avanza uno a uno. El medidor registra
  7 pasos en todos los aciertos inmediatos y 100, 196, 388, 772, 1540 y
  3076 pasos en los recorridos completos.

Se mantienen 72/83 referencias con ambas Θ. Las variantes pasan de
24/30 a 26/30 (80 % a 86,7 %). Sin contradicciones observadas en
162 escenarios de referencia y 57 de variantes contrastables. Con las
semillas 1–1500 por familia, de 1447 fuentes de ciclos distintas se
clasifican 1190 con ambas Θ (2565/2894 escenarios); de 259 recursivas,
155 (412/518). Es cobertura estática, no exactitud medida. La muestra
metamórfica de diez semillas conserva 38 pares de referencia y cuatro
controles estables; de los 86 generados, 63 estables y 23 inconclusos.

## Álgebra simbólica y sumatorias avanzadas · bloque 14

### Identidad exacta y orden de crecimiento

El cierre exacto y el orden de una suma son afirmaciones distintas. Para
un inicio entero constante `a`, paso entero positivo `h` y extremo inclusivo
`b`, hay `m = max(0, ⌊(b−a)/h⌋+1)` términos. Sustituir `i = a + ht` y
expandir por el binomio reduce el cálculo a potencias de `t` entre 0 y
`m−1`. [PowerSums](../../src/complex/summation/PowerSums.js) comparte las
fórmulas de grados 0–6 entre el árbol de costos y el cierre polinómico
de rangos anidados. Fuera del presupuesto se preserva la suma o se
busca una cota sin inventar una igualdad.

- Los índices ligan sólo el cuerpo. Se eligen nombres frescos al sustituir
  un parámetro por una expresión que contiene el mismo nombre libre.
- Un factor no afín no desaparece del producto: `2·max(0,n)−1` no es 1.
  Un máximo en cero no se quita si el rango incluye índices negativos.
- El cierre polinómico anidado requiere extremos enteros y evita descartar
  un redondeo si su argumento puede ser fraccionario. No supone `n = m`
  para justificar el signo de `n−m` entre medidas independientes.
- Para la suma armónica ponderada `Σ log^b(i)/i`, desde un inicio fijo
  mayor que uno, la sustitución `u = log i` da Θ(log^{b+1} n) para
  `b > −1`, Θ(log log n) para `b = −1` y Θ(1) para `b < −1`.
  No se concede la misma prueba a un denominador singular en `i = 1`.
- En una geométrica creciente con peso polinómico se conserva el último
  exponente hasta un desplazamiento acotado: `Σ 2^i` hasta `2n` es
  Θ(2^(2n)), **no** Θ(2^n). El paso entero constante no cambia ese
  orden. Una base entre cero y uno con peso polinómico da una serie
  convergente desde un origen fijo admisible.
- En `Σ log_b(N/j)`, con base fija mayor que uno, índices positivos y
  extremo `N`, agrupar por potencias de la base da O(N); los términos
  con `j ≤ N/b` aportan Ω(N). En cambio, `Σ ⌊N/j⌋` es Θ(N log N).
  [RatioSeries](../../src/complex/asymptotic/RatioSeries.js) exige la
  misma medida, admite desplazamientos alineados y no multiplica las
  medias de dos factores dependientes del índice.
- Para un redondeo lineal de periodo pequeño (2–8) sobre una medida
  se vuelve a calcular el polinomio con `N = d·t + r` para **cada**
  resto. Sólo un mismo grado con coeficiente principal positivo en todas
  las clases justifica el orden por esta vía. No se trata de muestrear
  valores ni de devolver ese monomio como igualdad. La expansión se
  limita a 4096 pares de monomios por producto y a 512 polinomios
  candidatos por nivel de la prueba de signo.

### Contraste con el bloque 13

Las [pruebas de sumatorias](../../test/complexity.summation.test.js)
comparan 84 combinaciones de grado, inicio y paso en siete extremos
(588 comparaciones), además de 28 contrastes del cierre polinómico con
sumas directas. Se incluyen rangos vacíos, singularidades, captura de
índices y un control cuyo orden cambia de Θ(n) en pares a Θ(n²) en impares.

Para `i = 1 … n`, dos programas reciben ahora una clasificación ajustada
en ambos escenarios, sin condiciones pendientes del índice interno:

| Trabajo por iteración | Antes | Ahora | Pasos medidos para n = 16, 32, 64, 128, 256, 512 |
|---|---|---|---|
| Duplicar `j` desde `i` mientras `j < n` | O(n log n) condicional | Θ(n) | 146, 303, 620, 1257, 2534, 5091 |
| Recorrer de 1 a `Piso(n / i)` | O(n log n) superior | Θ(n log n) | 218, 489, 1100, 2451, 5426, 11892 |

Los conteos instrumentados son un contraste finito, no la demostración
matemática ni un cambio de las respuestas esperadas del catálogo.

El contraste con el bloque 13 conserva los resultados de terminación,
orden, tipo de cota y condiciones en 1819 entradas: 113 del catálogo,
1447 fuentes de ciclos y 259 recursivas distintas (semillas 1–1500 por
familia). Hay Θ en ambos escenarios en 72/83 referencias y 26/30
variantes, sin contradicciones en los 219 escenarios contrastables.
Para 26 programas con límites redondeados, la comprobación diferencial
registró 197 verificaciones, 48 inconclusas, sin errores ni hallazgos.
La muestra metamórfica de diez semillas mantiene los resultados del
bloque anterior. Ninguna de estas muestras garantiza exactitud general.

## Análisis asintótico multivariable · bloque 15

### Dominio y reglas

Las dimensiones declaradas pueden crecer a ritmos distintos. Una cota Θ
con varias dimensiones debe valer con las mismas constantes a partir de
umbrales fijos, sin suponer que `m = n` ni que alguna medida es la mayor.
No se convierten en dimensiones los datos leídos, los índices ligados ni
los parámetros de valor. Los nombres cortos de `Longitud` siguen reservando
los de los parámetros escalares. Las medidas de segmento y de recurrencia
conservan su interpretación anterior.

- [GrowthTerm](../../src/complex/asymptotic/GrowthTerm.js) compara por eje
  las potencias, los logaritmos y los factores especiales con una dimensión
  identificable. `2^n` domina a `n²`, pero ni a `m` ni a `m!`. Un factor
  no comparable no se ordena por su aspecto tipográfico.
- [AsymptoticOrder](../../src/complex/asymptotic/AsymptoticOrder.js)
  elimina un monomio sólo si tiene testigos. Si los exponentes de `C` están
  por debajo de la misma combinación convexa de los de `A` y `B` en
  todos los ejes, `C ≤ A^t B^(1−t) ≤ max(A,B)`. Por ejemplo,
  `nm² ≤ (n² + m⁴)/2`, pero `nm³` supera esa suma en la trayectoria
  `n = m²`. Para potencias y logaritmos crecientes también se comprueba
  cada elección de la dimensión mayor: `n log m ≤ n log n + m log m`.
  Estas reglas adicionales son suficientes, no exhaustivas: como máximo
  32 términos y exponentes enteros entre 0 y 1000.
- Descartar una resta requiere demostrar que su magnitud es estrictamente
  menor a escala en todas las alternativas. La dominancia no estricta
  basta para una suma positiva, pero no para `n − min(n,m)`: si `n ≤ m`
  el resultado es cero. Que un cociente dependa de las entradas tampoco
  implica que diverja: `n/m` puede tender a cero.

### Mínimos, ciclos y escenarios

El mínimo de monomios positivos incomparables se conserva como un
factor estructurado (hasta 32 alternativas). Se sustituyen sus medidas
reales al componer llamadas y se comprueba que ninguna local escape del
ámbito. Para magnitudes positivas, `X / Σ Yj ≍ min_j(X/Yj)`; una potencia
negativa invierte el orden. Así, `nm/(n+m) ≍ min(n,m)` mientras que
`(n+m)^−1` no equivale a `1/n + 1/m`. El
[oráculo independiente](../../test/support/AsymptoticOrderOracle.js)
puede certificar estas equivalencias comparando los recíprocos con sus
propios exponentes racionales. No usa la representación del analizador.

- Para un contador aditivo ascendente con límites estables y el mismo
  operador, `i < n y i < m` equivale a `i < min(n,m)`. Se reconstruyen
  la trayectoria y el conteo con el límite común. No se aplica con
  escrituras sobre los límites, salidas anticipadas o guardas con efectos.
- Con extremo creciente `U`, sustituir su orden en las sumas de potencias
  y logaritmos no equivale a sustituirlo en un exponente. En una suma de
  mínimos de monomios crecientes, los índices de la mitad final ya aportan
  el orden del término extremo por el tamaño del rango. Un supuesto sobre
  el índice ligado no puede figurar como condición de la función.
- Si un parámetro de valor libre elige recorrer `n` o `m`, el mejor caso es
  Θ(min(n,m)). Para el peor, se admiten cotas inferiores sin condiciones
  adicionales de una **familia finita de entradas testigo**. El máximo
  alcanza al menos la suma dividida por el número de testigos. Si esa suma
  tiene el orden de la cota superior, se demuestra Θ(n+m). Dos ramas
  sintácticas sin testigos no bastan.

### Contraste con el bloque 14

El [corpus multivariable](../../test/complexity.multivariate.test.js)
cruza siete escalas por dimensión, prueba la permutación de medidas y
verifica cuatro programas en ocho pares de tamaños cada uno. Además,
para cada terna de los 16 monomios `n^a m^b` con a y b entre 0 y 3,
se comprueba que el grado máximo no cambia al reducir la suma en las
25 trayectorias `n = t^x, m = t^y` con x e y entre 1 y 5 (14 000
comprobaciones). Es un control finito de regresión. Ejemplos
con mejor y peor caso coincidentes:

| Trabajo | Bloque 14 | Bloque 15 |
|---|---|---|
| Recorrer hasta `Minimo(n,m)` | Θ(n) si n ≤ m | Θ(min(n,m)) |
| Recorrer dos arreglos hasta que se termine uno | O(n) | Θ(min(n,m)) |
| Para i de 1 a n, recorrer hasta `Minimo(i,m)` | Condición sobre i | Θ(n min(n,m)) |
| Dividir i por 2 hasta cero para i de 1 a n+m | Desconocido | Θ(n log n + m log m) |
| Mismo cuerpo para i de 1 a nm | Desconocido | Θ(nm (log n + log m)) |

En el tercer programa, con `a = min(n,m)`, el cuerpo interno se ejecuta
`a(a+1)/2 + (n−a)a` veces. Para (8,64) y (64,8) devuelve 36 y 484,
respectivamente (144 y 1712 pasos instrumentados). Probar sólo la
diagonal habría ocultado la diferencia. Estos conteos son controles
finitos y no sustituyen la justificación asintótica.

La comparación con el bloque 14 mantiene las clasificaciones en las 113
entradas del catálogo y en las 1447 fuentes de ciclos y 259 recursivas
distintas (semillas 1–1500 por familia). Las referencias conservan 72/83
algoritmos con ambas Θ y las variantes 26/30, sin contradicciones en los
219 escenarios contrastables. La muestra metamórfica de diez semillas
mantiene los 38 pares de referencia y cuatro controles estables; de los
86 generados, 63 estables y 23 inconclusos. Las pruebas nuevas son
adicionales, no un aumento artificial del denominador del catálogo.

## Propiedades estructurales de arreglos y matrices · bloque 16

### Qué se mide

Un parámetro `M[][]` no garantiza filas de igual longitud. Para el
recorrido de abajo, sean `n = Longitud(M)`, `wᵢ = Longitud(M[i])` y
`m = Σᵢ wᵢ`. Se cuentan posiciones visitadas, no objetos distintos: dos
filas que comparten una referencia se recorren dos veces.

```clrs
incluir "clrs.lib.std"

SUMAR(M[][])
    s = 0
    para i = 0 hasta Longitud(M) - 1
        para j = 0 hasta Longitud(M[i]) - 1
            s = s + M[i][j]
    retornar s
```

La fila actual cuesta Θ(1 + wᵢ) y el recorrido completo Θ(1 + n + m).
Se muestra **Θ(n + m)** en ambos escenarios. Una fila vacía aporta
trabajo aunque no haya celdas que sumar. En cambio, si **el código** usa
siempre `Longitud(M[0])` y los accesos son válidos, el segundo eje es el
ancho de esa fila y el recorrido depende del producto, no de la suma de
los anchos. Esos ejes no se identifican con el número de filas.

- [StructuralMeasures](../../src/complex/iteration/StructuralMeasures.js)
  asocia longitudes a sitios del AST y a cada ámbito. Conserva la longitud
  de un literal, una asignación directa o `Copiar`, sin deducir que las
  filas copiadas sean independientes. Las filas literales de ancho común
  comparten medida; si difieren, se conserva cada longitud conocida.
  Los límites de ciclos y contratos como `Copiar` usan los mismos hechos.
- El análisis adicional requiere enlaces estables. Se descarta la prueba
  de forma del ámbito si existe una llamada sin garantía de sólo lectura
  o una escritura indexada no justificada; siguen disponibles el análisis
  de efectos y las medidas locales anteriores. Se admite la escritura
  de una celda si el índice avanza desde cero hasta el último elemento
  de la misma fila, sin reasignar los índices ni la matriz.
- [RowSummation](../../src/complex/summation/RowSummation.js) verifica
  índice, extremos, paso unitario y procedencia de la matriz antes de
  aplicar `Σᵢ (a + b·wᵢ) = n·a + m·b`, con coeficientes independientes
  de `i`. Admite el recorrido inverso y la representación desde 1 con
  acceso `M[i - 1]`. No saca de la suma una fila variable. Saltarse
  filas, usar la longitud de otra matriz o sumar cuadrados de anchos no
  justifica usar `m`. La agregación no convierte una cota en una igualdad.
- `anchoFila` y `celdas` son medidas del análisis, **no** funciones de CLRS.
  El informe y las decoraciones explican las letras asignadas por el
  normalizador. El costo por ejecución de la línea interior puede
  expresarse con el ancho local sin convertirlo en una entrada global.

### Contraste independiente

El [corpus estructural](../../test/complexity.structural.test.js)
comprueba casos positivos y límites de la inferencia. El medidor del
primer programa registra `4 + 4n + 3m` pasos: 4 con la matriz vacía,
12 con dos filas vacías y 28 con cuatro celdas en tres filas, tanto con
anchos (3,0,1) como (1,1,2). Con cuatro filas de una celda son 32 pasos.
Estos conteos pertenecen al medidor, no al álgebra simbólica.

Sólo la [variante de matriz cuadrada](../../test/fixtures/complexity-variants-catalog.js)
declara `m = n^2` a su oráculo. No cambian ni su generador ni su expectativa
Θ(n²). El oráculo matemático expande las definiciones no afines en la
comparación, con detección de ciclos y control de dimensiones. El empírico
mide 228, 836, 3204, 12548 y 49668 pasos en ambos escenarios.

Frente al bloque 15, cambia una de las 113 entradas: el recorrido con
`Longitud(M[i])` pasa de Ω(n) y desconocido a dos Θ verificadas y terminación
demostrada. Las variantes con ambas Θ suben de 26 a 27 de 30 (90 %);
las referencias se mantienen en 72/83. Se verifican 149/166 y 56/60
escenarios con Θ, respectivamente en referencias y variantes, sin
contradicciones entre las 220 cotas contrastables. La muestra metamórfica
conserva 38 pares de referencia y cuatro controles estables; entre los
86 pares generados, 63 son estables y 23 inconclusos.

El caso `partial-row-traversal` de los [casos por resultado](../../test/fixtures/complexity-outcomes.js)
caracteriza `CLRS_ASYMPTOTIC_ROW_AGGREGATION_UNRESOLVED`: si toda la
carga se concentra en la fila omitida, el total de celdas no justifica
una Θ para el prefijo. Los casos pasan de 31 a 32 y se caracteriza una
causa adicional (20 de 51). No forman parte de los porcentajes anteriores.

Las 1447 fuentes distintas de
ciclos y las 259 recursivas (semillas 1–1500 por familia) conservan
terminación, órdenes, tipo de cota y condiciones. Esta comparación es
de estabilidad, no de exactitud frente a un oráculo para cada semilla.

## Entradas testigo simbólicas avanzadas · bloque 17

### Propuesta y demostración son fases distintas

Para cada vector de tamaños admisible, una familia describe valores de
entrada que pueden realizar el recorrido. Si el costo de ese recorrido
está entre `low` y `high`, el **mejor caso** no supera `high` y el
**peor caso** no baja de `low`. Sólo hay Θ cuando se demuestra también
la cota opuesta para **toda** ejecución. Una propuesta no es una hipótesis
sobre la entrada del usuario ni una razón para descartar otras ramas.

[`SymbolicWitness`](../../src/complex/scenario/SymbolicWitness.js) añade
familias a los testigos constantes y ordenados de
[`InputWitness`](../../src/complex/scenario/InputWitness.js):

- Para una comparación afín entera se intenta anular la diferencia o
  separarla por una unidad a cada lado de la frontera. La asignación puede
  depender de medidas estables, como `x = Longitud(A) - 1`, pero no se asigna
  una dimensión independiente a partir de otra.
- En `a < b y b < c`, una misma asignación `a = -1, b = 0, c = 1`
  realiza las dos desigualdades. No puede justificar además `c < a`.
  También se pueden elegir banderas distintas o arreglos distintos.
- Una sola regla define todas las posiciones de un arreglo unidimensional
  estable. Si dos lecturas anulan la parte constante, se intenta una
  progresión: sustituir `A[k] = p·k` en `A[i + 1] - A[i] == 2` da `p = 2`.

```clrs
incluir "clrs.lib.std"

F(A[])
    para i = 0 hasta Longitud(A) - 2
        si A[i] + 2 != A[i + 1]
            retornar 1
    retornar 0
```

Para `n ≥ 2`, con `A[k] = k` la primera pareja termina el recorrido.
Con `A[k] = 2·k` se examinan las `n - 1` parejas. Los órdenes son Θ(1)
y Θ(n). La prueba independiente registra 4 y 3n pasos para tamaños 3, 8,
16, 64 y 128. El informe y la ayuda de línea muestran la familia que
justifica cada escenario, no los pasos medidos.

El evaluador vuelve a comprobar las condiciones originales, con sus
negaciones, cortocircuitos y hechos de cada punto del programa. Si no
decide una comparación, conserva ambas posibilidades. Los datos que
llegan a índices, divisores o argumentos opacos por copia no se eligen
libremente. Una escritura, `leer` o un alias potencial impiden suponer
una progresión intacta. Una familia dependiente del tamaño no se reutiliza
como prueba de toda una recurrencia.

### Orígenes conservados y límites de búsqueda

Para los testigos ordenados, el análisis de regiones propone fronteras
`i ± 1` a partir de los accesos reales. Una escritura en un extremo puede
recortar la región, conservando lo que no se tocó. Si un temporal guarda
un valor con cotas de origen iguales y la escritura no alarga el arreglo,
se puede demostrar el origen de la celda de destino. En un intercambio,
el valor que comenzó en la frontera puede así acompañar al índice mientras
éste retrocede. Cada invariante requiere prueba en la entrada y en cada
vuelta que continúa. Sobrescribir el temporal con otro valor invalida la
prueba.

La búsqueda considera hasta 24 guardas y 24 átomos por guarda; ensaya
también una propuesta conjunta sobre los primeros 24 átomos. Se añaden
como máximo 12 familias distintas de hasta 8 datos cada una. El presupuesto
limita la **generación**, nunca la verificación de las condiciones del
programa. No encontrar una familia no demuestra que sea imposible.
No se resuelven en general sistemas no lineales, productos cartesianos
de alternativas ni permutaciones arbitrarias.

### Validación y comparación con el bloque 16

La [suite de testigos](../../test/complexity.witnesses.test.js) cubre
relaciones, restricciones contradictorias, cambios de nombre e índices,
intercambios válidos e inválidos, alias, estabilidad, presupuesto y el
contraste de pasos con la ejecución medida.

Dos variantes de inserción (índices desde 1 e intercambios sucesivos)
pasan de O(n²) a Θ(n²) en el peor caso. Con entrada descendente y tamaños
8, 16, 32, 64 y 128, el oráculo empírico mide 129, 453, 1677, 6429 y
25149 pasos en la primera, y 171, 663, 2607, 10335 y 41151 en la segunda.
No cambian los órdenes esperados ni los generadores de entrada.

| Corpus | Ambos escenarios con Θ antes | Después | Escenarios con Θ después |
|---|---:|---:|---:|
| Referencias | 72/83 | 72/83 | 149/166 |
| Variantes reservadas | 27/30 | 29/30 | 58/60 |

El informe de calidad no encuentra contradicciones en las 220 cotas
contrastables (162 de referencias y 58 de variantes). Con diez semillas
a partir de la primera, la prueba metamórfica conserva 38/38 pares de
referencia y 4/4 controles estables. De los 86 pares generados, 63 son
estables y 23 inconclusos, como en el bloque 16.

En la comparación por identificador de 1819 programas, sólo cambian esos
dos escenarios. Se mantienen la terminación informada, el tipo de cota,
el orden y las condiciones en las 1447 fuentes distintas de ciclos y las
259 recursivas (semillas 1–1500 por familia). Es una prueba de estabilidad,
no una medición de exactitud de cada programa aleatorio.

## Análisis interprocedimental avanzado · bloque 18

### El contexto pertenece a una invocación

El resumen de una declaración sigue siendo general. En el sitio de llamada
se asocian los argumentos a sus parámetros **simultáneamente**; un nombre
local no se busca en el llamador. Un escalar que pasa a un selector de
rama no se convierte por ese solo hecho en otra medida de entrada.

```clrs
TRABAJO(n, k)
    si k > 0
        para i = 1 hasta n
            escribir i

INTERMEDIO(n, k)
    TRABAJO(n, k)

F(n)
    INTERMEDIO(n, 0)
    INTERMEDIO(n, 1)
```

Para el primer sitio basta evaluar la condición: Θ(1). El segundo recorre
n elementos: Θ(n). Invertir las llamadas no puede cambiar el orden de
ninguna. La cadena del informe registra el método `guarded-call-path`
cuando hay una especialización demostrada.

- [`CallBindings`](../../src/complex/function-semantics/CallBindings.js)
  traduce expresiones afines exactas, incluidas las longitudes conocidas.
  No confunde equivalencia asintótica con igualdad ni elimina redondeos.
  Por ejemplo, `Piso(1 / 2)` vale 0, no 0,5.
- [`CallProfile`](../../src/complex/asymptotic/CallProfile.js) decide las
  guardas de entrada con parámetros estables y hechos del sitio. Reutiliza
  los costos de prefijo y la composición de salidas del visitante. Sólo
  sustituye el resumen si las decisiones del camino están justificadas y
  sus expresiones de costo inferior y superior coinciden canónicamente.
  Los ciclos conservan las cotas que ya tenían. No se expande la recursión.
- La clave de reutilización incluye escenario, argumentos y contexto.
  Dos llamadas iguales en ramas distintas pueden quedar unidas por la
  simplificación algebraica. Si hay varios sitios para la misma función
  en el llamador, no se atribuyen a todos las restricciones de uno solo.
- La especialización de costos propaga como máximo 12 niveles y conserva
  hasta 32 desigualdades. Perder una restricción por presupuesto no la
  convierte en una condición satisfecha.

### Valores de retorno, efectos y formas

La síntesis conserva los caminos de retorno. Las restricciones del
llamador pueden excluir caminos incompatibles de una función transparente.
Si el mínimo de `i` y `n` se calcula con `si i < n` y el llamador sabe
`i ≤ n`, en el retorno alternativo se cumple `i ≥ n`: en ese camino
ambos son iguales. Se puede sustituir el resultado por `i` en todos los
caminos. Con el mismo límite en un ciclo interior, la suma de 1 a n
tiene orden Θ(n²). El control negativo amplía el recorrido hasta n + 4
y no permite esa sustitución. La búsqueda de un representante común se
limita a ocho retornos.

Una función con efectos puede aportar un **rango** probado sin ser pura:
el trabajo de evaluarla sigue en el informe. También cuentan las llamadas
en condiciones o asignaciones cuyo valor se desecha. En `x = F(x)` no
se confunden el valor anterior y el posterior. Las hipótesis de descenso
recursivo no justifican borrar el caso base.

### Arreglos, matrices y mutaciones

[`ResultShape`](../../src/complex/function-semantics/ResultShape.js)
calcula por dependencias qué auxiliares no modifican los arreglos y
cuándo un resultado tiene la forma de un parámetro o de una fila.
Se admiten proyecciones estables, copias y cadenas demostradas en hasta
16 rondas. La memoria de referencias sigue distinguiendo alias y copias.
Una escritura indirecta, una lectura o una dependencia opaca impiden
certificar la conservación de la forma por esta vía.

[`RowHelperWork`](../../src/complex/summation/RowHelperWork.js) especializa
el trabajo de auxiliares de un único retorno dentro de la suma por filas.
Usa el contrato de la biblioteca sólo si el costo está determinado y la
llamada no es opcional. No vuelve a cobrar la evaluación de los argumentos.
Una auxiliar que devuelve `M[i]` y otra que recorre la fila con `Copiar` permiten
justificar Θ(n + m) para el recorrido completo, con n filas y m celdas en
total. Si la longitud exigida por el resumen es desconocida, `Longitud(?)`
no se convierte en una dimensión independiente.

### Controles y comparación con el bloque 17

La [suite interprocedimental](../../test/complexity.calls.test.js) prueba
ambos órdenes de invocación, parámetros intercambiados, selectores,
guardas contradictorias, retornos anticipados, condiciones de frontera,
efectos directos e indirectos y matrices irregulares. El control empírico
comprueba la suma devuelta y varía por separado el número de filas y de
celdas. La prueba de presentación preserva la línea de retorno del caso
base recursivo. No cambian los generadores ni los órdenes de los oráculos.

| Caso reproducido | Antes | Después |
|---|---|---|
| Llamar a `TRABAJO(n, 0)` | Θ(1) / Θ(n) | Θ(1) en ambos casos |
| Llamar a `TRABAJO(n, 1)` | Θ(1) / Θ(n) | Θ(n) en ambos casos |
| Usar el menor de i y n como límite interior, con 1 ≤ i ≤ n | Desconocido | Θ(n²) |
| Recorrer una copia devuelta por una auxiliar | Tres dimensiones para el mismo arreglo | Θ(n) |
| Sumar filas mediante una auxiliar de proyección o de reducción | Desconocido | Θ(n + m) |

La comparación por identificador conserva las 1819 clasificaciones del
bloque 17: 83 referencias, 30 variantes, 1447 programas distintos de ciclos
y 259 recursivos (semillas 1–1500 por familia). Se comparan terminación,
tipo de cota, orden y condiciones de ambos escenarios. Los casos de la
tabla son controles nuevos y **no** se añaden al denominador del catálogo.

Se mantienen las dos Θ en 72/83 referencias y 29/30 variantes, con
149/166 y 58/60 escenarios ajustados respectivamente. No se detectan
contradicciones en las 220 cotas contrastables. Los programas generados
son una comparación de estabilidad, no una medición de exactitud.

## Recurrencias avanzadas y particiones variables · bloque 19

### Separar el progreso del costo

Primero se comprueba que las llamadas llegan a una frontera. Después se
determina qué llamadas coexisten en una ejecución y el costo de su trabajo
local. Una rama base de tamaño acotado no es un testigo del mejor caso
a escala. Dos llamadas en la misma suma **no** son dos alternativas.

- [Frontera discreta](../../src/complex/recurrence/RecursionBoundary.js).
  Para tamaños enteros y restas positivas acotadas por D, bastan D valores
  consecutivos donde se excluyan **todas** las llamadas. Se prueban las
  guardas afines de cada camino, incluidas negaciones, conjunciones y
  disyunciones; una condición desconocida no prueba que el camino esté
  bloqueado. Se conserva el salto máximo aunque el análisis de descenso
  sólo necesite el mínimo. Una contracción `Piso(r·n)`, 0 < r < 1, también
  debe quedar detenida en cero. No se enumeran tamaños hasta D.
- [Medida conjunta](../../src/complex/recurrence/JointRecurrenceMeasure.js).
  Para dos a seis coordenadas enteras con un umbral fijo por coordenada,
  se revisan las regiones activo/agotado (como máximo 64, no muestras).
  Las ramas deben retornar directamente sin efectos ni trabajo variable.
  Si todas las coordenadas descienden hasta agotarse la primera, se usa
  el mínimo. Si se consumen todas, la suma de sus excesos positivos baja
  al menos una unidad y a lo sumo una constante en cada llamada.
  La composición sustituye los tamaños reales del llamador.
- [Ramas excluyentes](../../src/complex/recurrence/ExclusiveDescent.js).
  La contradicción entre guardas y la ecuación de costo deben acreditar una
  llamada por paso y trabajo local constante. Restas acotadas entre constantes
  positivas dan Θ(n); cocientes fijos separados de 0 y 1, Θ(log n).
  En una mezcla, un selector escalar independiente que se pasa sin cambios
  permite repetir ambos extremos. Si el llamador fija el selector, el
  [perfil de la llamada](../../src/complex/asymptotic/CallProfile.js)
  elige esa rama para los dos escenarios; la clave de caché distingue
  ese resultado del de otra invocación. Una resta impar en una bifurcación
  por paridad obliga a dividir en dos niveles como máximo. Sin testigos
  de repetibilidad se conservan Ω(log n) y O(n), no dos igualdades.

### Particiones dependientes de los datos

El [solucionador](../../src/complex/recurrence/RecurrenceSolver.js) exige
dos llamadas unitarias, descenso en los extremos del rango y cancelación
del **mismo** pivote en la suma de medidas. Para una suma n − c, c ≥ 0
constante, los tamaños de las hojas más c por cada nodo interno suman n.
Si c = 0, el descenso estricto obliga a dejar al menos una unidad en
cada hijo. Con frontera acotada, trabajo constante también en las hojas
y sin salida anticipada a escala, hay Θ(n) nodos independientemente del reparto.

Con trabajo local Θ(n^d log^p n), d y p enteros no negativos, el extremo
desigual da O(n^(d+1) log^p n). El equilibrio da Ω(n) para d = 0,
Ω(n log^(p+1) n) para d = 1 y Ω(n^d log^p n) para d > 1. No se supone
que los datos permitan realizar esos repartos. Las alternativas combinan
sus cotas inferiores con el mínimo; si una carece de prueba no se hereda
la de otra.

### Verificación y comparación con el bloque 18

La [suite de recurrencias](../../test/complexity.recurrences.test.js)
combina funciones CLRS completas, contraejemplos y conteo de pasos del
código compilado. Las mediciones comprueban ejemplos, no sustituyen la prueba.

| Control | Mejor caso | Peor caso |
| --- | --- | --- |
| Fibonacci con bases separadas 0 y 1 | Θ(φⁿ) | Θ(φⁿ) |
| Restar 1 o dividir por 2 según selector estable | Θ(log n) | Θ(n) |
| Restar 1 o dividir por 2 según paridad | Θ(log n) | Θ(log n) |
| Partición complementaria de trabajo constante | Θ(n) | Θ(n) |
| Partición complementaria de trabajo logarítmico | Ω(n) | O(n log n) |

De las 1819 comparaciones por identificador, sólo cambia Fibonacci con
dos bases explícitas: pasa de desconocido en ambos escenarios a la raíz
positiva de x² = x + 1 (φ ≈ 1,618034). No se modifica el oráculo.
Las variantes pasan de 29/30 a 30/30 con ambas Θ (58 a 60 escenarios).
Las referencias conservan 72/83 y 149/166 escenarios exactos. No se
detectan contradicciones en 162 cotas contrastables de las referencias
ni en las 60 de las variantes. El resto de la comparación incluye
1447 programas distintos de ciclos y 259 recursivos de las semillas
1–1500 por familia: miden estabilidad, no exactitud.

## Análisis amortizado y argumentos de conteo · bloque 20

### Qué se certifica

El objetivo es el **trabajo de la secuencia**, no el promedio estadístico
ni una garantía de tiempo constante para cada operación. Se cuentan las
pruebas de guarda, incluso cuando el cuerpo interior no entra. La fórmula
de instrucciones y las iteraciones locales se conservan; la prueba aporta
cotas inferior y superior de orden, evidencia y una regla de informe
(`amortized-work`). No se convierte una cota superior en Θ por observarla
en unas cuantas ejecuciones.

[La agregación](../../src/complex/summation/AmortizedLoopWork.js) requiere
un recorrido exterior aditivo ajustado, de inicio constante y dimensión
estable. Se revisa el cuerpo completo, incluidas ramas y escrituras
posteriores. La prueba de la secuencia no sustituye la de terminación
de sus ciclos. El vaciado por longitud tiene su propia función de rango.
La proyección al resumen de una función no recursiva combina los ciclos
directos certificados con el resto del cuerpo. Al especializar una llamada
se comprueba la entrada: si el recorrido interior de tamaño m sólo se
alcanza dentro del exterior, `F(0, m)` no paga m.

### Presupuestos y límites

- **Recorrido acumulado.** Si el índice avanza a paso fijo sin reiniciarse,
  el desplazamiento total se carga una vez. Para n vueltas y un segundo
  límite m se paga O(1 + n + m). Se exige alcanzar el segundo límite para
  cargar m también en la cota inferior. Si lo protege una condición de
  datos, la sola disponibilidad de m no prueba que se consuma.
- **Potencial.** Un saldo inicial S, a lo sumo a depósitos de tamaño
  unitario por vuelta y un retiro de d unidades por paso interior acotan
  los retiros por (S + a·n)/d, salvo un redondeo constante del umbral.
  El mismo principio vale para la altura de una pila. Una asignación
  arbitraria al saldo, un reinicio del cursor o una llamada de efectos
  desconocidos invalida este argumento.
- **Marcas reutilizables.** Un índice puede volver a cero si cada paso lee
  una marca activa, la apaga en la misma posición y luego avanza. En un
  rango de m posiciones hay como máximo m marcas iniciales. Toda escritura
  exterior, incluso por alias, puede sumar a lo sumo una por ejecución.
  No se permiten escrituras adicionales en el consumidor. En un contador
  de m bits con inicialización explícita y n incrementos se obtiene Θ(n + m).
  El [conteo de marcas sin reposición](../../src/complex/iteration/CountingArgument.js)
  para límites crecientes sigue siendo independiente.
- **Reconstrucción.** Con capacidad inicial positiva constante, sólo al
  alcanzar el umbral, y multiplicador entero fijo q ≥ 2, la suma de tamaños
  copiados es geométrica y cuesta O(n). Con incrementos positivos fijos,
  un `para` creciente y umbral `>` o `>=`, hay Θ(n) reconstrucciones y el
  total es Θ(n²). La igualdad sola puede saltarse un umbral y no justifica
  esa cota inferior.
- **Trabajo variable en arreglos.** [Los contratos de biblioteca](../../src/complex/summation/ContainerWork.js)
  distinguen operaciones constantes del recorrido o desplazamiento de un
  sufijo. En un cuerpo sin bifurcar las operaciones, con tamaño inicial L
  y saldo fijo d ≥ 0, la longitud de la vuelta k es L + d·k + O(1).
  Una copia por vuelta cuesta Θ(n + n·L + d·n²) en total. Para descontar
  un borrado debe existir un crédito y estar probado el índice.
- **Consumo por longitud.** [El vaciado](../../src/complex/iteration/ArrayDrain.js)
  exige longitud positiva, una extracción obligatoria y ninguna otra
  mutación que reponga elementos. `Longitud(A)` desciende una unidad. Sacar
  el último (`-1` o `Longitud(A) - 1`) cuesta Θ(1); sacar el primero desplaza
  L−1 elementos. Si la única guarda es la longitud, el vaciado desplaza
  L·(L−1)/2 elementos por la cabeza y cero por la cola. Una conjunción
  adicional permite salir antes.

Sin prueba completa se conserva el análisis ordinario. No se extrapola
a una profundidad arbitraria de ciclos, a funciones de potencial elegidas
por el usuario, a costos ocultos en llamadas desconocidas ni al tiempo
real de ejecución.

### Validación

[Las pruebas de regresión](../../test/complexity.amortized.test.js)
contrastan programas completos y variantes adversas, sin consultar el
nombre del algoritmo. Para ocho familias y una variante de índice, el
oráculo empírico compila los programas, compara pasos entre tamaños 48
y 192 y distingue crecimiento lineal de cuadrático. En la extracción
por la cabeza verifica además los 18 336 desplazamientos para L = 192.

| Control | Orden de la secuencia |
| --- | --- |
| Cursor compartido hasta i / reiniciado en cada vuelta | Θ(n) / Θ(n²) |
| Dos recorridos independientes obligatorios | Θ(n + m) |
| Pila inicialmente vacía con retiros de cola y una inserción por vuelta | Θ(n) |
| Reconstrucción geométrica / aditiva al superar capacidad | Θ(n) / Θ(n²) |
| Insertar al final / al principio desde vacío | Θ(n) / Θ(n²) |
| Agregar y copiar en cada vuelta desde vacío | Θ(n²) |
| Vaciar por la cola / por la cabeza | Θ(L) / Θ(L²) |

El catálogo independiente conserva 72/83 referencias con Θ en ambos
escenarios (77 mejores, 72 peores; 149/166 escenarios en total) y 30/30
variantes (60/60 escenarios). No hubo contradicciones entre las 162
cotas contrastables de referencia ni entre las 60 de variantes. Los
nuevos ejercicios de esta sección son regresiones independientes y no
se suman al denominador para aumentar la precisión publicada.

Frente al bloque 19 no cambió ningún resultado de los 1819 programas
comparados por identificador (terminación, clasificación, notación y
condiciones de ambos escenarios). Además de los 113 de catálogo se
incluyen 1447 programas de ciclos y 259 recursivos distintos de las
semillas 1–1500 de cada familia. Esta comparación mide estabilidad, no
exactitud. La comprobación metamórfica de diez semillas conserva los 38
pares de referencia y los cuatro controles; de los 86 pares generados,
63 son estables y 23 quedan inconclusos.

## Grafos, programación dinámica y estructuras multidimensionales · bloque 21

### Un estado se cobra una vez sólo si existe una prueba

[Los hechos del ámbito](../../src/complex/iteration/StateSpaceFacts.js)
separan los parámetros estables de los contenedores creados localmente.
Se inspeccionan las escrituras de toda la función, incluidas las de ramas
alternativas. Las tablas auxiliares y sus prefijos se deben crear con
literales vacíos antes de escribir a través de ellos. En particular,
`T[i] = M[i]` seguido de una escritura en `T[i][j]` no prueba que la forma
de M sea estable. Se descartan lecturas, reasignaciones de parámetros,
llamadas no acreditadas y cambios al índice de un intervalo.

[El análisis de estados](../../src/complex/iteration/StateSpaceAnalysis.js)
añade a lo sumo cuatro pares de familias por función, conservando el
oráculo universal. Cada familia fija los mismos datos durante toda la
ejecución. Fuera de su sitio de prueba no toma decisiones especiales.
Las cotas de los caminos siguen distinguiendo el trabajo obligatorio
de las ejecuciones concretas. Los testigos no dependen del nombre del
programa, del catálogo ni de las mediciones.

### Fronteras y filas de un grafo

Se consideran entradas admisibles con índices enteros, un origen válido y
filas accesibles. [El comprobador de la frontera](../../src/complex/iteration/FrontierTraversal.js)
exige una cola y marcas privadas, una única posición pendiente ya marcada,
un cursor que avanza una unidad y un único sitio de descubrimiento. El
nuevo elemento se guarda en la cola antes de incrementar su límite y
la misma rama marca ese vértice. Se permiten anotaciones de padre o
distancia en tablas independientes. No se admite volver a desmarcar.

- En una **matriz**, la ausencia de aristas deja una sola vuelta. Si la
  prueba de arista compara la celda de la fila actual y la columna visitada
  con una constante, llenar la matriz con ese dato descubre los n−1
  vértices restantes en la primera expansión. La cola procesa n filas de
  n posiciones y alcanza el techo cuadrático del argumento de conteo.
  Una condición adicional podría impedirlo: no se usa ese testigo.
- En **listas de adyacencia**, la fila de u se recorre una vez como máximo.
  El vecino debe estar en el rango inicializado, demostrado por las guardas
  o por la igualdad explícita con una marca `FALSO`. Sólo negar la marca
  no prueba que exista. Si V = Longitud(G) y E es la suma de longitudes, las
  extracciones no superan V y la suma sobre las filas visitadas no supera
  E. No se multiplica E por el máximo de extracciones. Para V grande,
  dejar la fila inicial vacía y colocar las E entradas en otra fila cuesta
  Θ(V), incluida la inicialización. Colocarlas todas en la fila de origen
  realiza Θ(V + E). Estas familias permiten repeticiones; no se exige
  conectividad, grafo simple ni E ≥ V−1.

### Franjas de programación dinámica

[El intervalo por fila](../../src/complex/iteration/DataBand.js) se analiza
en ambos sentidos con paso unitario, una posición de entrada estable y
el mismo índice que recorre el arreglo. Se separan dos preguntas: terminar
con un dato finito y disponer de un techo en las medidas declaradas.

- El intervalo inclusivo entre `P[i]` y W contiene
  `max(0, W − P[i] + 1)` posiciones para datos enteros. Si se comprueba
  `P[i] >= 0` o se recorta el inicio con `Maximo(0, P[i])`, caben como
  máximo W + 1 estados. Se comprueban también franjas desde cero con
  `Minimo(W, P[i])` o con una guarda superior que use la misma capacidad.
- Para la mochila del catálogo, inicializar la tabla cuesta Θ(W) y
  examinar n pesos añade Θ(n). Con todos los pesos W + 1 no se entra en
  el ciclo interior. Con peso 1 se visitan n·W estados. Esto último es
  evidencia de trabajo alcanzable, no de un techo. El código original
  no excluye pesos negativos. Con n y W fijos la magnitud de un dato
  negativo puede crecer sin cota. El peor caso clásico Θ(n·W) sí se
  demuestra en las versiones que validan o recortan los pesos.
- Las familias con una guarda superior se eligen dentro de la guarda.
  Si ésta obliga a que el peso no supere W, un peso W deja una posición
  en la franja final. Para una franja inicial de pesos positivos se usa
  peso 1. El costo del cuerpo y sus salidas se siguen analizando por
  separado: contar estados no prueba trabajo constante por estado.

### Arreglos irregulares de varios niveles

[Las formas](../../src/complex/iteration/StructuralMeasures.js) proyectan
cada índice hasta el rango declarado del parámetro. Al cerrar una
[sumatoria completa](../../src/complex/summation/RowSummation.js) se
comprueba que recorre exactamente el contenedor del índice ligado.
La suma de las posiciones de nivel d de todas sus filas da las de
nivel d + 1 del contenedor. Se preserva el trabajo fijo de cada nivel,
incluso para filas vacías. No se multiplican anchos de filas distintas
ni se supone una forma rectangular. Los recorridos parciales, las
escrituras que pueden cambiar la forma y las sumas no lineales sin
información suficiente quedan fuera de esta regla.

### Verificación

La [suite de estados](../../test/complexity.states.test.js) contrasta
variantes con cambio de nombres, tablas de predecesores, índices y
guardas incompatibles, alias, reinserciones, prefijos de filas y
tensores de tres y cuatro niveles. Las pruebas sobre código compilado
varían el tamaño de 12 a 48; en listas se conserva el mismo número de
entradas al trasladarlas a una fila inaccesible o al origen. Son controles
de plausibilidad, no la fuente de las cotas.

La comparación por identificador con el bloque 20 cambia dos referencias:
la búsqueda en anchura con matriz pasa de O(n²) a Θ(n²) en el peor caso,
y mochila 0/1 de Ω(n + W) a Θ(n + W) en el mejor, con terminación
demostrada. La línea base registra la mejora sin cambiar los programas,
sus entradas de referencia ni sus órdenes esperados.

| Catálogo de 83 referencias | Bloque 20 | Bloque 21 |
| --- | ---: | ---: |
| Mejor caso Θ | 77 | 78 |
| Peor caso Θ | 72 | 73 |
| Ambos escenarios Θ | 72 | 73 |
| Escenarios Θ | 149/166 | 151/166 |

Las 30 variantes conservaron sus 60 escenarios exactos. Sin contradicciones
en las 162 cotas contrastables de referencia ni en las 60 de variantes.
La comparación en memoria con las reglas del bloque 20 abarcó además 1447
programas de ciclos y 259 recursivos distintos (semillas 1–1500 por familia).
Ninguno de esos 1706 programas cambió de terminación, clasificación, notación
o condiciones. Es una comprobación de estabilidad, no de exactitud. En
diez semillas de la prueba metamórfica se mantuvieron estables los 38 pares
de referencia, los cuatro controles y 63 de 86 pares generados; los otros
23 permanecieron inconclusos.

## Teoría de números, combinatoria y backtracking · bloque 22

Las reglas dependen de la estructura y del flujo de valores. No dependen del
identificador de la función, del catálogo ni de los tiempos medidos. Se mantiene
el modelo de operaciones elementales de CLRS y de tamaños enteros no negativos.

**Reducción por residuos.** [EuclideanReduction](../../src/complex/recurrence/EuclideanReduction.js)
comprueba que las asignaciones conservan los valores originales necesarios
para producir `(b, a % b)`, o que la recursión hace exactamente ese paso y se
detiene en cero. No basta encontrar un operador `%`. Para un divisor positivo
`b`, el descenso da O(log b) ([teorema de Lamé](https://mathworld.wolfram.com/LamesTheorem.html)).
Cuando el dividendo también es libre se construyen dos familias:

- `a = 2b` deja un resto nulo en una sola reducción: Θ(1).
- `a = b + ⌊b/φ⌋`, con `φ = (1 + √5)/2`, fuerza Ω(log b) pasos.
  Partiendo de `(φb, b)`, las restas consecutivas dejan restos ideales
  `b/φ^t`. Redondear el primer valor introduce un error menor que uno;
  tras `t` restas es O(φ^t) por la recurrencia de Fibonacci. Hasta
  `t = ⌊log_φ(b)/3⌋` esa perturbación es menor que la separación entre
  restos consecutivos para todo `b` suficientemente grande. Siguen siendo
  positivos y decrecientes: las restas son pasos de residuo con cociente
  uno. La familia cubre todos los tamaños grandes, no sólo los de Fibonacci.

Los argumentos ligados de una llamada no heredan los testigos libres. Un
operando constante o un múltiplo entero demostrado permite concluir Θ(1);
si la relación no se puede demostrar queda el techo, no una igualdad.

**Criba y suma de múltiplos.** [PrimeMultiples](../../src/complex/iteration/PrimeMultiples.js)
exige una tabla privada, inicializada sobre todo el intervalo desde 2, un
barrido ascendente y la marca opuesta desde `2p` o `p²` en pasos de `p`.
Por inducción, el menor factor primo de un compuesto ya lo ha marcado
antes de inspeccionarlo. Ningún primo pudo recibir una marca previa. El
coste cuenta **todas** las visitas, incluso las repetidas a un compuesto.
El techo es la suma de `n/p` sobre primos hasta `n`. Para `p ≤ n^(1/4)`
quedan Ω(n/p) visitas incluso al empezar en `p²`. El [segundo teorema
de Mertens](https://mathworld.wolfram.com/MertensSecondTheorem.html)
da Θ(n log log n) en ambos extremos. Una marca adicional, un alias o un
paso distinto invalidan esta regla, sin invalidar la sumatoria general.

**Enumeración sin poda.** [EnumerationTree](../../src/complex/recurrence/EnumerationTree.js)
comprueba terminación previa, frontera, rango unitario, llamada única e
incondicional por opción y disminución exacta de una unidad de la
profundidad pendiente `d`. Las demás operaciones por arista son constantes.
El coste de deshacer una elección está incluido. Si quedan `d` alternativas
en cada nodo de profundidad restante `d`, hay `d!` hojas y a lo sumo
`d! · Σ(1/j!)` nodos. Con `q ≥ 2` opciones fijas son Θ(q^d) nodos.
La hoja puede ser constante o recorrer un parámetro invariante. No se
supone que cambiar el valor de una celda preserve una poda: si una rama
puede saltarse la llamada, la demostración no se aplica.

Para `0 ≤ k ≤ n`, las permutaciones que imprimen el arreglo completo
cuestan Θ(n · (n - k)!). El generador del catálogo ya fijaba `k = 0`; se
explicita esa misma definición ante el oráculo para contrastar con Θ(n · n!).
No se cambian la función, las entradas ni el orden esperado. La sustitución
de argumentos conserva diferencias exactas y rechaza las que no puede
representar: `(n + 1)!` no se reemplaza por `n!`.

**Verificación.** [Pruebas del bloque](../../test/complexity.combinatorics.test.js):
formas equivalentes, argumentos ligados, marcas incorrectas, podas, cambios de
frontera y sustituciones. En CLRS compilado se contrastan las dos familias de
residuos, se cuentan las marcas repetidas y se cuentan las hojas desde distintos
prefijos. Estas ejecuciones complementan las pruebas analíticas.

| Catálogo de 83 referencias | Bloque 21 | Bloque 22 |
| --- | ---: | ---: |
| Mejor caso Θ | 78 | 82 |
| Peor caso Θ | 73 | 77 |
| Ambos escenarios Θ | 73 | 77 |
| Escenarios Θ | 151/166 | 159/166 |

Sólo cambiaron la criba, los dos MCD y las permutaciones. Las 30 variantes
mantuvieron sus dos órdenes. En 1447 programas distintos de ciclos y 259
recursivos (semillas 1–1500 por familia) no cambiaron la terminación,
la clasificación, la notación ni las condiciones frente al bloque 21.
La estabilidad del corpus generado no equivale a un oráculo matemático.
No se observaron contradicciones en las 164 cotas de referencia
contrastables ni en las 60 de variantes. En diez semillas de pruebas
metamórficas se mantienen 38 pares de referencia y cuatro controles
estables. De los 86 pares generados, 63 fueron estables y 23 inconclusos.

## Corpus integral, generalización y validación masiva · bloque 23

```sh
npm run report:complexity-validation
npm run report:complexity-validation -- --full --seed 1 --jobs 4
npm run --silent report:complexity-validation -- --full --seed 1501 --jobs 5 --json
```

Esta campaña es local y de sólo lectura. La versión corta usa diez semillas
diferenciales y dos metamórficas por generador; `--full` solicita 1500 y 50.
Ambas incluyen los tres catálogos completos, los controles y la matriz.
`--seed` fija el inicio de los dos intervalos. Deben caber en enteros positivos
de 32 bits. `--jobs` (1–8; por defecto 1 o 4) sólo distribuye el muestreo
diferencial: la identidad de un caso no depende del número de hilos.

### Qué se valida

- El [informe común](../../test/support/ComplexityBenchmarks.js) recalcula
  las referencias, las variantes y su retención por pares. Se siguen
  comparando las líneas base por identificador y escenario. Se contrastan
  además los 32 casos de la matriz y los 8 escenarios de los cuatro
  controles, sin sumarlos a la exactitud de los catálogos.
- El [corpus de transferencia](../../test/fixtures/complexity-transfer-catalog.js)
  contiene 24 programas con argumentos de conteo propios y entradas
  reproducibles, cuatro por familia: grafos, tablas, testigos, composición,
  aritmética y recursión. No se usó para ajustar el motor. Comparte las
  reglas del oráculo, no los resultados de las referencias. En cinco casos
  bidimensionales se comprueban la diagonal y ambos ejes por separado.
  El recuento de la fila de Pascal usa tamaños 16–256: en 8 la inicialización
  lineal aún distorsiona la tendencia del cociente pasos/n². No se modificó la
  tolerancia del oráculo.
- El [muestreo diferencial](../../test/support/ComplexitySampling.js) conserva
  el texto exacto de cada programa como clave dentro de su familia. Una
  fuente repetida se comprueba una vez, cubriendo cinco familias de entradas
  y siete tamaños. Para cada fallo se conservan las semillas asociadas.
  Una ejecución puede contribuir a un piso y a un techo, o a ninguno.
  Los límites agotados se registran también cuando no hay cota publicable.
- La [comprobación metamórfica](../../test/support/ComplexityValidation.js)
  aplica cada regla por separado a cada fuente generada distinta. Comprueba
  antes los resultados, argumentos, alias y escritura. El informe separa
  los pares de referencia, los controles y los generados. Un par estable
  indica consistencia, no demuestra que ambas versiones sean correctas.

No hay una puntuación que combine los cuatro tipos de evidencia. El JSON
v1 informa por separado la precisión de los tres catálogos, la retención
de Θ en variantes, el detalle de casos parciales, las ejecuciones y los
contrastes por generador, las reescrituras por regla y los incumplimientos.
Los tiempos y el uso de memoria se consultan en `report:complexity-quality`;
no condicionan la aprobación de una campaña.

### Criterios de validación

El proceso falla si no se completa un lote, se incumple el contrato de un
catálogo, cambia una expectativa de la matriz o se pierde la Θ de un control.
También falla si hay errores o contradicciones diferenciales, no hay
contrastes compatibles en una familia o, a partir de 80 semillas por familia,
menos del 80 % de sus fuentes tienen afirmaciones contrastables o menos del
80 % de los contrastes son compatibles. El último umbral es de cobertura del
banco de pruebas, **no de precisión Θ**. Cada fuente pesa una sola vez.

En las reescrituras se rechazan las pérdidas, los cambios de cota sin
justificación, las refutaciones, los conflictos y toda ejecución incompleta
o con comportamiento distinto. Un par inconcluso sólo se admite en el
muestreo generado y se registra por separado. El comando de campaña no
minimiza contraejemplos; para investigar un hallazgo se usa el identificador,
la semilla y la regla con los informes específicos. Ejemplos:

```sh
npm run report:complexity-differential -- --family ciclos --count 1 --seed 37
npm run report:complexity-metamorphic -- --count 1 --seed 2 --case recursion-2 --rule for-while
```

### Resultados del bloque

| Banco con oráculo | Programas | Ambos Θ | Escenarios Θ | Contradicciones / cotas contrastables |
| --- | ---: | ---: | ---: | ---: |
| Referencias | 83 | 77 | 159/166 | 0/164 |
| Variantes | 30 | 30 | 60/60 | 0/60 |
| Transferencia | 24 | 21 | 44/48 | 0/48 |

En transferencia, `first-zero-pair` conserva sólo el techo cuadrático del
peor caso. En `leftmost-peak` se obtiene un techo lineal para el mejor caso,
aunque un pico inicial basta para terminar en tiempo constante. En
`divisor-totals` la suma de ⌊n/i⌋ da Θ(n log n), pero el motor sólo
establece el techo en los dos escenarios. No se añadieron reglas específicas
para estas entradas.

| Intervalo | Familia | Fuentes | Con contraste | Compatibles | Inconclusos por presupuesto / tendencia | Contradicciones / errores |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1–1500 | Ciclos | 1447 | 1380 | 11 930 | 719 / 436 | 0 / 0 |
| 1–1500 | Recursión | 259 | 244 | 1940 | 120 / 0 | 0 / 0 |
| 1501–3000 | Ciclos | 1446 | 1383 | 12 021 | 784 / 315 | 0 / 0 |
| 1501–3000 | Recursión | 250 | 237 | 1887 | 98 / 0 | 0 / 0 |

Con Node 24.16.0 en Windows, los dos intervalos aportaron **3116 fuentes
distintas** por texto en la unión (2835 de ciclos y 281 recursivas).
El segundo añadió 1388 de ciclos y sólo 22 recursivas: aumentar semillas
no garantiza diversidad. La deduplicación se aplica **dentro de cada
campaña**, no entre campañas. Las 119 070 ejecuciones instrumentadas
incluyen repeticiones entre intervalos. De ellas, 994 agotaron presupuesto.
Se registraron 27 778 contrastes compatibles y 2472 inconclusos. Ni las
ejecuciones ni los contrastes son algoritmos únicos o demostraciones de Θ.

En ambos intervalos fueron estables los 38 pares de referencia y los
cuatro controles. Para las primeras 50 semillas de cada generador por
intervalo, se observaron respectivamente 287 pares generados estables y
74 inconclusos, y 281 estables y 66 inconclusos. No hubo cambios de
comportamiento, pérdidas ni conflictos observados.

## Explicabilidad, rendimiento y cierre técnico · bloque 24

El cierre 2.2.0 conserva la separación entre un resultado del motor y su
explicación. `describeScenarioBounds` es la fuente común del informe y la
cabecera. La evidencia de un mínimo o un máximo no se intercambia: para
afirmar que el mínimo es Ω(f) el argumento debe cubrir todas las entradas;
para el máximo basta una familia cuyo trabajo sea Ω(f). Para O se invierten
las obligaciones. Una cota heredada conserva su procedencia y sus supuestos;
no convierte por sí sola una conclusión parcial en Θ. Un resultado sin
demostración no equivale a tiempo constante ni a una prueba de divergencia.

El informe usa los nombres de medidas registrados por la función, identifica
el método de recurrencia y permite navegar a una causa pendiente cuando
existe una ubicación. Las pruebas de presentación comprueban el sentido de
las cotas, la ausencia de testigos inventados y la concordancia con el editor.

### Medición reproducible

`npm run report:complexity-performance` ejecuta doce programas fijos: búsquedas,
ordenamientos, producto matricial, grafos, tablas, Euclides, enumeración y
conteo de divisores. Hace una ronda de calentamiento y tres rondas medidas
con árboles nuevos. Comprueba igualdad de las funciones serializadas con el
calentamiento; la fecha del informe no forma parte de la comparación.
`npm run report:complexity-performance -- --json` conserva tiempos por programa,
tamaño del JSON en bytes, mediana, p95 y máximo. No mide activación de VS Code,
parseo, análisis semántico previo, transporte al webview ni render de KaTeX.

En Windows con Node.js 24.16.0, una corrida de cierre dio estas mediciones
locales (36 muestras por etapa, en milisegundos):

| Etapa | Mediana | p95 |
| --- | ---: | ---: |
| Análisis de costos | 102,99 | 890,04 |
| Construcción de funciones del informe y serialización | 0,61 | 6,21 |

La mediana inicial del análisis fue 102,35 ms y el p95 696,97 ms.
La variabilidad, especialmente en ordenamientos recursivos, no permite
afirmar una aceleración global. Para comparar, usar el mismo equipo, versión
de Node y carga similar, repetir la campaña y revisar las muestras lentas.
Los tiempos no se usan como umbral de CI ni cambian la confianza matemática.

Al dejar de repetir trabajo se midieron las dos versiones alternándolas en el
mismo equipo, tres veces cada una (mediana de las tres, en milisegundos):

| Análisis de costos | Mediana | p95 |
| --- | ---: | ---: |
| Antes | 102 | 1039 |
| Después de [no repetir trabajo](complexity.md#trabajo-que-no-se-repite) | 37 | 189 |

Ese cambio no toca los resultados: 2153 programas (los catálogos y otros al
azar) dieron el mismo informe, árbol de costo y líneas del editor, byte por byte.

Se reutilizan constantes inmutables y fórmulas sin cambios; no se construyen
claves de producto si no hay factores simbólicos que combinar. El webview
reutiliza el HTML de la misma fórmula y modo sólo durante la selección
actual (64 entradas y 262 144 unidades UTF-16 para claves y resultados).
Agotar ese presupuesto no elimina fórmulas: se renderizan sin almacenarlas.
La caché no interviene en los cálculos, no persiste y no relaja las
restricciones de KaTeX.

## Revisión en los dos sentidos

La revisión buscó conclusiones falsas ejecutando programas en los dos sentidos
de cada afirmación (ver [«Los dos sentidos de cada Θ»](complexity.md#generalización-variantes-transferencia-y-programas-aleatorios)).
Los catálogos no contenían ninguna; aparecieron al combinar funciones, reasignar
parámetros y cambiar los datos entre niveles de una recursión. Cada familia
quedó en el [catálogo de solidez](../../test/fixtures/complexity-soundness-catalog.js):

| Qué se confundía | Ejemplo | Antes | Ahora |
| --- | --- | --- | --- |
| El valor de entrada de un parámetro con el actual | `m = n`, un ciclo que parte `n` y dentro otro hasta `m` | Θ(n) | Θ(n log n) |
| Dos valores desconocidos del mismo nombre | dos ciclos hasta la posición que encontró una búsqueda | Θ(n²) | O(n²) |
| La variable `c` del programa con la constante de costo | `F(c)` con un ciclo hasta `c` | Θ(1) | Θ(c) |
| El signo de un orden | un ciclo hasta `Absoluto(5 - n)` | Θ(1) | Θ(n) |
| La medida `n` de una recurrencia con un parámetro `n` | `k` niveles que trabajan `n` | Θ(n²) | Θ(n·k) |
| El trabajo de un nivel con el de todos | `T(n, m) = T(n/2, m) + m` | Θ(log n + m) | Θ(m log n) |
| El peor nivel con el mejor caso | inserción recursiva, mejor caso | Θ(n²) | Θ(n) |
| Una recursión que cambia sus datos con una que no | `R(FALSO, n - 1)` | Θ(n²) | O(n²) |
| Un caso extremo ajeno con uno propio | `A[0] = x` y `BUSCAR(A, x)`, peor caso | Θ(n) | O(n) |
| Un argumento cualquiera con uno grande | `R(3, n)` con `si k > 5` | Θ(n²) | O(n²) |
| Lo que vale una variable en cada vuelta con una medida | `n = n - 1` y dentro un ciclo de `n` a 10 | Θ(m) | Ω(m) |
| Las primeras vueltas con las demás | dentro de un ciclo, otro de `i` a 5 que recorre `m` | Θ(n) | O(n·m) |
| El caso base con un nivel más | `T(n) = 2T(n/2) + 1` y `T(1) = m` | Θ(n + m) | Θ(n·m) |
| Los últimos niveles con los primeros | una recursión que recorre `m` sólo `si k == 1` | Θ(n·m) | O(n·m) |
| Un valor desconocido con uno grande | `G(A[0], n)` con un ciclo de `a` a 5 | Θ(1) | ? |
| Un segmento vacío con uno largo | `G(n + m, m)` con dos ciclos de `a` a `b` | Θ(n²) | Θ(1) |
| Lo que devuelven dos llamadas con los mismos datos | `a = Maximo(A[0], 0)`, `A[0] = A[0] + Longitud(A)`, `b = Maximo(A[0], 0)` y un ciclo de `a` a `b` que recorre `A` | Θ(n) | ? |
| Un arreglo con uno solo de sus nombres | `q = A`, llenar `q` y buscar en `A`, mejor caso | Θ(n) | O(n²) |
| Una matriz con los corchetes que declara | `F(M[], n, x)`, `q = M[0]`, llenar `q` y buscar en `M[0]`, mejor caso | Θ(n) | O(n²) |
| Un índice con un valor sin efectos | `B[CRECER(A)] = 0`, mejor caso | Θ(1) | O(n) |

La ejecución contradecía las conclusiones de 55 de 603 programas al azar con el
analizador anterior (semillas 1–200 de cada familia, 1–120 en la de parámetros).
Con el actual no contradice ninguna de las semillas probadas de esas familias,
varios miles. Es un muestreo: no demuestra que no queden otras.

De hecho quedaban. Las seis siguientes aparecieron después, al añadir dos
familias (trabajo en las primeras vueltas o en los últimos niveles, y auxiliares
con toda clase de argumentos) y medidas que no son proporcionales entre sí. En la
primera, la ejecución contradecía a la versión publicada antes en 64 de los 200
primeros programas; ahora en ninguno.

Las cuatro últimas filas se encontraron al analizar [los programas con
punteros](complexity.md#programas-con-punteros), y no dependen de ellos: un bloque
con dos nombres es lo mismo que un arreglo con dos nombres.

Los catálogos conservan sus resultados: 77 de 83 referencias y 30 de 30
variantes con Θ en ambos escenarios.

## Reproducción y cambios

Desde la raíz, con CLRS SDK compilado:

```sh
npm run test:complexity
npm run report:complexity-reference
npm run report:complexity-variants
npm run report:complexity-differential -- --count 1500 --seed 1
npm run report:complexity-differential -- --family extremos --count 500
```

1. Ejecutar la suite antes y después de cada bloque. También se ejecuta desde
   `test:unit`. Los informes sin opciones de escritura son de sólo lectura.
2. Revisar cada cambio por identificador y escenario. El
   [control compartido](../../test/support/ComplexityPrecisionContract.js)
   rechaza contradicciones, evidencia no verificable presentada como cota,
   excepciones, bajas de entradas y pérdidas de Θ o de dirección de una cota.
   Se permiten resultados desconocidos explícitos; no se cuentan como aciertos.
   El control no decide por sí solo cuál de dos cotas holgadas es mejor.
3. Tras justificar las diferencias, usar `-- --write-baseline` únicamente con
   el informe de referencia o variantes que corresponda. Revisar el diff por
   escenario y repetir las pruebas. Nunca regenerar automáticamente en CI.
4. Si una afirmación anterior resulta falsa, retirar esa afirmación prima sobre
   mantener el porcentaje. La actualización automática se bloquea: aportar un
   contraejemplo, la justificación y una prueba de regresión; revisar explícitamente
   el cambio de línea base. No cambiar el Θ esperado para hacer pasar la prueba.
