# Validación del análisis

Qué significa cada conclusión del [análisis de complejidad](complexity.md) y cómo se comprueba que es cierta. Las reglas con las que se
llega a ellas están en [qué sabe demostrar](complexity-proofs.md).

## Qué se afirma

La unidad de evaluación es **función, escenario, dominio y medidas de entrada**. Se analiza trabajo bajo el modelo de costos CLRS, no
segundos, memoria ni latencia del sistema. Un resultado Θ expresa un orden ajustado, no un número exacto de instrucciones. Los costos de
línea y las fórmulas exactas requieren sus propias pruebas.

Para cada vector de tamaños admisible `s`, sea `D(s)` la familia no vacía de entradas que cumplen las precondiciones y `C(x)` el trabajo de
una ejecución. El mejor caso es el mínimo de `C` en `D(s)` y el peor, su máximo, cuando existen. Un caso base de tamaño fijo no prueba un
mejor caso constante para tamaños crecientes. Las dimensiones son independientes salvo relación justificada. Por ejemplo, `n = Longitud(A)`
y `m = Longitud(B)` no implican `n = m`.

| Afirmación | Mejor caso | Peor caso |
|---|---|---|
| O(f) | Existe una entrada con costo ≤ c·f(s). | Toda entrada cuesta ≤ c·f(s). |
| Ω(f) | Toda entrada cuesta ≥ c·f(s). | Existe una entrada con costo ≥ c·f(s). |
| Θ(f) | Se justifican ambas direcciones para el mínimo. | Se justifican ambas direcciones para el máximo. |

Las constantes son positivas, independientes de la entrada y válidas para todos los tamaños suficientemente grandes del dominio declarado.
La existencia exige una familia realizable para esos tamaños, no una sola medición. Las condiciones del camino, los efectos de las llamadas
y las mutaciones deben ser compatibles. Si sólo se justifica una dirección, se conserva exclusivamente esa cota. El techo del peor caso
puede acotar el mejor; el piso del mejor puede acotar el peor. Ninguna de esas transferencias basta por sí sola para afirmar Θ.

### Obligaciones

- **Terminación:** no publicar un techo finito incondicional si la terminación de las entradas cubiertas por ese techo no está justificada.
  Distinguir no terminación demostrada de falta de prueba. Agotar un presupuesto de pasos sólo deja la medición inconclusa.
- **Condiciones:** conservar medida, hipótesis y alcance. Una conclusión condicionada nunca cuenta como Θ incondicional. Si falta evidencia,
  informar la cota válida o «no determinado». Un error semántico no es una cota.
- **Notación:** el campo `O(...)` del resultado no identifica la dirección. Se interpreta junto con `outcome`, confianza, tipo de cota y
  condiciones. `verified` por sí solo tampoco significa Θ. El informe y la cabecera deben coincidir con la función y el escenario de la
  cobertura.
- **Independencia:** el motor no puede consultar el catálogo ni identificar algoritmos por su nombre. Los órdenes de referencia se justifican
  por el algoritmo, no por el informe ni por el ajuste numérico.

## Cómo está hoy

| Catálogo | Programas | Θ en ambos escenarios | Escenarios con Θ | Contradicciones |
| --- | ---: | ---: | ---: | ---: |
| [Referencias](../../test/fixtures/complexity-reference-catalog.js) | 83 | 77 | 159 de 166 | 0 |
| [Variantes](../../test/fixtures/complexity-variants-catalog.js) | 30 | 30 | 60 de 60 | 0 |
| [Transferencia](../../test/fixtures/complexity-transfer-catalog.js) | 24 | 21 | 44 de 48 | 0 |

Los que faltan conservan una cota parcial, que es verdadera: [cuáles son](complexity.md#casos-abiertos). Son resultados sobre estos
catálogos, no una estimación para cualquier programa.

- **Referencias.** Algoritmos conocidos: recorridos, ordenamientos, búsquedas, divide y vencerás, recursión, programación dinámica y grafos,
  con su Θ de mejor y peor caso y las entradas que realizan cada uno.
- **Variantes.** Los mismos, escritos de otra forma: `mientras` en lugar de `para`, índices desde 1, recorridos descendentes, banderas en
  lugar de `retornar`, funciones auxiliares u otro punto medio. Las mejoras no deben ajustarse a ellas.
- **Transferencia.** Programas con sus propios argumentos de conteo, que no se usaron para ajustar el motor.
- **[Solidez](../../test/fixtures/complexity-soundness-catalog.js).** Programas pequeños, uno por cada
  [conclusión que no se debe confundir](#conclusiones-que-no-se-deben-confundir).
- **[Casos por resultado](../../test/fixtures/complexity-outcomes.js).** Uno por cada clase de respuesta, incluidos los errores semánticos y
  la no terminación. No cuentan como aciertos.

## Con qué se comprueba

| Pieza | Responsabilidad |
|---|---|
| [`AsymptoticNotation.js`](../../test/support/AsymptoticNotation.js) | Lee las notaciones del analizador y de los catálogos |
| [`AsymptoticOrderOracle.js`](../../test/support/AsymptoticOrderOracle.js) | Compara dos órdenes con matemáticas, sin usar el motor ni medir |
| [`EmpiricalComplexityOracle.js`](../../test/support/EmpiricalComplexityOracle.js) | Ejecuta cada llamada con CLRS VM (`testkit measure`) y cuenta su trabajo |
| [`EmpiricalGrowth.js`](../../test/support/EmpiricalGrowth.js) | Decide si unas mediciones son compatibles con un orden |
| [`ComplexityQualityMetrics.js`](../../test/support/ComplexityQualityMetrics.js) | Reúne las cifras de cada catálogo |

El orden esperado de cada entrada debe explicar los pasos medidos: así se valida también el propio catálogo. Ninguna conclusión puede
contradecir el orden esperado ni la ejecución, y no se admiten excepciones.

### Oráculo matemático

El [oráculo](../../test/support/AsymptoticOrderOracle.js) contrasta **el orden publicado frente al esperado**, no deduce el costo del
algoritmo ni verifica por sí solo que una implementación lo alcance. Sólo recibe árboles de la
[gramática de notaciones](../../test/support/AsymptoticNotation.js) y el dominio declarado. No importa el motor, cuenta pasos, consulta la
línea base ni decide por muestreo o tolerancia.

- `dimensions` lista medidas positivas independientes, por defecto `["n"]`. `variables(size)` sólo alimenta el contraste empírico. Aunque
  todos los ejemplos usen dos arreglos de igual longitud, `n·m` y `n²` son incomparables: en las familias `m = n²` y `n = m²` el cociente se
  invierte.
- `definitions` expresa identidades afines del problema. En el MCD recursivo la medida `n` representa a `b`. En mezcla y partición
  `r = p + n - 1` por tratarse de un intervalo inclusivo. Se cancela primero `(q - p) + (r - q) = r - p = n - 1`; un índice auxiliar sin
  cancelar no se convierte en tamaño de entrada.
- Los coeficientes y exponentes se operan como racionales exactos a partir de las cifras escritas: `n^1.005` crece más que `n`. Una base
  decimal aproximada como `1.618034` se compara como tal, no como prueba de que coincida con un número irracional.
- Por cada dimensión `x`, los productos se comparan en el orden `(x!)^f · b^x · x^p · log(x)^q · log(log(x))^r · …`. Se admiten, entre otros,
  exponentes racionales de polinomios, exponenciales de base racional positiva con pendiente entera y factoriales con desplazamiento entero
  fijo. Los logaritmos de base fija mayor que uno sólo difieren por constantes. Una resta no afín sólo pierde el sustraendo si es de orden
  estrictamente menor de manera uniforme.
- En sumas positivas finitas se conservan los términos no dominados. Para demostrar una inclusión basta que cada término esté acotado por uno
  del otro lado en todas las dimensiones. Para refutarla se exige separación estricta o una dimensión que supere todos los términos
  contrarios manteniendo las demás fijas y suficientemente grandes. No encontrar una dominación término a término no refuta la cota:
  `nm ≤ (n² + m²)/2` es un ejemplo.

En el JSON de `report:complexity-quality`, `cases[].symbolic` conserva el resultado. La dirección de la afirmación (Θ, O u Ω) se comprueba
por separado.

| `relation` | `comparison` | Significado |
|---|---:|---|
| `equivalent` | 0 | Se demuestran las dos inclusiones. |
| `smaller` / `larger` | −1 / 1 | Inclusión propia en el sentido indicado, no sólo un cociente en la diagonal. |
| `incomparable` | null | Se refutan ambas inclusiones. Contradice una cota incondicional en ese dominio. |
| `unverified` | null | Prueba insuficiente. `reason` identifica el límite, por ejemplo una cancelación posible, una dimensión sin declarar o un presupuesto agotado. |
| `not-applicable` | null | No se dispone de un orden afirmado comparable. |

### Oráculo empírico

Las entradas y el estado global se reconstruyen en cada muestra. Se acota también la inicialización, pero su costo no se atribuye a la
función.

#### Unidades y límites

- `steps`: los pasos de la llamada: instrucciones, condiciones e incrementos, incluidos los de las funciones que llama.
- `work`: lo que trabajan las bibliotecas. Lo cuenta CLRS VM mientras ejecuta: una unidad por elemento de entrada para `Copiar`, `Invertir`,
  `Unir` y `Ordenar`, que suma también sus comparaciones. `Contiene` e `IndiceDe` cuentan las posiciones consultadas; `Insertar` y
  `Eliminar`, las desplazadas. En cadenas se cuentan los caracteres leídos y los escritos: la longitud de la entrada para conversiones de
  mayúsculas/minúsculas, recorte, división y comprobación numérica; además, lo que se escribe nuevo en una sustitución; hasta el primer
  carácter distinto para prefijo/sufijo, y la longitud del resultado para `Subcadena`. Son unidades de trabajo CLRS, no instrucciones de la
  CPU. Las primitivas constantes como `Longitud` no añaden recorridos.
- El costo es la suma. El presupuesto predeterminado es de 3 000 000 por invocación. Sólo `returned` permite medir. `exhausted` y `error` no
  demuestran no terminación ni refutan por sí mismos una cota. Es un banco para casos locales controlados, no un entorno de ejecución
  arbitraria. No se simulan la entrada interactiva ni la GUI.

#### Qué decide una serie

El [contraste](../../test/support/EmpiricalGrowth.js) requiere tres o más tamaños positivos, distintos y crecientes, todos con pasos
positivos y notaciones evaluables. Para cada punto calcula `r = ln(pasos) − ln(f)`. Comprueba la mayor subida (O), la mayor bajada (Ω) o
ambas (Θ) entre **todos** los pares ordenados de tamaños. Mantener el mínimo y el máximo previos permite hacerlo en tiempo lineal.

1. Dentro de una tolerancia multiplicativa de 1,6: `consistent`. No prueba Θ.
2. Para `contradiction`, el desvío entre extremos debe superar la tolerancia y un punto interior debe separar dos tramos con desvío en la misma
   dirección de al menos √1,6 cada uno, sin una inversión mayor que 1,6.
3. Si al contrastar un piso los dos últimos cocientes `Δpasos/Δf` positivos se mantienen o caen por un factor no mayor que 1,6, un término
   aditivo podría explicar la desviación. La evidencia es insuficiente. Se registra `unverifiable`, igual que para picos, saltos aislados y
   muestras incompletas. No se recortan prefijos ni se imputan mediciones.

En las referencias de dos dimensiones, además de la diagonal (`joint`), se varía cada medida manteniendo la otra en el menor tamaño. Los
generadores reciben las dimensiones en el orden de `domain.dimensions`. Se exige compatibilidad en todos los perfiles. Si el propio Θ de
referencia no explica la ejecución, el contrato bloquea el resultado sin imputárselo al analizador. `cases[].empirical` conserva los
perfiles, las mediciones y los veredictos del catálogo y de la afirmación.

### Métricas

```sh
npm run report:complexity-quality
npm run --silent report:complexity-quality -- --json
```

El [informe](../../scripts/complexity/report-quality.mjs) analiza las fuentes actuales, no lee las líneas base. Es de sólo lectura. Si se
incumple el contrato de alguno de los dos catálogos, informa la infracción y devuelve un código distinto de cero. Un error inesperado de
análisis interrumpe la ejecución. No se publica una puntuación global que compense una pérdida de solidez con una mejora de velocidad.

[Las métricas](../../test/support/ComplexityQualityMetrics.js) separan los catálogos. Para cada uno, se informa el mejor y el peor caso por
separado y el conjunto de escenarios. Cada tasa contiene `numerator`, `denominator` y `percent` (un decimal; `null` si no hay denominador).
Se cuentan escenarios, no mediciones de tamaños.

| Dimensión | Numerador / denominador o unidad |
|---|---|
| Exactitud | Θ correcta sin condiciones / escenarios. La tasa conjunta exige Θ en **ambos** escenarios del mismo algoritmo. |
| Solidez observada | Cotas útiles / (cotas útiles + afirmaciones refutadas). No contar abstenciones como aciertos. Una tasa del 100 % sólo describe lo contrastado. |
| Cobertura útil | Θ, O u Ω incondicionales y compatibles con la evidencia / escenarios. Una O holgada puede ser útil sin ser exacta. |
| Generalización | Pares que conservan Θ en ambos escenarios / pares cuyo original alcanzó ambas Θ **en esta ejecución**. Se listan pérdidas y ganancias; varias variantes pueden compartir original. |
| Terminación local | Funciones con progreso demostrado / funciones con ciclo o recurrencia analizados. La tasa de decisión incluye además la no terminación demostrada. |
| Incertidumbre | Escenarios desconocidos, condicionados o no verificables / escenarios. Una contradicción se cuenta aparte. Cada código explicativo cuenta como máximo una vez por escenario; puede haber varios o ninguno. |
| Rendimiento | Tiempo total, p50, p95 y máximo del análisis de costo por programa. Los percentiles usan el rango superior entero. El JSON incluye el cambio neto de heap en bytes por muestra. |

La incertidumbre se calcula con el resultado del motor además de la clasificación del oráculo. Por ejemplo, si la terminación es condicional
pero no hay fórmula publicable (`O(?)`), aquí aparece como condicionado, no como desconocido. La terminación combina los estados de los
ciclos de la función objetivo y su perfil recursivo una vez por función. Se prioriza no terminación, luego condicional, desconocida y por
último terminación demostrada. No aplica si no hay ninguno de esos mecanismos; un error semántico se excluye. No se deduce terminación por
medir una ejecución ni se certifican todos los llamados.

El tiempo es observacional: una muestra por fuente, sin precalentamiento, sólo del análisis de costo. No se imponen umbrales ni se guardan
mediciones en las líneas base.

## Programas equivalentes

Una transformación metamórfica cambia la forma del programa preservando su comportamiento y el **orden** de trabajo en el dominio indicado.
No exige igual número de instrucciones. Por ejemplo, asignar el retorno a una variable temporal añade una operación por salida, no un
recorrido nuevo.

```sh
npm run report:complexity-metamorphic
npm run report:complexity-metamorphic -- --case insertion-sort --rule return-temporary
npm run report:complexity-metamorphic -- --count 10 --seed 1 --json
```

El [informe](../../scripts/complexity/report-metamorphic.mjs) es de sólo lectura. Sin opciones ejecuta referencias y controles. `--count`
añade esa cantidad de semillas **por generador** (ciclos y recursión) desde `--seed`. `--case` y `--rule` filtran los pares. Una selección
vacía es error. El JSON v1 separa los grupos e incluye el identificador, regla, número de comparaciones de comportamiento, escenarios y
ejemplos no estables. Una ejecución incompleta o un cambio de comportamiento impide validar el par y da salida distinta de cero. En modo
exploratorio los hallazgos del analizador se informan sin abortar; `--strict` sólo acepta estabilidad o ganancia, por lo que también rechaza
los controles negativos al seleccionarlos.

El [catálogo](../../test/fixtures/complexity-metamorphic-catalog.js) usa once referencias de desarrollo, no las variantes reservadas. Las
[reglas](../../test/support/ComplexityTransformations.js) actúan sobre el primer punto aplicable de una función elegida, usando el AST,
tokens y símbolos del lenguaje. Se trabaja con los programas controlados del banco, no con documentos de usuario. Cada regla se aplica por
separado.

| Regla | Invariante |
|---|---|
| `rename-local` | Renombra sólo las ocurrencias del mismo símbolo local, con un nombre fresco. |
| `return-temporary` | Evalúa la expresión de retorno una sola vez en el mismo punto. |
| `reverse-comparison` | Intercambia identificadores o literales numéricos simples e invierte el comparador. No permuta llamadas. |
| `guard-identity` | `VERDAD y (guarda)` conserva la evaluación de la guarda de un `si` o `mientras`. |
| `for-while` | Explicita el inicializador, la prueba del límite en cada vuelta y el avance ascendente o descendente del `para`. |

El [comparador](../../test/support/ComplexityMetamorphic.js) ejecuta ambas formas sobre copias independientes de las mismas entradas
(tamaños 4, 8, 16 y 32). Usa las familias del catálogo y sus perfiles por eje, o las cinco familias diferenciales. En recursión generada
transforma el auxiliar `R` y observa la entrada pública `F`. Se contrastan retorno, argumentos finales, identidad del arreglo devuelto
respecto a los argumentos y secuencia de `escribir`. Un fallo, 50 000 pasos agotados o más de 128 marcos no demuestran equivalencia ni no
terminación. Estas comprobaciones finitas sirven para rechazar transformaciones defectuosas, no para demostrar que dos programas arbitrarios
son equivalentes.

El contraste estático compara el mejor y el peor caso **por separado** con el oráculo matemático. Un cambio de Θ a O del mismo orden pierde
evidencia pero no contradice el orden. Un piso superior al techo opuesto sí es una contradicción. Una medida incomparable o sin prueba no se
iguala por texto. Se registra además la terminación local. Cuando hay un Θ de referencia, se contrasta cada lado con él para distinguir un
supuesto acierto que en realidad ya era falso. Dos abstenciones no cuentan como estabilidad.

Para conflictos, refutaciones, pérdidas y cambios de cota se intentan eliminar grupos de sentencias hermanas del original y **regenerar** la
variante con la misma regla. Se conservan la función objetivo, las declaraciones utilizadas y las salidas de recursión directa. Se descartan
eliminaciones inválidas o que cambien la conducta observada. Sólo se acepta una reducción si el par es más corto y reproduce los mismos
estados, direcciones, órdenes y terminación de ambos escenarios. La búsqueda es determinista, acotada por `--max-attempts` (32 candidatos
por defecto; 0 la desactiva), sin garantía de mínimo global. El par reducido es un reproductor del síntoma, no una nueva referencia
matemática.

## Programas al azar

[`RandomProgramDifferential.js`](../../test/support/RandomProgramDifferential.js) escribe funciones `F(A[], x)` con las formas que aparecen
en los cursos: ciclos ascendentes, descendentes y con `paso`, límites que dependen del ciclo externo, divisiones y duplicaciones, búsquedas
con dos condiciones, salidas tempranas, intercambios y variables que se eligen en una rama y se consultan después. Otra familia escribe
recursiones con un índice que avanza, retrocede o se duplica.

Cada programa se ejecuta con cinco familias de entradas y siete tamaños, de 16 a 1024, y se contrasta lo que vale para cualquier entrada:

- el O del peor caso es un techo para todas;
- el Ω del mejor caso es un piso para todas;
- todo orden afirmado exige que la ejecución termine.

Las series truncadas, los saltos aislados y los pisos con un término aditivo grande quedan inconclusos, y no cuentan como aciertos.

### Los dos sentidos de cada Θ

[`ExtremeCases.js`](../../test/support/ExtremeCases.js) busca además la entrada más cara y la más barata de cada tamaño: el peor caso debe
alcanzarse, y debe existir un mejor caso tan barato como se afirma. Lo aplican:

- [`complexity.extremes`](../../test/complexity.extremes.test.js), al catálogo de solidez y a los programas de
  [`RandomCallPrograms.js`](../../test/support/RandomCallPrograms.js): auxiliares que comparten un arreglo o reciben toda clase de
  argumentos, segundos nombres de un arreglo, parámetros que se reasignan, recursiones que cambian sus datos de nivel a nivel, y trabajo que
  sólo existe en las primeras vueltas o en los últimos niveles.
- [`memory.extremes`](../../test/memory.extremes.test.js), a las seis familias de
  [`RandomMemoryPrograms.js`](../../test/support/RandomMemoryPrograms.js): punteros y campos que se cambian por un camino y se usan por
  otro, bloques que se liberan solos, métodos que se llaman igual, posiciones que pasan a llevar a otra estructura y recursiones por un
  bloque.
- [`library.extremes`](../../test/library.extremes.test.js), a las cuatro de
  [`RandomLibraryPrograms.js`](../../test/support/RandomLibraryPrograms.js): cadenas, arreglos que se llenan y se vacían, funciones que se
  pasan a otras y funciones que fallan. Ahí sólo se comprueba que nada se salga de las cotas.

Con dos medidas se prueban también `m = n²/2` y `n = m²/2`. Si siempre fueran proporcionales, `n + m` crecería como `n` y no se notaría la
diferencia.

### Explorar más semillas

```sh
npm run report:complexity-differential -- --count 1000 --seed 1
npm run report:complexity-differential -- --family extremos --count 500
```

Las familias son `ciclos`, `recursion`, `extremos`, `biblioteca` y `memoria`, o `todas`.

**Un hallazgo es un aviso, no una demostración.** Con tamaños pequeños aún pesan los términos menores, y la entrada más barata puede no
estar entre las que se prueban. Antes de cambiar una conclusión hay que medir el programa con tamaños mayores y ver si el cociente entre los
pasos y el orden se estabiliza. Del mismo modo, no encontrar ninguno no demuestra que no los haya.

## La campaña completa

```sh
npm run report:complexity-validation
npm run report:complexity-validation -- --full --seed 1 --jobs 4
```

Reúne todo lo anterior. Es local y de sólo lectura. La versión corta usa diez semillas diferenciales y dos metamórficas por generador;
`--full` solicita 1500 y 50. Ambas incluyen los tres catálogos completos, los controles y la matriz. `--seed` fija el inicio de los dos
intervalos. Deben caber en enteros positivos de 32 bits. `--jobs` (1–8; por defecto 1 o 4) sólo distribuye el muestreo diferencial: la
identidad de un caso no depende del número de hilos.

El proceso falla si no se completa un lote, se incumple el contrato de un catálogo, cambia una expectativa de la matriz o se pierde la Θ de
un control. También falla si hay errores o contradicciones diferenciales, no hay contrastes compatibles en una familia o, a partir de 80
semillas por familia, menos del 80 % de sus fuentes tienen afirmaciones contrastables o menos del 80 % de los contrastes son compatibles. El
último umbral es de cobertura del banco de pruebas, **no de precisión Θ**. Cada fuente pesa una sola vez.

En las reescrituras se rechazan las pérdidas, los cambios de cota sin justificación, las refutaciones, los conflictos y toda ejecución
incompleta o con comportamiento distinto. Un par inconcluso sólo se admite en el muestreo generado y se registra por separado. El comando de
campaña no minimiza contraejemplos; para investigar un hallazgo se usa el identificador, la semilla y la regla con los informes específicos.
Ejemplos:

```sh
npm run report:complexity-differential -- --family ciclos --count 1 --seed 37
npm run report:complexity-metamorphic -- --count 1 --seed 2 --case recursion-2 --rule for-while
```

Con `--full` y las semillas 1 a 3000, los 3116 programas distintos de ciclos y de recursión no dieron ninguna contradicción. Aumentar semillas no garantiza
diversidad: dos que escriben el mismo programa se cuentan una vez.

## Lo que tarda

`npm run report:complexity-performance` ejecuta doce programas fijos: búsquedas, ordenamientos, producto matricial, grafos, tablas,
Euclides, enumeración y conteo de divisores. Hace una ronda de calentamiento y tres rondas medidas con árboles nuevos. Comprueba igualdad de
las funciones serializadas con el calentamiento; la fecha del informe no forma parte de la comparación.
`npm run report:complexity-performance -- --json` conserva tiempos por programa, tamaño del JSON en bytes, mediana, p95 y máximo. No mide
activación de VS Code, parseo, análisis semántico previo, transporte al webview ni render de KaTeX.

Para comparar, usar el mismo equipo, versión de Node y carga similar, repetir la campaña y revisar las muestras lentas. Los tiempos no se
usan como umbral de CI ni cambian la confianza matemática.

## Conclusiones que no se deben confundir

El motor llegó a afirmar algo falso en cada uno de estos casos. Aparecieron al combinar funciones, reasignar parámetros y cambiar los datos
entre niveles de una recursión, y cada uno tiene su programa en el
[catálogo de solidez](../../test/fixtures/complexity-soundness-catalog.js):

| Qué se confundía | Ejemplo | Orden |
| --- | --- | --- |
| El valor de entrada de un parámetro con el actual | `m = n`, un ciclo que parte `n` y dentro otro hasta `m` | Θ(n log n) |
| Dos valores desconocidos del mismo nombre | dos ciclos hasta la posición que encontró una búsqueda | O(n²) |
| La variable `c` del programa con la constante de costo | `F(c)` con un ciclo hasta `c` | Θ(c) |
| El signo de un orden | un ciclo hasta `Absoluto(5 - n)` | Θ(n) |
| La medida `n` de una recurrencia con un parámetro `n` | `k` niveles que trabajan `n` | Θ(n·k) |
| El trabajo de un nivel con el de todos | `T(n, m) = T(n/2, m) + m` | Θ(m log n) |
| El peor nivel con el mejor caso | inserción recursiva, mejor caso | Θ(n) |
| Una recursión que cambia sus datos con una que no | `R(FALSO, n - 1)` | O(n²) |
| Un caso extremo ajeno con uno propio | `A[0] = x` y `BUSCAR(A, x)`, peor caso | O(n) |
| Un argumento cualquiera con uno grande | `R(3, n)` con `si k > 5` | O(n²) |
| Lo que vale una variable en cada vuelta con una medida | `n = n - 1` y dentro un ciclo de `n` a 10 | Ω(m) |
| Las primeras vueltas con las demás | dentro de un ciclo, otro de `i` a 5 que recorre `m` | O(n·m) |
| El caso base con un nivel más | `T(n) = 2T(n/2) + 1` y `T(1) = m` | Θ(n·m) |
| Los últimos niveles con los primeros | una recursión que recorre `m` sólo `si k == 1` | O(n·m) |
| Un valor desconocido con uno grande | `G(A[0], n)` con un ciclo de `a` a 5 | ? |
| Un segmento vacío con uno largo | `G(n + m, m)` con dos ciclos de `a` a `b` | Θ(1) |
| Lo que devuelven dos llamadas con los mismos datos | `a = Maximo(A[0], 0)`, `A[0] = A[0] + Longitud(A)`, `b = Maximo(A[0], 0)` y un ciclo de `a` a `b` que recorre `A` | ? |
| Un arreglo con uno solo de sus nombres | `q = A`, llenar `q` y buscar en `A`, mejor caso | O(n²) |
| Una matriz con los corchetes que declara | `F(M[], n, x)`, `q = M[0]`, llenar `q` y buscar en `M[0]`, mejor caso | O(n²) |
| Un índice con un valor sin efectos | `B[CRECER(A)] = 0`, mejor caso | O(n) |

## Cambiar el analizador

1. Ejecutar `npm run test:complexity` antes y después. También se ejecuta desde `test:unit`. Los informes sin opciones de escritura son de sólo
   lectura.
2. Revisar cada cambio por identificador y escenario. El [control compartido](../../test/support/ComplexityPrecisionContract.js) rechaza
   contradicciones, evidencia no verificable presentada como cota, excepciones, bajas de entradas y pérdidas de Θ o de dirección de una
   cota. Se permiten resultados desconocidos explícitos; no se cuentan como aciertos. El control no decide por sí solo cuál de dos cotas
   holgadas es mejor.
3. Tras justificar las diferencias, usar `-- --write-baseline` únicamente con `report:complexity-reference` o `report:complexity-variants`.
   Revisar el diff por escenario y repetir las pruebas. Nunca regenerar automáticamente en CI.
4. Si una afirmación anterior resulta falsa, retirar esa afirmación prima sobre mantener el porcentaje. La actualización automática se bloquea:
   aportar un contraejemplo, la justificación y una prueba de regresión; revisar explícitamente el cambio de línea base. No cambiar el Θ
   esperado para hacer pasar la prueba.
