# Análisis de complejidad

El [contrato de precisión y la auditoría inicial](precision-contract.md) definen qué
significa cada resultado, cómo reproducir la línea base y cuándo se rechaza una
actualización. La suite completa se ejecuta con `npm run test:complexity`.
Para comparar las siete dimensiones de calidad, ejecutar
`npm run report:complexity-quality` ([criterios y salida JSON](precision-contract.md#métricas-multidimensionales--bloque-2)).

Las funciones GUI tienen modelos canónicos de trabajo directo. La espera humana,
el renderizado y la frecuencia de eventos no se convierten en costos constantes
de la sesión completa. Estado nativo o tamaños no demostrados conservan su
incertidumbre. Las fórmulas, medidas y límites se mantienen en el
[costo de las funciones gráficas](gui-cost-model.md).

## Complejidad algorítmica

El módulo `src/complex/` no es un único clasificador: construye y transforma evidencia en varias capas.

| Capa | Carpetas o archivos |
|---|---|
| Costos exactos y llamadas en expresiones | `CostAnalysisVisitor` (recorrido del programa), `cost-tree/` (nodos de funciones, condicionales y ciclos), `CostCallExpressions`, `algebra/` |
| [Valores que cambian](#valores-que-cambian-y-nombres-internos) | `ParameterEntryValues` (valor de entrada de un parámetro que se reasigna), `FunctionNameIsolation` (funciones con un nombre que el motor usa para otra cosa), `algebra/InternalNameMark`, `CostUnit`, `MeasureName`, `CostName` e `InternalCall` (nombres propios del motor), `iteration/LoopExitValue` |
| [Contratos paramétricos de biblioteca](precision-contract.md#contratos-paramétricos-de-la-biblioteca-estándar--bloque-10) | `LibraryCallContracts` y `iteration/MeasureStability`: trabajo por sitio de llamada, argumentos reales y longitudes conservadas o invalidadas. |
| [Evaluación y cortocircuito](precision-contract.md#evaluación-semántica-de-expresiones-y-cortocircuito--bloque-9) | `ir/ExpressionEvaluation`: orden de los operandos y argumentos, llamadas obligatorias, condicionales u omitidas y sus efectos en las cotas por escenario. |
| [Representación intermedia](precision-contract.md#representación-intermedia-y-normalización-semántica--bloque-6) | `ir/SemanticExpression` y `ir/FunctionIR`: condiciones equivalentes, temporales de uso único y ciclos de conteo. Las pruebas usan esta vista; los costos y las ubicaciones se obtienen del AST original. |
| Flujo de control y estado abstracto | `soundness/FunctionControlFlowPaths`, `control-flow/`, `abstract-domain/` |
| [Memoria y alias](precision-contract.md#memoria-abstracta-y-análisis-de-alias--bloque-7) | `abstract-domain/ReferenceMemory`, `control-flow/ReferenceAnalysis` y `ArrayRanks`: referencias por sitio, filas y copias, niveles de cada arreglo según su uso, retornos y obligaciones de escritura a través de parámetros. |
| [Funciones que reciben otras](#funciones-que-reciben-otras) | `received/`: `ReceivedFunctions` cambia cada función recibida por la que es, `ArrayWalks` escribe en CLRS las que recorren un arreglo, como `Mapear`, y `FunctionScopes` dice qué variables usa de fuera una función declarada dentro de otra. |
| [Errores](#errores) | `errors/`: `EndingFunctions` busca qué funciones pueden fallar y cuándo; `ErrorFlow` escribe cada error como una salida de la función, y `ErrorConditions` pasa una condición de una función a quien la llama. `received/AttemptedCalls` sigue lo que llama `Intentar`. |
| [Punteros y estructuras](#programas-con-punteros) | `memory/`: `MemoryProgram` escribe la memoria de `clrs.lib.mem` con variables, arreglos y funciones; `FieldVariables` decide qué campos se comportan como variables, y `ReleaseFlow`, qué se libera; `MemoryCallContracts` da el costo de cada función, y `MemoryExplanations`, por qué no se conoce uno. A qué estructuras y métodos lleva un puntero lo dicen `PointedStructures` y `CallTargets`, en `src/semantic`. |
| [Efectos y estabilidad de medidas](precision-contract.md#efectos-de-mutación-y-estabilidad-de-medidas--bloque-8) | `iteration/MeasureStability`: diferencia longitudes actuales y capturas escalares, invalida hechos por mutación y calcula el máximo estable para escrituras en índices fijos. |
| [Dominio relacional](precision-contract.md#dominio-abstracto-relacional-avanzado--bloque-11) | `abstract-domain/Octagon`: combina cotas de sumas y diferencias, proyecta variables y conserva relaciones comunes al unir caminos del CFG y de los escenarios. |
| [Invariantes de ciclo](precision-contract.md#inferencia-de-invariantes-de-ciclo--bloque-12) | `scenario/LoopInvariants` y `FactTransfer`: proponen y verifican relaciones en la entrada y en cada vuelta que continúa. El CFG conserva las cotas estables al ensanchar. |
| [Transiciones compuestas](precision-contract.md#transiciones-compuestas-y-demostración-de-terminación--bloque-13) | `iteration/CompositeTransitions` y `RankingAnalysis`: prueban descenso o contracción en bloques de vueltas, con guardas intermedias y límites de búsqueda. |
| [Entradas testigo y hechos](precision-contract.md#entradas-testigo-simbólicas-avanzadas--bloque-17) | `scenario/`: `FunctionInputs` (papel de cada parámetro), `InputWitness` y `SymbolicWitness` (familias de entrada), `WitnessEvaluation` (condiciones con un testigo), `ExecutionBounds` (cotas por testigo), `FactContext` y `FactTransfer` (hechos sobre índices, orígenes e invariantes de ciclo) |
| Ciclos | `iteration/LoopBodyPathAnalysis`, `LoopControlUpdates` y `LoopProgressionAnalysis` (caminos, actualizaciones y cotas de iteración), con un módulo por familia: `AdditiveProgression`, `MultiplicativeProgression` y `AffineProgression`; `IntegerProgression` (semántica entera), `RankingAnalysis` (funciones de rango), con `LoopPathExecution` (caminos de una vuelta) y `RankingBounds` (cotas), y `CountingArgument` (límites pagados con marcas) |
| Sumatorias | `summation/LoopCostAggregation` y `asymptotic/AsymptoticSummation`, `SummationClosedForm`: usan la trayectoria demostrada para acumular el trabajo; conservan el costo desconocido si no pueden justificar la suma |
| [Álgebra y sumas avanzadas](precision-contract.md#álgebra-simbólica-y-sumatorias-avanzadas--bloque-14) | `summation/PowerSums` comparte las identidades discretas; `asymptotic/RatioSeries` verifica el rango de los cocientes y `algebra/CostExpressionSymbols` protege los índices ligados. |
| [Análisis multivariable](precision-contract.md#análisis-asintótico-multivariable--bloque-15) | `GrowthTerm` compara cada dimensión; `AsymptoticOrder` reduce sumas y conserva mínimos; `AsymptoticOrderComposer` sustituye las medidas de las llamadas. |
| [Estructura de arreglos y matrices](precision-contract.md#propiedades-estructurales-de-arreglos-y-matrices--bloque-16) | `iteration/StructuralMeasures` comparte longitudes con los ciclos y la biblioteca. `summation/RowSummation` separa filas y celdas al justificar un recorrido completo. |
| Funciones | `function-summary/`, `function-semantics/` (`ReturnRange`, `SizeEffects`), `call-graph/`; `FunctionCostCallResolution` y `FunctionOrderComposition` resuelven llamadas y aplican los argumentos del llamador; `scenario/WitnessTransfer` y `asymptotic/ArgumentDomain` deciden [qué casos extremos hereda](#casos-extremos-a-través-de-una-llamada) |
| Recurrencias | `recurrence/`: medidas (`RecurrenceMeasures`, `IndexGrowthMeasure`), escala de guardas y caminos (`ConditionAtScale`, `RecursionBoundary`), perfil de escenarios y solvers (`EuclideanReduction`, pivote libre); `LevelToll` acota el trabajo de todos los niveles y `FinalLevels` cuenta los últimos; `FunctionRecurrenceResolution` y `RecursionWitnesses` conectan estos modelos con el análisis de llamadas y los testigos |
| Clasificación | `asymptotic/AsymptoticClassifier` (orden de una expresión), `ConditionAnalysis` (condiciones a escala), `ExitValueElimination` y `CostTreeClassification` (árbol de costo), con `WitnessConclusions` y `ScenarioConclusions` (confianza por escenario) y `LineOrders` (orden de cada línea) |
| Proveniencia | `provenance/`: registra sustituciones, métodos y motivos; la caché y la cadena de llamadas son propias de cada análisis |
| Causas de «no determinado» | `unknown/` |
| Presentación | `report/`: `ScenarioBounds` (única fuente de cada conclusión), `CostLinePresentation` (costo en línea y hover), `ComplexityReportBuilder` (informe) |

### Flujo simplificado

```text
AST semánticamente válido
├─ CFG + SSA + contexto relacional
│  ├─ Transiciones y terminación → Sumatorias simbólicas ─┐
│  └─ Entradas testigo y hechos ─┐                        │
├─ Expresión de costo ◄──────────┘ ───────────────────────┤
└─ Grafo de llamadas y resúmenes → Recurrencias y SCC ────┤
                                                          ▼
                                             Clasificador asintótico
                                                          ▼
                                    Confianza, condiciones y proveniencia
                                                          ▼
                                                   ScenarioBounds
                                                   ├─ Informe React + KaTeX
                                                   └─ Costo en línea y hover
```

### Trabajo que no se repite

El mismo costo aparece en muchos nodos: en el ordenamiento por mezcla, 460 expresiones distintas se simplificaban 35 000 veces. Tres reglas lo evitan sin cambiar ningún resultado:

- **Dos expresiones iguales son el mismo objeto** ([`CostExpression.js`](../../src/complex/algebra/CostExpression.js)). Se crean siempre con `CostExpressionFactory` y no cambian. Al terminar de analizar o de presentar un programa se olvidan (`sharingExpressions`): no queda en memoria nada del documento.
- **Una función pura calcula una vez por objeto** ([`IdentityMemo.js`](../../src/complex/algebra/IdentityMemo.js)): simplificar, ordenar, reunir los símbolos o recorrer un fragmento del programa. Sólo vale si el resultado depende de ese objeto y de nada más.
- **Una expresión se clasifica una vez por contexto** ([`ClassificationMemory.js`](../../src/complex/asymptotic/ClassificationMemory.js)), salvo que llame a una función: resolver una llamada depende de cuáles se están resolviendo y queda anotado en su proveniencia.

Recorrer o cambiar una expresión pasa por [`CostExpressionParts.js`](../../src/complex/algebra/CostExpressionParts.js). Si nada cambia, devuelve la misma.

### Regla de solidez

`O(?)` o un estado parcial es una respuesta válida cuando no existe una demostración segura. No debe reemplazarse por una clasificación optimista. Toda ampliación debe acompañarse de:

1. prueba positiva;
2. contraejemplo de solidez;
3. prueba metamórfica cuando aplique;
4. causa estructurada para los casos aún no resueltos;
5. si corrige una afirmación falsa, su programa en el [catálogo de solidez](../../test/fixtures/complexity-soundness-catalog.js).

### Valores que cambian y nombres internos

Un orden se escribe con valores de entrada. Confundir uno de ellos con el valor que tiene la variable en otro momento produce un orden falso, así que cada valor tiene su propio nombre:

- **Parámetro que la función reasigna** ([`ParameterEntryValues.js`](../../src/complex/ParameterEntryValues.js)). En `m = n; mientras n > 1 …: n = Piso(n / 2)`, `m` vale el `n` de entrada, no el actual. Antes de analizar, el parámetro se separa de la variable que se modifica con una copia sin costo. El informe los muestra con el mismo nombre.
- **Valor desconocido** (`unknownValueName`). Lo que sale de una rama, de una vuelta o de `leer` recibe un nombre por punto del programa. Dos valores desconocidos de `i` en dos momentos no se cancelan ni se comparan entre sí. Tampoco se supone que sean grandes ni positivos: después de varios `n = n - 1`, un ciclo de `n` a 10 da cada vez más vueltas.
- **Lo que devuelve una llamada** (`calledValueName`). Dos veces `Aleatorio(1, n)` no es dos veces el mismo número, ni lo es `IndiceDe(A, x)` antes y después de escribir en `A`. Si el motor no conoce el valor, lleva el punto del programa donde se llamó. En una fórmula se distinguen por su línea: `⟨Aleatorio⟩_4`.
- **Dato de la memoria** (`readValueName`). Lo que se lee con un puntero y no se conoce se nombra como está escrito, `v.cantidad` o `*p`, para poder decir de qué depende un costo (ver [Programas con punteros](#programas-con-punteros)).
- **Valor al salir de un ciclo** ([`LoopExitValue.js`](../../src/complex/iteration/LoopExitValue.js)). Es exacto sólo si el avance lo demuestra (de uno en uno hasta la cota). Si no, es `salida(variable, desde, hasta)`: una potencia de dos que pasa de `n` queda entre `n` y `2n`. [`ExitValue.js`](../../src/complex/algebra/ExitValue.js) los crea y los reconoce, igual que el valor que devuelve una llamada.
- **Vuelta de un ciclo** (`turnName`). El índice de una sumatoria sobre las vueltas de un ciclo no es la variable del ciclo. La presentación la escribe `i'` (ver [Cómo se escribe un costo](#cómo-se-escribe-un-costo)).
- **Nombres del analizador.** La constante de costo `c` y la medida `n` de una recurrencia llevan una marca invisible. Un programa puede tener una variable `c` o un parámetro `n` que no sea la medida.
- **Nombres de función** ([`FunctionNameIsolation.js`](../../src/complex/FunctionNameIsolation.js)). El costo de `AREA` se llama `TAREA`, y el motor escribe `floor`, `ceil` o `salida` para sus propias operaciones. Una función del programa con uno de esos nombres, o con el de una de la biblioteca, lleva la misma marca. Nada se deduce de cómo se llama: que `max(a, b)` devuelve el mayor se demuestra con sus `retornar`, igual que en `mayor(a, b)`.
- **Tablas por nombre** ([`NameTable.js`](../../src/complex/algebra/NameTable.js)). Los coeficientes y los exponentes se guardan por nombre en tablas que no heredan nada. En un objeto corriente, una variable llamada `constructor` encontraría una función de JavaScript.

### Decisiones para entradas grandes

Una comparación entre medidas se decide «a escala»: `n > 5` es verdadera para entradas grandes. Eso vale para el orden de la función, pero no para quien la llama con `3`. `FactContext.decide` anota las medidas de cada comparación que no vale desde 0 (`scaleDecided` en el nodo de la función); con ellas se sabe qué argumentos quedan fuera de lo demostrado.

El **signo** también cuenta. `Absoluto(5 - n)` crece con `n`, y un ciclo de 1 a `n * n / (5 - n)` no da vueltas. Cada orden conserva su signo eventual (`EventualSign`); si no se conoce, no se publica.

**Lo que también vale poco.** Un índice empieza en un valor pequeño, una recursión termina en uno y `G(i % 7, m)` nunca recibe otro. Ahí un ciclo de `k` a 5 sí da vueltas y `si k < 5` sí se cumple, aunque para valores grandes no cuesten nada. Cada contexto de clasificación anota lo menos que valen esos nombres (`lowestValues`), y ese trabajo no se descarta:

- **En una sumatoria**, si `5 - i` sólo baja, ninguna vuelta da más que la primera. Con un trabajo constante dentro, el orden no cambia; si dentro se recorre `m`, queda O(n·m).
- **En una llamada**, el nodo de la función guarda qué parámetros descartan una rama o un ciclo al suponerse grandes (`losesWorkWithSmall`). Si uno recibe un valor pequeño, el mejor caso de la función no vale para esa llamada: sólo se sabe que no pasa del peor.
- **En una recursión**, los niveles pequeños se cuentan aparte (ver «Últimos niveles» en [Recursiones](#recursiones-mejor-caso-salidas-tempranas-pivotes-y-euclides)).

### Confianza por escenario: cuándo se afirma Θ

Cada nodo del árbol de costo conserva una expresión de mejor y de peor caso y una confianza para cada una (`ScenarioCost`). La confianza decide si el informe presenta Θ, O, Ω o una cota estructural. Tres reglas sólidas permiten afirmar Θ sin conocer qué rama ejecuta cada entrada:

1. **Ramas uniformes** ([`ConditionalCost.js`](../../src/complex/cost-tree/ConditionalCost.js)). Si ninguna rama del `si` contiene `retornar`, todas continúan con las mismas instrucciones. Si además todas las rutas, incluida la falsa implícita, tienen el mismo orden ajustado (`haveUniformTightOrder`, en [`UniformOrder.js`](../../src/complex/asymptotic/UniformOrder.js)), el máximo y el mínimo conservan ese orden. Entonces la confianza del condicional es la combinación de la de sus ramas, en lugar de `upper-bound` (peor caso) y `syntactic-bound` (mejor caso). La clasificación no usa contexto: una llamada o un costo desconocido hace fallar la comparación.
2. **Ciclos limitados por su conteo** (`loopConfidence`, en [`LoopCost.js`](../../src/complex/cost-tree/LoopCost.js)). La confianza de un ciclo no puede superar la de su número de iteraciones. Un conteo que sólo acota por arriba (salida temprana o caminos con pasos distintos) limita el ciclo a `upper-bound`, aunque su cuerpo sea uniforme.
3. **Encierro del peor caso** (`encloseWorstCase`, en [`ScenarioConclusions.js`](../../src/complex/asymptotic/ScenarioConclusions.js)). El mejor caso nunca supera al peor con el mismo tamaño. Si el mejor caso es Θ(f) demostrado y el peor es O(f) con el mismo orden completo, el peor caso también es Θ(f), aunque su propia clasificación sólo diera un techo. La regla exige que las condiciones de la cota inferior estén incluidas en las del peor caso. Así se resuelve el peor caso de las recursiones cuyo camino recursivo es forzado a escala (Hanói, Fibonacci, factorial, divide y vencerás).

Además, **quien llama hereda la certeza del llamado** (`boundByCallees`, en `ScenarioConclusions`). El costo de una función se compone con el orden del mejor o del peor caso de las funciones que llama, y ese orden puede ser sólo una cota. Por ejemplo, G con una rama que nunca corre tiene peor caso O(n), y cuesta Θ(1). Si el escenario de quien llama es exacto y alguna llamada (fuera de su propia recursión) va a una función cuyo escenario no lo es, el costo se clasifica de nuevo con esas llamadas reemplazadas por una constante. Si el orden no cambia, esas llamadas no lo determinan y el escenario sigue exacto (un ciclo propio Θ(n²) más una llamada O(n)). Si cambia, queda con la certeza del llamado: cota inferior si todos los llamados inciertos sólo la tienen, cota superior en otro caso. Para esto, `AsymptoticAnalysisService` clasifica las funciones en el orden del grafo de llamadas (primero las llamadas) y conserva el orden del programa en los registros. Antes, una función que sólo llamaba a G afirmaba Θ(n). Las líneas con ciclos ya eran sólidas, porque sus cotas inferiores usan las cotas inferiores demostradas del llamado.

### Entradas testigo: mejor y peor caso de funciones no recursivas

El mínimo sintáctico de cada `si` no es una cota sólida del mejor caso: puede elegir una rama que ninguna entrada toma (`si P[i]` en la criba de Eratóstenes, donde `P` lo calcula el algoritmo). Para las funciones no recursivas, el mejor y el peor caso se acotan con **entradas testigo** ([`InputWitness.js`](../../src/complex/scenario/InputWitness.js)) y **cotas de ejecución** ([`ExecutionBounds.js`](../../src/complex/scenario/ExecutionBounds.js)):

- **Valores controlables.** Los elementos de los arreglos de entrada y las variables o arreglos locales que sólo reciben copias de ellos forman el *pool*. Un arreglo pasado a otra función (salvo `Longitud`) queda fuera. Los escalares libres son parámetros que sólo se comparan con el pool, y las banderas libres, parámetros que sólo se usan como condición. Entre los demás, un parámetro es una medida de entrada sólo si actúa como tamaño: aparece en la guarda o los límites de un ciclo, en los argumentos de una llamada (también la recursiva) o en una variable que llega a ellos. Los que no (`si x > 0`) son parámetros de valor: no definen dimensiones independientes.
- **Testigos constantes.** Cada uno asigna al pool una constante mayor o menor que todo literal, a los escalares libres y a los parámetros de valor el mismo valor, uno más o uno menos, y a las banderas VERDAD o FALSO. Como la función sólo copia esos valores, cada comparación entre ellos tiene el mismo resultado en toda la ejecución. Las comparaciones entre medidas se deciden a escala (`n > 0` es verdadera para entradas grandes) y cualquier otra queda abierta.
- **Familias simbólicas.** [`SymbolicWitness.js`](../../src/complex/scenario/SymbolicWitness.js) propone asignaciones compatibles con las comparaciones, por ejemplo `a = -1, b = 0, c = 1` para `a < b y b < c`, o `x = Longitud(A) - 1`. Un arreglo estable puede seguir una regla como `A[k] = 2·k`. El análisis vuelve a evaluar las guardas con una sola asignación por recorrido. Si no demuestra la comparación, conserva las dos posibilidades.
- **Cotas por oráculo.** Para cada testigo, y para un oráculo sin testigo, cada nodo conserva un costo mínimo (`low`), uno máximo (`high`) y si sale de la función. Las ramas abiertas toman el mínimo o el máximo y las decididas, sólo la suya. Un ciclo cuya guarda es falsa al entrar no itera. Un ciclo con bandera (`mientras cambio`, con `cambio = FALSO` al inicio del cuerpo) hace una sola vuelta si el testigo descarta toda rama que la reactiva. Lo que sigue a una salida segura no se ejecuta.
- **Guardas compuestas.** En `mientras a y b`, si un átomo como guarda única tiene un número de iteraciones demostrado, el ciclo itera a lo sumo esa cantidad (`analyzeConjunction`). Bajo un testigo que hace verdaderos los demás átomos, itera exactamente esa cantidad; si alguno es falso, no itera.
- **Conclusiones** (`boundByWitnesses`, en [`WitnessConclusions.js`](../../src/complex/asymptotic/WitnessConclusions.js)). El mejor caso es el costo del testigo más barato (`boundedBest`, que reemplaza al mínimo sintáctico en el resumen de la función). Es Θ cuando la cota inferior de toda ejecución (`boundedLower`) alcanza su orden. Si no tiene un orden conocido, se comunica esa cota inferior (Ω). El peor caso pasa a Θ cuando el costo mínimo de algún testigo alcanza su cota superior.
- **Llamadas.** Las cotas inferiores resuelven las llamadas con el escenario `lower`: el resumen `lower` del llamado si no es recursivo, su mejor caso si es una recursión con mejor caso demostrado, y su costo constante en otro caso.

Así se demuestran, por ejemplo, la búsqueda lineal (Θ(1) / Θ(n)), el mejor caso de inserción (Θ(n)), la burbuja con bandera (mejor caso Θ(n)) y el mejor caso del ordenamiento por montículos (Θ(n)).

### Testigos ordenados, orígenes y hechos sobre índices

Los testigos constantes no producen comparaciones estrictas verdaderas entre elementos. Hay dos testigos más, **ascendente** y **descendente**, para los arreglos de entrada que la función no pasa a otra función, no lee con `leer`, no reasigna y no copia como un todo. Pueden escribir sus elementos. Cada valor de la entrada se identifica por su **origen**, la posición que ocupaba al empezar: vale `H + k` en el ascendente y `H + M - k` en el descendente, con `H` mayor que todo literal y `M` mayor que toda longitud. Los valores son distintos, así que comparar dos valores copiados de la entrada equivale a comparar sus orígenes.

El **contexto de hechos** ([`FactContext.js`](../../src/complex/scenario/FactContext.js)) se propaga en orden de ejecución ([`FactTransfer.js`](../../src/complex/scenario/FactTransfer.js)) y guarda:

- definiciones afines, como `n = Longitud(A)` o, al entrar a un `para`, `i = 0`;
- desigualdades: la guarda de cada ciclo al inicio de su cuerpo, la condición de un `si` en su rama verdadera y las negaciones de las anteriores en las demás;
- orígenes de escalares: después de `clave = A[j]`, el origen de `clave` es `j`;
- regiones de arreglos: `∀x ∈ [desde, hasta]: bajo(x) ≤ origen(A[x]) ≤ alto(x)`. Al empezar la función cada arreglo ordenable cumple la identidad en `[0, Longitud(A) - 1]`.

Una escritura `A[t] = v` conserva una región si `t` queda fuera de ella o si el origen de `v` respeta sus cotas en `t`; si no, recorta el extremo sobrescrito o descarta la región cuando no puede aislarlo. Una asignación invertible (`i = i - 1`) reescribe los hechos sobre `i` en vez de olvidarlos. Al final de un `si` se conservan los hechos que todas las ramas implican.

El **invariante de cada ciclo** se infiere al estilo Houdini. Los candidatos son:

- los hechos de la entrada que el ciclo puede invalidar;
- el avance de las variables monótonas (con `i = i - 1`, `i ≤ i₀`);
- sumas, diferencias y avances proporcionales entre contadores; umbrales de las ramas y asignaciones, incluidos los extremos de una bandera que alterna;
- guardas relajadas por un paso (`i >= -1`);
- para cada región identidad y cada variable monótona `v`, la parte aún no recorrida (identidad en `[v, hasta]`) y la ya recorrida, con orígenes dentro de sí misma (`[0, v - 1]` con orígenes en `[0, v - 1]`);
- cada región recortada o extendida en una posición.

Se descarta todo candidato que una vuelta no preserva hasta llegar a un punto fijo. Los invariantes se memorizan por ciclo y contexto de entrada. Las plantillas escalares adicionales y las regiones tienen presupuestos separados. El informe sólo descarta una rama por un invariante si lo demuestra sin hipótesis de crecimiento de la entrada. La prueba de terminación es independiente.

En el ordenamiento por inserción, el invariante del ciclo externo es «`[0, j - 1]` guarda orígenes en `[0, j - 1]` y `[j, Longitud(A) - 1]` conserva la identidad». En el ciclo interno, `A[i]` (con `0 ≤ i ≤ j - 1`) tiene origen menor que `j = origen(clave)`. Con el testigo descendente, `A[i] > clave` vale en todo el ciclo interno, que hace exactamente `j` vueltas: el peor caso es Θ(n²).

El mismo razonamiento cubre una frontera desplazada en una posición y un valor transportado por intercambios sucesivos. Al escribir en un extremo, el intervalo restante sigue intacto. La celda escrita sólo recibe un origen exacto si se demuestra que sus dos cotas coinciden. Las regiones propuestas deben valer al entrar y mantenerse al repetir el ciclo.

La **primera vuelta** de un ciclo también se especializa ([`FirstIteration.js`](../../src/complex/scenario/FirstIteration.js)): si con los valores iniciales la primera vuelta sale de la función con seguridad, el ciclo cuesta a lo más una vuelta. Así, en la detección de duplicados, el ciclo interno de la primera vuelta del externo (`i = 0`) entra y, con un testigo constante, retorna.

Con esto, el palíndromo y la comprobación de orden tienen mejor caso Θ(1), la detección de duplicados Θ(1) / Θ(n²) y la inserción Θ(n) / Θ(n²).

Como el resto de los testigos, este análisis supone que los índices de lectura están dentro del arreglo y que las escrituras no cambian la longitud de los arreglos de entrada.

El peor caso de la burbuja con bandera sigue sin determinarse. Acotar el número de pasadas exige demostrar que cada una fija un elemento, un argumento de corrección del ordenamiento que las regiones de orígenes no expresan.

### Ciclos `para` con paso

Como en CLRS (`by`), el lenguaje garantiza que el paso de un `para` es mayor que cero en cada vuelta: un literal inválido es un error semántico y un valor calculado inválido detiene el programa. [`LoopIterationAnalyzer.analyzeExplicitStep`](../../src/complex/iteration/LoopIterationAnalyzer.js) usa esa garantía:

- **Paso que el ciclo no cambia.** `analyzeSymbolicStep` ([`AdditiveProgression.js`](../../src/complex/iteration/AdditiveProgression.js)) cuenta `max(0, ⌊(b − a)/k⌋ + 1)` vueltas aunque `k` sea simbólico: `paso k` da Θ(n k^-1 + 1) y, con el índice de un ciclo externo como paso, la suma armónica da Θ(n log n). El supuesto del informe explica que el índice avanza de `k` en `k`.
- **Paso que depende del ciclo.** Si el paso usa la variable de control o algo que el cuerpo escribe, se analiza el `mientras` equivalente, cuyo cuerpo termina con el incremento: `paso i` duplica el índice y da Θ(log n). Un paso así nunca se resuelve con su valor de entrada (`variesDuringLoop`): con `k = 1` antes del ciclo y `k = k * 2` en el cuerpo, tratarlo como 1 afirmaría un Θ(n) falso.

Con paso explícito, la variable del ciclo nunca cruza su valor inicial en la dirección contraria (`forVariableInterval`). Un paso constante sigue la ruta aditiva de siempre.

### Funciones de rango, valores de salida y medidas de segmento

Cuando el análisis estructural no reconoce un ciclo `mientras`, [`RankingAnalysis.js`](../../src/complex/iteration/RankingAnalysis.js) busca una **función de rango**. Cada camino del cuerpo se ejecuta simbólicamente con intervalos de expresiones afines; `Piso` se aproxima con su error de redondeo. Las medidas candidatas salen de la guarda: la holgura de cada átomo afín (`b - a` para `a < b`, que vale al menos 1 mientras se cumple) y la suma de todas. Una medida acota las iteraciones si en todo camino que continúa:

- baja al menos 1 (aditiva): a lo más `M₀` vueltas. Así se acota la escalera, cuya medida es `(n - i) + (j + 1)`;
- queda en a lo más la mitad: a lo más `⌈log₂(M₀ + 1)⌉` vueltas. Así se acotan las búsquedas binarias, incluso con salida temprana o con `sino si`;
- crece geométricamente hacia la cota: `v + k` al menos se duplica en cada camino y una guarda acota `v`. Así se acota el hundimiento iterativo de un montículo (`i + 1` se duplica hacia `n/2`).

Las actualizaciones deben ser enteras: una división real que se acerca a 0 sin alcanzarlo no tiene función de rango.

Si una sola vuelta no basta, el motor compone de dos a cuatro vueltas simbólicas. Por ejemplo, si un exponente positivo se divide por dos cuando es par y se le resta uno cuando es impar, cada par de vueltas completas lo reduce al menos a la mitad. El certificado conserva la medida, la longitud del bloque y los caminos considerados. Es una **cota superior**, no una trayectoria exacta. La cota inferior se verifica por separado. Una bandera de salida puede acortar el recorrido a una vuelta para un testigo y permanecer activa en otro.

Por átomo y por camino se registra cuánto puede bajar su holgura. Un testigo que descarta caminos obtiene así una **cota inferior**: el ciclo no termina antes de que alguna holgura se agote. Con un arreglo constante mayor que `x`, la escalera baja una columna por vuelta (Θ(n)). Con `x` mayor que todo, la búsqueda binaria sólo sube `p` y hace Θ(log n) vueltas.

Si una suma de variables sube exactamente 1 en cada camino (en la mezcla, `i + j`), el ciclo tiene un **contador exacto**: sus vueltas son el avance de esa suma, expresado con los **valores de salida** de las variables. Cada valor de salida es `salida(id, desde, hasta)`, con las cotas que dan la guarda y el avance; los ciclos siguientes lo usan como valor inicial. Al clasificar, [`ExitValueElimination.js`](../../src/complex/asymptotic/ExitValueElimination.js) evalúa el costo en las esquinas de la caja de valores de salida:

- si el costo es multilineal en ellos y todas las esquinas tienen el mismo orden ajustado y no negativo, ese es su orden (si el orden es constante, cada esquina debe ser además una constante positiva). En la mezcla, las vueltas del primer ciclo y los restos de los otros dos suman siempre `n + m`;
- si las esquinas difieren, su suma es una cota superior;
- cualquier otra forma deja el orden desconocido.

Una diferencia de dos parámetros con el mismo coeficiente (`max(0, r - p)` o `r - p`) es una **medida de segmento**: su orden es el de la longitud `r - p`, no `O(p + r)`. Si los segmentos de una expresión forman una cadena (`p < q < r`), se escriben con los huecos consecutivos (`r - p = (r - q) + (q - p)`), una identidad exacta que da a todas las esquinas la misma forma. Así, la partición es Θ(r - p), la mezcla Θ((q - p) + (r - q)) y el ordenamiento por mezcla, que sustituye los segmentos del llamado por las diferencias de sus argumentos, Θ(n log n). En una recurrencia, los segmentos sobre los símbolos de su medida se resuelven con la propia medida.

El peor caso del montículo queda en O(n log n): su cota inferior necesita un testigo que conserve el orden de montículo a través de los intercambios (ver «Casos abiertos»). Una cola por índices, cuyo límite crece dentro del ciclo, se acota con el argumento de conteo (ver «Recursión por índice y argumento de conteo»).

### Sumatorias: formas cerradas, recortes y cotas

Un ciclo anidado se resume con una sumatoria sobre las vueltas del externo. El simplificador usa `i = a + ht` y el número efectivo de términos para cerrar polinomios de grado hasta seis con inicio entero constante y paso entero positivo. El cierre no captura los símbolos libres al sustituir parámetros.

[`AsymptoticSummation.js`](../../src/complex/asymptotic/AsymptoticSummation.js) intenta primero reconocer una suma completa de cocientes sobre un rango positivo (`Σ log(n/i) = Θ(n)`, `Σ Piso(n/i) = Θ(n log n)` para `i = 1…n`). Después prueba:

1. **Familias de un índice** con límite `n^α`: para `a > −1`, Σ i^a log^b i = Θ(n^{α(a+1)} log^b n). En el umbral armónico, Σ 1/i = Θ(log n) y Σ 1/(i log i) desde 2 es Θ(log log n). Las geométricas crecientes conservan el exponente del límite real y los pesos polinómicos. También se reconocen límites logarítmicos simples y geométricas convergentes.
2. **Forma cerrada exacta** ([`SummationClosedForm.js`](../../src/complex/asymptotic/SummationClosedForm.js)): un término polinómico en índices y medidas se reduce con las sumas de Faulhaber (`Σ_{j=a}^{b} j^k = S_k(b) - S_k(a - 1)`). Así se cierran los rangos que dependen del índice externo (`j = i + 1 … n`): los tríos ordenados son `n(n - 1)(n - 2)/6`. La fórmula sólo se usa si los extremos son enteros y la longitud de cada rango es no negativa. Para sustituir `max(0, L)` por `L` se demuestra que `L ≥ 0` en la región de índices. Además, los símbolos libres deben ser medidas: un índice externo o una variable local no crecen necesariamente con la entrada. Si hay redondeos lineales de una medida, el análisis puede demostrar el mismo orden en todas las clases de residuos de periodo 2–8 sin afirmar una igualdad polinómica.
3. **Reflexión:** `Σ_{t=0}^{b} f(b - t) = Σ_{k=0}^{b} f(k)`, para términos que decrecen con el índice (`log(n - 1 - t)`).
4. **Recorte:** si el término contiene `max(0, n^p/i^q - i^r)`, sólo aporta hasta `i ≍ n^{p/(q + r)}`. Por ejemplo, iniciar en `i²` y avanzar de `i` en `i` hasta `n` sólo aporta hasta √n: sumar sobre **todos** los índices da O(n log n). Si una tabla local selecciona exactamente los primos, el conteo de múltiplos refina la criba a Θ(n log log n).
5. **Cota superior:** el término acotado en el límite superior por el número de términos.

Las tres últimas sólo dan cotas superiores, salvo la reflexión cuando la suma reflejada es ajustada.

Estas formas sólo dan cotas superiores:

- Un `log(n/t)` aislado no es Θ(log n + log t). La reducción lineal exige justificar el dominio de toda la suma y no se aplica a medidas independientes.
- Una suma con un término que resta algo que crece (`n - i²`, también dentro de un cociente) es sólo una cota superior.
- `n/i - i` cambia de signo según la relación entre `n` e `i`, así que su signo eventual queda indeterminado.

En el cálculo de vueltas, además:

- Una variable asignada justo antes de un ciclo interno (`k = n`, `j = 1`) toma ese valor de entrada aunque el ciclo la modifique.
- El índice de un `para` con inicio constante conoce su cota (`i ≥ 2`). Un ciclo con un paso igual a ese índice (`j = j + i`) hace exactamente `⌈M₀/i⌉` vueltas.

El mejor caso nunca se informa por encima del peor: si su cota superior es más holgada, se usa la del peor caso.

### Costos y valores por sitio de llamada

El [contrato interprocedimental](precision-contract.md#análisis-interprocedimental-avanzado--bloque-18) distingue el resumen de una función de cada invocación. Por ejemplo, si `TRABAJO(n, k)` sólo recorre los n elementos cuando `k > 0`, las llamadas con 0 y 1 cuestan respectivamente Θ(1) y Θ(n). [`CallProfile`](../../src/complex/asymptotic/CallProfile.js) conserva el camino demostrado en la proveniencia con el método `guarded-call-path`. La especialización no sustituye el análisis general ni expande recurrencias.

[`CallBindings`](../../src/complex/function-semantics/CallBindings.js) instancia condiciones y retornos afines en el ámbito correcto. El resultado puede simplificarse si todos los caminos compatibles devuelven el mismo valor **bajo sus propias restricciones**. Si una auxiliar devuelve una copia de un arreglo estable, la longitud se conserva sin equiparar las referencias. Las auxiliares de una sola expresión también pueden participar en la suma de anchos de una matriz irregular. Perder el ancho de una fila usada por el costo no autoriza a inventar otra variable de tamaño.

### Casos extremos a través de una llamada

El mejor y el peor caso de `BUSCAR(A, x)` existen para algún `A` y algún `x`. Quien la llama sólo los hereda si puede provocarlos ([`WitnessTransfer.js`](../../src/complex/scenario/WitnessTransfer.js)):

- **Datos intactos.** Si le pasa sus propios parámetros sin haberlos cambiado, toda entrada de la función llamada es también una suya.
- **Arreglo constante.** Si el testigo es un arreglo constante y quien llama sólo mueve elementos, sigue siéndolo. Por eso el mejor caso del ordenamiento por montículos es Θ(n).
- **En otro caso, sólo queda el techo.** `A[0] = x` seguido de `BUSCAR(A, x)` no puede recorrer todo el arreglo, y `G(A) + H(A)` no abarata las dos llamadas si piden datos contrarios. El mejor caso usa entonces el costo del peor caso de la función llamada. Lo mismo ocurre si los datos deciden también el costo propio de quien llama.

Si con esos argumentos la función cuesta lo mismo para cualquier entrada, no hay nada que heredar y el orden sigue siendo Θ.

**Argumentos fuera del dominio** ([`ArgumentDomain.js`](../../src/complex/asymptotic/ArgumentDomain.js)). El orden de una función describe parámetros que crecen. Se clasifica de nuevo su costo, con los argumentos sustituidos, en estos casos:

- un argumento puede ser negativo (`G(5 - n)`), es constante (`G(3, n)`) o no crece (`G(Minimo(n, 4), m)`);
- un segmento puede quedar vacío: con `G(n, n)`, un ciclo de `a` a `b - 1` no da vueltas. Donde ese segmento multiplica, el orden absorbió sumandos que sin él vuelven a contar.

Los casos extremos sólo se conservan si ninguna condición supuso que ese parámetro era grande. Si no, el peor caso queda como techo de los dos. De un argumento cuyo valor no se conoce (`A[0]`) no se supone nada.

**Arreglos que ya cambiaron.** Un arreglo que creció antes de la llamada no se pasa con su longitud de entrada. Si no se conoce la nueva, el costo queda sin determinar. La longitud de un arreglo que la función crea o recibe de otra tampoco es una medida de la entrada.

### Rangos de retorno y efectos de tamaño entre funciones

Una función opaca (con ciclos o escrituras) puede tener un **rango de retorno** ([`ReturnRange.js`](../../src/complex/function-semantics/ReturnRange.js)). Se toman los hechos de cada `retornar`, con los invariantes de ciclo, y se comparan con cada parámetro escalar que la función no reasigna, desplazado en -1, 0 o 1. Un invariante nuevo de Houdini lo hace posible: la diferencia entre dos variables monótonas no pasa de su valor inicial. En PARTICION, `i` sólo avanza cuando `j` avanza, así que `i ≤ j - 1`.

Algunas cotas sólo valen con una **precondición** entre dos parámetros. Si `p > r`, PARTICION no recorre nada y devuelve `p`. Con `p ≤ r` devuelve un valor en `[p, r]`.

En cada llamada, el resumen semántico instancia las cotas con los argumentos y usa una variante sólo si las restricciones del camino demuestran su precondición (quicksort llama dentro de `si p < r`). El valor devuelto queda como `salida(id, desde, hasta)`.

La medida de una recursión acepta argumentos con valores acotados si en cada esquina baja al menos 1 o queda en una constante de caso base. Así se demuestra la **terminación de quicksort**: `QUICKSORT(A, p, q - 1)` y `QUICKSORT(A, q + 1, r)` tienen medida entre 0 y `r - p`. La relación resultante («bounded») no es un decremento exacto: tratarla como `T(n - 1)` daría una cota exponencial inútil. `T(n) = T(k) + T(n - 1 - k) + Θ(n)` sobre todas las particiones se acota con el pivote libre (ver «Recursiones»).

**Efectos de tamaño** ([`SizeEffects.js`](../../src/complex/function-semantics/SizeEffects.js)): una función conserva las longitudes de sus arreglos si no los reasigna como un todo ni los lee con `leer`, y si sólo los pasa a funciones que también las conservan (mayor punto fijo). Una llamada a ella ya no invalida hechos como `n = Longitud(A)`, aunque sí las regiones de orígenes de los arreglos cuyos elementos puede escribir. Las escrituras de elementos, que pueden alargar un arreglo, se tratan aparte (ver «Escrituras que alargan un arreglo»).

Una lectura (`leer x`) invalida los hechos sobre `x` en el contexto de hechos, los testigos y las funciones de rango.

### Recursiones: mejor caso, salidas tempranas, pivotes y Euclides

- **Retornos exclusivos.** En una recursión, directa o entre varias funciones, lo que sigue a un `si` cuyas ramas retornan se trata como la rama `sino`. Así, `si A[q] < x: retornar F(der)` seguido de `retornar F(izq)` es el máximo de las dos llamadas, no su suma: la búsqueda binaria recursiva es O(log n) y no O(n).
- **Mejor caso con un testigo** ([`RecursionWitnesses.js`](../../src/complex/asymptotic/RecursionWitnesses.js)). Con cada entrada testigo se resuelve la recurrencia de su costo máximo. La más barata acota el mejor caso por arriba, y la recurrencia de lo que cuesta al menos toda ejecución, por abajo. Si coinciden es Θ: la inserción recursiva cuesta Θ(n) con todos los elementos iguales. Un testigo que sale sin volver a llamarse (`A[q] == x`) es uno más.
- **El testigo debe llegar a todos los niveles** (`keptByLevels`). `T(n) = T(n - 1) + n` describe a `R(x, n)` cuando `x` manda trabajar en todos los niveles; `R(0, n - 1)` sólo trabaja en el primero. Un arreglo constante lo sigue siendo si la función sólo mueve sus elementos. Un escalar mayor que todo lo demás sigue siéndolo aunque cada nivel le sume o le reste algo. En una recursión sobre un intervalo `[p, r]` se supone, a escala, que el intervalo no es vacío (`r - p ≥ 1`), igual que `n > 0` para una medida simple.
- **Peor caso con un testigo.** El costo mínimo del cuerpo con un testigo constante (`x` mayor que todo) define una recurrencia (`T(n) = T(n/2) + c`); si su orden ajustado coincide con el del peor caso, éste es Θ. Los testigos ordenados no se usan aquí: la llamada recursiva podría recibir un arreglo ya reordenado.
- **Trabajo de todos los niveles** ([`LevelToll.js`](../../src/complex/recurrence/LevelToll.js)). El trabajo de un nivel puede depender de otros parámetros. Si llegan iguales, la recurrencia es lineal en ellos: `T(n, m) = T(n/2, m) + m` es Θ(m log n). Si cambian, se averigua entre qué valores se mueven y se toma el extremo que más cuesta, siempre que el costo cambie en un solo sentido ([`CostMonotonicity.js`](../../src/complex/algebra/CostMonotonicity.js)). Con `F(n - 1, m - 1)`, un ciclo de `m` a 10 da cada vez más vueltas y no hay cota.
- **Últimos niveles** ([`FinalLevels.js`](../../src/complex/recurrence/FinalLevels.js)). Una recurrencia se resuelve con el trabajo de un nivel grande. El caso base y los niveles en que la medida ya es pequeña se suman aparte: con una llamada por nivel son un número fijo; con varias, tantos como hojas tiene el árbol. Si el caso base recorre `m`, `T(n) = T(n/2) + 1` cuesta Θ(log n + m) y `T(n) = 2T(n/2) + 1`, Θ(n·m). Ahí también pueden tomarse otras ramas (`si k == 1`): su costo se añade como techo. Si hay casos base de distinto costo, a cuál se llega puede depender de la paridad, y tampoco se afirma Θ.
- **Bases separadas.** Se comprueba si las guardas impiden todas las llamadas en una franja de enteros tan ancha como el salto máximo. Las bases `n == 0` y `n == 1` cubren las dos llamadas de Fibonacci; 0 y 2 dejan un hueco. El resultado es Θ(φⁿ), con φ ≈ 1,618034.
- **Varias medidas.** Si se consumen dos contadores a pasos positivos constantes hasta agotar el primero, el costo es Θ(min(n, m)). Si deben agotarse ambos y en cada paso disminuye al menos uno activo sin aumentar los demás, es Θ(n + m).
- **Ramas no uniformes.** Una sola llamada por nivel puede disminuir en 1 o 2 según los datos y seguir siendo Θ(n). Si alterna resta y división, se buscan testigos estables o una división forzada por paridad. Sin demostrarlos, la mezcla de resta constante y división entera por un factor fijo sólo garantiza Ω(log n) y O(n).
- **Pivote libre.** Se verifica que las dos medidas sumen el tamaño original menos una constante para cualquier valor admisible del mismo pivote. Con trabajo constante por nodo y sin salidas tempranas, toda partición cuesta Θ(n). Con trabajo logarítmico por nodo se obtienen Ω(n) y O(n log n); con trabajo lineal, como en Quicksort, Ω(n log n) y O(n²). No se asume que haya entradas para cada reparto extremo. Véase el [contrato de demostración del bloque 19](precision-contract.md#recurrencias-avanzadas-y-particiones-variables--bloque-19).
- **Reducción euclidiana.** El paso `(a, b) → (b, a % b)` da un techo logarítmico. Si se repite hasta anular el divisor y los dos argumentos son libres, las familias de entradas demuestran Θ(1) en el mejor caso y Θ(log b) en el peor. Una llamada con argumentos ligados se comprueba por separado.
- **Enumeración completa.** Con `d = n - k` posiciones disponibles hay `d!` hojas al elegir una posición en cada nivel, o `q^d` cuando siempre se ofrecen `q ≥ 2` opciones. Imprimir los `n` elementos de cada permutación cuesta Θ(n · (n - k)!), no sólo Θ((n - k)!). Véase el [contrato del bloque 22](precision-contract.md#teoría-de-números-combinatoria-y-backtracking--bloque-22).

Quedan fuera:

- los árboles con poda o con un número de alternativas que depende de datos no acotados por esta regla;
- el mejor y el peor caso de una recursión que cambia sus datos de un nivel a otro (`R(no todo, n - 1)`): sólo quedan cotas;
- la Ω del peor caso de una recursión que reordena el arreglo, como la inserción recursiva: haría falta seguir qué hace la llamada con sus elementos.

### Recursión por índice y argumento de conteo

Son formas frecuentes en el código de los cursos que antes quedaban sin determinar.

**Lo que falta de un arreglo** ([`RecurrenceMeasures.js`](../../src/complex/recurrence/RecurrenceMeasures.js)). `F(A, i + 1)` hasta `i >= Longitud(A)` tiene medida `Longitud(A) - i`. En las formas afines de la recursión, `Longitud(A)` es un símbolo más, y una llamada lo traslada si pasa un arreglo con nombre en la misma posición. Sólo vale si A conserva su longitud durante la función: no se reasigna, sólo pasa a funciones que conservan longitudes, y toda escritura de sus elementos queda dentro del arreglo sin obligaciones para quien llama (`arrayEffects`). Si no (`A[Longitud(A)] = 0` antes de llamarse), la recursión puede no terminar y no hay medida. A escala se supone `i < Longitud(A)`, como `r - p ≥ 1` en un intervalo.

**Intervalos en los dos sentidos.** `F(A, n, i)` con `i + 1` usa la medida `n - i + 1` aunque `n` vaya antes que `i`. Un arreglo nunca es extremo de un intervalo. Las medidas nuevas (intervalo invertido, longitud, crecimiento) sólo se adoptan si con ellas se demuestra la terminación; si ninguna lo logra, se conserva la elección y el diagnóstico de antes. Además, una comparación de datos (`A[i] != A[j]`) ya no se toma como una condición sobre la medida aunque sus índices sean símbolos de la medida. Así se resuelve el palíndromo recursivo `F(A, i + 1, j - 1)`.

**Índice que crece hasta una cota** ([`IndexGrowthMeasure.js`](../../src/complex/recurrence/IndexGrowthMeasure.js)). En el hundimiento recursivo la llamada es `F(A, m, n)` con `m ∈ {2i + 1, 2i + 2}` y `m < n`, pero las alternativas de `m` pierden qué guarda acompaña a cada valor. Por eso cada camino hasta la llamada se vuelve a recorrer con sus decisiones; un camino cuyas guardas se contradicen (`m != i` con `m = i`) no llega. En cada camino que llega:

- la cota (un parámetro, o `Longitud(A)` de un arreglo de longitud estable) pasa sin cambios;
- el índice pasa como `αi + β`, con `c = min(α, β + 1) > 1`;
- las restricciones del camino implican que el nuevo índice queda por debajo de la cota.

Con la medida `(n + 1)/(i + 1)`, cada llamada la divide al menos por `c` y la guarda la mantiene por encima de 1: hay a lo sumo `log_c` de la medida llamadas anidadas. Como en las demás medidas, el análisis describe la recursión cuando la medida crece (con `i ≥ 0`). A escala, la guarda vale en la primera llamada. Quien llama instancia la medida con sus argumentos: `HUNDIR(A, 0, k)` cuesta O(log k) y hereda que es una cota superior. Con un índice variable (`para i … HUNDIR(A, i, n)`, la construcción del montículo), el cociente todavía no se clasifica y el orden queda desconocido.

**Argumento de conteo** ([`CountingArgument.js`](../../src/complex/iteration/CountingArgument.js)). En una búsqueda en anchura, `mientras cabeza < final` avanza `cabeza` en cada vuelta y `final` crece al encolar. Cada incremento de `final` ocurre en una rama que exige `no visitado[v]` (o `visitado[v] == FALSO`) y marca `visitado[v]` en la misma rama. `v` es la variable de un `para` con extremos que el ciclo no cambia, y nada desmarca. Así, cada incremento consume una casilla distinta: `final` nunca supera su valor inicial más el tamaño del rango. Las vueltas quedan acotadas por ese máximo menos el inicio de `cabeza` (una cota superior). El arreglo de marcas debe ser local, creado con un literal y nombrado sólo con índice (o en `retornar`): así no hay alias que lo desmarquen. Si un testigo no entra en ninguna rama que incrementa el límite, éste queda fijo y el conteo sin incrementos es exacto. La cota inferior del peor caso requiere además demostrar que existe una entrada que la alcanza.

**Hechos propios de cada testigo** ([`ConditionalCost.js`](../../src/complex/cost-tree/ConditionalCost.js)). Después de un `si`, los hechos compartidos son la unión de las ramas. Un testigo que decide la condición sólo recorre una rama, así que conserva los hechos del final de esa rama y decide con ellos las condiciones siguientes. En el hundimiento, con un arreglo constante ningún hijo es mayor: `m` sigue siendo `i`, `m != i` es falso y el mejor caso es Θ(1). Dentro de un ciclo los testigos vuelven a los hechos compartidos.

### Análisis amortizado: costo de una secuencia

Un ciclo anidado no siempre repite un recorrido completo. Por ejemplo:

```clrs
F(n)
    j = 0
    para i = 1 hasta n
        mientras j < i
            j = j + 1
```

En toda la función, `j` avanza n veces. También hay n pruebas finales
fallidas: el costo es Θ(n). Si se mueve `j = 0` al principio del cuerpo
del `para`, el costo es Θ(n²). El [análisis de la secuencia](../../src/complex/summation/AmortizedLoopWork.js)
revisa las escrituras antes y después del ciclo interior. Puede cargar
el trabajo a la distancia recorrida, a créditos que se consumen o a una
suma de capacidades. No supone entradas aleatorias: una operación puede
ser cara aunque el total de n operaciones sea lineal.

En una pila, retirar la cola consume un elemento sin desplazar el resto;
vaciarla por la cabeza sí cuesta Θ(n²). Duplicar capacidad al agotarla
da una suma geométrica, pero copiar todo el arreglo en cada vuelta
sigue siendo cuadrático si se agrega un elemento por vuelta desde vacío.
El informe explica qué recurso justifica el orden. Se conserva la fórmula
local por instrucción, incluso si no tiene forma cerrada. El
[contrato de precisión](precision-contract.md#análisis-amortizado-y-argumentos-de-conteo--bloque-20)
detalla cuándo se puede afirmar Θ y cuándo sólo hay una cota superior.

### Grafos, tablas dinámicas y arreglos multidimensionales

[Los testigos de estados](../../src/complex/iteration/StateSpaceAnalysis.js)
se construyen a partir de las escrituras, los índices y las guardas de la
función. Cada uno describe una misma entrada durante toda la ejecución.

- **Matriz de adyacencia.** Si la cola comienza con el origen marcado y
  cada descubrimiento encola y marca el mismo vértice, la matriz vacía
  obliga a examinar sólo una fila y la llena alcanza todas. Con n
  vértices, el mejor caso es Θ(n) y el peor, Θ(n²).
- **Listas de adyacencia.** V es la cantidad de filas y E la suma de sus
  longitudes, no el número de vecinos distintos. La inicialización cuesta
  Θ(V). Si se comprueba el rango de los vecinos o se exige una marca
  inicializada en `FALSO`, cada fila se examina como máximo una vez. Con
  listas que admiten repeticiones se alcanzan Θ(V) y Θ(V + E).
- **Programación dinámica.** Para una tabla inicializada de 0 a W con
  n filas de trabajo, el intervalo de `W` a `P[i]` puede estar vacío.
  La familia `P[i] = W + 1` demuestra el mejor caso Θ(n + W). Una guarda
  `P[i] >= 0` o el recorte `Maximo(0, P[i])` demuestra el techo de W + 1
  estados por fila y con pesos unitarios se alcanza Θ(n·W).
- **Estructuras irregulares.** En un recorrido completo de tres niveles se
  suman `Longitud(M)`, `celdas(M)` y `celdas(M, 3)`. Son medidas internas del
  informe. El trabajo de visitar filas vacías no desaparece. Se conserva
  esta información al escribir en una tabla local independiente, no cuando
  una fila compartida puede crecer.

### Álgebra asintótica: condiciones a escala, logaritmos iterados, redondeos y forma en línea

**Condiciones de dominio a escala** ([`ConditionAnalysis.js`](../../src/complex/asymptotic/ConditionAnalysis.js)). Transformar `log x` u otras formas exige que `x > 1`, `x ≥ 0` o `x ≠ 0` a partir de algún tamaño. Si `x` sólo mide entradas y crece sin cota cuando las medidas crecen a la vez, la condición vale a escala. Es la misma semántica con la que se afirma el orden: Θ(log n) habla de `n` grande. Así, `n > 1`, `Longitud(A) + 1 > 1` o `0.5n + 1 > 1` ya no condicionan el resultado.

La regla es estrecha:

- Sólo cuentan como medidas los parámetros de la función (`scaleFunctionSymbols`) y los tamaños de sus arreglos (`Longitud(A)`). Un costo que depende de una variable local sin valor conocido (un valor leído con `leer k`) no tiene orden (ver «Variables locales sin valor conocido»).
- El orden de `x` debe ser ajustado (o una cota inferior), con signo no negativo, y tener un término que crezca: todos los exponentes ≥ 0 y alguno positivo.
- No se descargan segmentos (`n - m`), cocientes entre medidas (`n/m`) ni nada que tenga exponentes negativos: con medidas que crecen a la vez, pueden quedar acotados.
- Tampoco se descarga una condición sobre un índice de sumatoria (`log i > 1` dentro de Σ_i), aunque el índice tenga el nombre de un parámetro.

**Logaritmos iterados** ([`GrowthTerm.js`](../../src/complex/asymptotic/GrowthTerm.js)). `log log n`, `log log log n`, … se construyen con `iteratedLogarithmFactor`, una clave canónica por profundidad y variable. Siguen siendo factores especiales, para que los solucionadores de recurrencias que sólo entienden `n^a log^b n` los rechacen. Sin embargo, se comparan como un exponente más: el perfil de cada variable es `(n, log n, log log n, …)` y se ordena lexicográficamente. Esto tiene varias consecuencias:

- `n log n + n log log n` se reduce a `n log n`.
- `n / log log n` es un orden válido.
- El logaritmo de un término sube un nivel desde el primer exponente no nulo: `log(n / log n) = Θ(log n)` y `log(log n · log m) = Θ(log log n + log log m)`. Si ese exponente es negativo, sólo queda una cota superior.
- Σ i^a log^b i (log log i)^c = Θ(n^{a+1} log^b n (log log n)^c) con `a > -1` y `c ≥ 0`, siempre que el límite inferior deje definido el logaritmo iterado.

**Redondeos** ([`ExitValueElimination.js`](../../src/complex/asymptotic/ExitValueElimination.js)). `Piso(x)` está en `[x - 1, x]`, `Techo(x)` en `[x, x + 1]`, `Redondear(x)` en `[x - 1/2, x + 1/2]` y `Truncar(x)` en `[x - 1, x + 1]`. Esas cajas, y cómo redondea cada función, están en un solo sitio, [`Rounding.js`](../../src/standard-library/Rounding.js). Las cancelaciones entre un valor y su redondeo se deciden en las esquinas de esa caja, como los valores de salida de los ciclos. Por ejemplo, `n - Piso(n/2)` es Θ(n), mientras que `n - 2·Piso(n/2)` (que vale 0 para `n` par) es sólo O(1). Redondear un argumento que no crece (`Piso(1/n)`) puede dar 0, así que deja una cota superior.

La comprobación de esquinas, también para los valores de salida, no se conforma con que todas tengan el mismo orden: cada una debe ser ajustada y no negativa. Si el orden es constante, cada esquina debe ser además una constante positiva, porque el clasificador también llama Θ(1) al 0.

**Medidas independientes.** No se supone `n = m`. Por ejemplo, `2^n + m` conserva las dos contribuciones y `n² + nm + m²` se reduce a Θ(n² + m²). El mínimo de monomios positivos incomparables se representa como tal: `Minimo(n, m)` da Θ(min(n,m)) sin condiciones, y `Maximo(n, m)` da Θ(n + m). Un contador ascendente con `i < n y i < m` usa el mínimo cuando ambos límites son estables. Para una alternativa compuesta no representable, como `Minimo(n, m + k)`, puede conservarse una región explícita: Θ(n) si `k + m - n >= 0`.

**Forma en línea** ([`CostExpressionDisplay.js`](../../src/complex/algebra/CostExpressionDisplay.js)). `formatInlineCost` escribe un costo con la misma estructura que el código, pero:

- sin grupos redundantes: `(c)` pasa a ser `c` y `c + (c + c)` pasa a ser `3c`;
- con los términos semejantes agrupados: `max(0, j)(c + (c + c))` pasa a ser `3c max(0, j)`;
- con el coeficiente al frente de cada producto: `c(max(0, n) + 1)`;
- con las alternativas iguales de `max` y `min` colapsadas: `max(2c, 2c)` pasa a ser `2c`.

La forma no distribuye ni expande, es idempotente y el decorador del editor la muestra. Dos valores acotados distintos no se juntan aunque sean de la misma variable: `displayKey` los reconoce por su identificador. `expression` conserva la estructura completa.

Las pruebas de [`asymptotic.algebra.test.js`](../../test/asymptotic.algebra.test.js) incluyen pruebas metamórficas: renombrar las medidas, invertir el orden de sumas y productos o multiplicar por una constante no cambia el orden ni su tipo de cota.

### Escrituras que alargan un arreglo, variables locales y parámetros de valor

**Escrituras que alargan un arreglo.** El runtime agranda un arreglo al escribir en `A[Longitud(A)]` o más allá. `mientras i < Longitud(A)` y `para i = 0 hasta Longitud(A) - 1` vuelven a evaluar `Longitud(A)` en cada vuelta, así que un cuerpo que alarga `A` puede no terminar.

- **Hechos** ([`FactContext.js`](../../src/complex/scenario/FactContext.js), `mayGrowArray`): una escritura `A[e] = v` conserva lo que se sabe de `Longitud(A)` sólo si los hechos demuestran `e < Longitud(A)`. Para eso se suman hasta dos hechos, por ejemplo `i ≤ j - 1` y `j ≤ Longitud(A) - 1`. En un ciclo, Houdini sólo conserva un hecho sobre `Longitud(A)` si todas las escrituras de la vuelta quedan dentro; por inducción, la longitud no cambia.
- **Conteo** (`CostAnalysisVisitor.withoutGrowingBound`): un ciclo cuya guarda menciona `Longitud(A)` y cuyo cuerpo puede alargar `A` (directamente, con `leer A[i]` o con una llamada) no tiene conteo (`CLRS_ITERATION_BOUND_MUTATED`).
- **Entre funciones** (`arrayEffects` en `SizeEffects.js`): para cada arreglo parámetro, cada función registra una de dos cosas.
  - Puede alargarlo con cualquier argumento.
  - Sus escrituras quedan acotadas por parámetros que no cambia. `PON(A, k)` escribe `A[k]` y exige `k < Longitud(A)`.

  Quien llama debe demostrar esas obligaciones con sus propios hechos: `PON(A, i)` con `i < Longitud(A)` es segura y `PON(A, i + 1)` no. Si una función sólo queda dentro con una precondición entre dos parámetros, el efecto tiene una versión con ella. PARTICION con `p ≤ r` exige `r < Longitud(A)`; con `p > r` escribe en `A[p]`. Cada función supone sus propias obligaciones al entrar y las conserva, así que el punto fijo sólo crece y converge: QUICKSORT exige `r < Longitud(A)`. Los rangos de retorno (`q = PARTICION(…)` está en `[p, r]`) entran como hechos en este cálculo.

**Variables locales sin valor conocido** (`unresolvedLocalSymbols`, en [`NodeAnalysis.js`](../../src/complex/asymptotic/NodeAnalysis.js)). Un costo que depende de una variable local cuyo valor no se conoce no se expresa con las entradas, aunque la variable se llame como una medida. Es el caso de un valor leído (`leer k`) o de un elemento de un arreglo. Su orden es desconocido (`CLRS_ASYMPTOTIC_INTERNAL_SYMBOL_UNRESOLVED`), incluso si la variable queda dominada: `n + log k` no es O(n) si `k` puede ser cualquier valor, aunque `k` sea uno de los nombres genéricos de medida.

- Los argumentos de llamadas a funciones del usuario los resuelve la resolución de llamadas, con las alternativas de cada camino. Por eso cuentan sólo si el orden nombra la variable.
- La `n` de un orden puede ser el alias de `Longitud(A)`: sólo cuenta si la expresión usa la variable local.

**Parámetros de valor** ([`FunctionInputs.js`](../../src/complex/scenario/FunctionInputs.js)). Sólo son medidas (`sizeParameters`) los parámetros que actúan como tamaño. Los demás (`valueParameters`) reciben valores de los testigos a ambos lados de sus comparaciones. En `G(n, m, x)`, si `x > 0` selecciona un recorrido de n elementos y la otra rama recorre m, el mejor caso es Θ(min(n,m)). El peor es Θ(n + m) porque las dos alternativas son realizables para los mismos tamaños. Si la decisión la imponen los tamaños, la mera existencia de ambas ramas no demuestra el peor caso.

Un literal de arreglo pertenece a la expresión que lo contiene y no crea por sí mismo una dimensión asintótica variable: su cantidad de elementos está escrita en la fuente. `CostAnalysisVisitor` conserva el costo local de la instrucción y recorre el literal completo para incorporar llamadas anidadas, incluidas las ubicadas dentro de matrices. Cuando el dominio no puede demostrar la relación entre una colección y una medida de entrada, mantiene el valor simbólico desconocido en lugar de inferir una complejidad a partir de su forma visual.

En un recorrido completo de una matriz, la complejidad distingue el número de filas del total de celdas. Por ejemplo, si se recorre cada fila hasta `Longitud(M[i]) - 1` y se hace trabajo constante por celda, el orden es Θ(n + m), donde n cuenta filas y m suma sus longitudes. La forma cuadrada no se deduce de `M[][]`. La medida interna `celdas` se explica en el informe; no es una función de la biblioteca. El ancho de una fila se escribe `Longitud(M[i])`.

### Funciones que reciben otras

El motor sabe lo que cuesta llamar a una función por su nombre. Si alguna se pasa a otra, [`ReceivedFunctions.js`](../../src/complex/received/ReceivedFunctions.js) escribe antes el programa sin ellas, y el motor lo analiza como cualquier otro. Cada función que se añade tiene sus propios nodos; el árbol del documento no cambia.

| En el programa | Para el motor |
|---|---|
| `Mapear(A, Doble)` | Una función con su ciclo, que llama a `Doble` con cada elemento ([`ArrayWalks.js`](../../src/complex/received/ArrayWalks.js)). Lo mismo `Filtrar`, `Reducir`, `Alguno`, `Todos` e `IndiceSi`; las tres últimas pueden terminar antes. |
| `Aplicar(Doble, n)`, con `Aplicar(f, x)` | Una versión de `Aplicar` en la que `f(x)` es `Doble(x)`. Hay una por cada función que recibe, también si la pasa a otra o se llama a sí misma. |
| Una función declarada dentro de otra | Una más, que recibe también las variables de la otra que usa: `Mayores(x)` pasa a ser `Mayores(x, k)`, y así se ve en el informe. |
| `g = Doble`, si es lo único que se asigna a `g` | `g` es `Doble`. |

- **Ante la duda no se afirma nada.** Un parámetro que cambia, una variable que puede tener una función u otra, o una función de dentro que cambia con `leer` una variable de fuera se quedan como están: su costo es desconocido, y también lo que puedan cambiar.
- **Lo que mide el resultado.** El de `Mapear` mide lo mismo que el arreglo que recibe, y el de `Filtrar`, como mucho eso. Lo segundo sólo da cotas superiores: `Longitud(B) < Longitud(A)` no se decide.
- **Un límite.** Una recursión puede envolver en cada llamada la función que recibe, y habría infinitas versiones: a partir de ocho niveles no se siguen más.
- **En el informe** las que se añaden no se listan. Quien las llama las nombra, `Mapear con Doble`, y el grafo de llamadas va directamente a `Doble`.

Está probado en [`complexity.received.test.js`](../../test/complexity.received.test.js).

### Errores

El motor sabe lo que es salir de una función con `retornar`. Si en un programa algo puede fallar, [`ErrorFlow.js`](../../src/complex/errors/ErrorFlow.js) escribe antes cada error así, sin que cueste nada más ni se vea en el informe.

| En el programa | Para el motor |
|---|---|
| `LanzarError("…")` y `TerminarPrograma(1)` | Después se sale de la función. Lo que sale no es un valor: nadie lo recibe. |
| `Asegurar(n > 0, "…")` | Después se sale, si `n <= 0`. |
| `Validar(k)`, si `Validar(n)` falla al empezar con `n < 0` | Antes se sale, si `k < 0`. |
| `Revisar(A)`, si puede fallar a mitad | Después se sale, con una condición que no se conoce: sólo se afirma lo que vale en los dos casos. |
| `Intentar(Retirar, [a, b])` | Una función que llama a `Retirar(a, b)`. El error no sale de ella: da `NULO`. El de `TerminarPrograma`, sí. |

- **Una llamada que no puede fallar no cambia nada.** Con `Asegurar(n >= 0, "…")`, la llamada `F(n - 1)` que va después de `si n == 0`, `retornar` no falla nunca, y la recursión cuesta lo mismo que sin comprobar nada. Se supone que todas las funciones sólo fallan al empezar y se busca una llamada en la que no se pueda demostrar; las que la tienen se quitan, hasta que no cambia ninguna.
- **La clase de los datos se da por hecha.** `EsEntero(n)` y las demás comprobaciones sobre lo que recibe una función se dan por cumplidas, como que un tamaño es un entero. De `Asegurar(EsEntero(n) y n >= 0, "…")` queda `n >= 0`.
- **Sólo cuentan los errores que lanza el programa.** Con un índice que no es válido, o con un archivo que no existe, también se sale antes, y el informe no lo tiene en cuenta. Lo que da `Intentar` con una función de la biblioteca sí puede ser `NULO`.
- **La memoria.** Al fallar se libera lo que tenían las funciones a medias. No es más de lo que costó reservarlo, salvo que lo hubieran sacado de fuera: entonces no se sabe cuánto es, y el costo de `Intentar` queda desconocido.
- **Cuándo no se sigue `Intentar`.** Si la función la tiene un parámetro o una variable que cambia, o si sus argumentos no están escritos ahí, en un arreglo.

Está probado en [`complexity.errors.test.js`](../../test/complexity.errors.test.js).

### Programas con punteros

El motor razona con variables, arreglos y funciones. Si un programa incluye `clrs.lib.mem`, [`MemoryProgram.js`](../../src/complex/memory/MemoryProgram.js) lo escribe antes con ellos. No añade ningún costo, y las líneas y el árbol del documento son los mismos.

| En el programa | Para el motor |
|---|---|
| `este.cantidad`, mientras nadie más pueda cambiarlo | Una variable: es una medida, el límite de un ciclo o un arreglo. Si una función la necesita, la recibe aparte y se ve en su firma: `F(v, v.cantidad)`. |
| `personas[i].edad` | Una posición del arreglo de todas las edades, `personas[].edad`. Así representa el libro los objetos: con un arreglo por atributo. |
| `c.vector.cantidad`, si `vector` es una estructura que va dentro de la de `c` | Un campo más de `c`: está en su mismo bloque. |
| Cualquier otro `*p` o `x.campo` | Un dato que no se conoce, como `A[i]`. |
| Escribir con un puntero | Una llamada sin costo que puede cambiar lo que hay en cualquier bloque, pero nunca cuánto mide un arreglo ni cuánto vale un número. |
| `p.Metodo()` | Una función que recibe también `este`. Si puede llevar a varias, otra que elige una: cuesta entre lo que la más barata y lo que la más cara. |
| Lo que se libera | Nada, si lo reservó la misma llamada: ya se contó al reservarlo. Si viene de fuera y posee otros bloques, un costo desconocido. |

Cada fila supone algo que se comprueba, y ante la duda no se afirma nada:

- **Un campo es una variable** ([`FieldVariables.js`](../../src/complex/memory/FieldVariables.js)) si el puntero que lleva a él recibe un solo valor, nadie toma la dirección de ese campo ni copia estructuras enteras, ninguna función a la que se llama lo escribe, y la que lo hace aquí usa siempre el mismo puntero. Otro puntero puede llevar a la misma estructura. No cuenta rellenar un bloque que se acaba de reservar, como `m = Reservar(Matriz)` y `m.filas = n`: nada de lo que ya había lleva a él, así que una función que crea estructuras no cambia las de quien la llama. Sólo se siguen los campos de los que depende un costo.
- **Las posiciones de un bloque de punteros** pueden pasar a llevar a otra estructura: con `M[i] = w`, `RellenarMemoria` o `Insertar`, los campos de todas ellas dejan de conocerse. `x.campo` y `x[0].campo` son el mismo dato, así que nunca se usan como dos.
- **Los nombres de un mismo bloque** se siguen igual que los de un arreglo: `q = p + 1`, `Prestar(p)` o `Direccion(p[0])` llevan al mismo, y escribir con uno cambia lo que se lee con los demás. `Copiar` un arreglo de punteros copia los punteros, no los bloques.
- **Lo que se libera** ([`ReleaseFlow.js`](../../src/complex/memory/ReleaseFlow.js)) se sigue función a función: de dónde salió lo que tiene cada variable y qué campos ya no poseen nada. Sacar el primer nodo de una lista es un paso, porque se ve que ya no lleva a los demás.
- **A qué estructura lleva un puntero** ([`PointedStructures.js`](../../src/semantic/PointedStructures.js)) se deduce de todo lo que se le asigna en el programa. Si algo no se sabe, se cuentan todos los métodos con ese nombre.

Basta con incluir la biblioteca, aunque no se use nada de ella: lo que recibe una función puede ser un puntero, y `p + 1`, otro al mismo bloque.

Cuando un costo depende de la memoria, la causa lo dice con las palabras del programa, y las que son su consecuencia no se muestran:

| Causa | Cuándo |
|---|---|
| `CLRS_ITERATION_LINKED_STRUCTURE`, `CLRS_RECURRENCE_LINKED_STRUCTURE` | Un ciclo o una recursión pasan de un nodo a otro con `x.siguiente`. |
| `CLRS_ITERATION_MEMORY_VALUE`, `CLRS_ASYMPTOTIC_MEMORY_VALUE` | Un ciclo, o la función a la que se llama, dependen de un dato que otro puntero u otra función pueden cambiar, también si pasa antes por una variable. |
| `CLRS_MEMORY_BLOCKS_UNRESOLVED` | Se libera o se copia un bloque que posee otros. |
| `CLRS_MEMORY_COUNT_UNRESOLVED` | No se conoce con cuántos elementos trabaja `RellenarMemoria` u otra función. |

Lo que sigue sin conocerse: cuántos nodos tiene una lista, y lo que vale un campo después de que otra función lo escriba, como `v.cantidad` tras `v = Crear(n)`.

[`memory.complexity`](../../test/memory.complexity.test.js) tiene un caso por cada regla: al quitar cualquiera, alguno falla. [`memory.extremes`](../../test/memory.extremes.test.js) contrasta programas al azar con su ejecución. [`memory.nested`](../../test/memory.nested.test.js) toma esos mismos programas, pone los campos de cada estructura en otra que va dentro y exige la misma conclusión.

### Semántica entera y no terminación

`Piso`, `Techo`, `Truncar` y `Redondear` producen enteros. La aproximación real de una actualización (`i · 0.5`) no distingue `Piso(i / 2)`, que alcanza 0, de `Techo(i / 2)`, que se detiene en el punto fijo 1. Por eso las actualizaciones redondeadas se deciden con aritmética entera exacta en [`IntegerProgression.js`](../../src/complex/iteration/IntegerProgression.js):

- `LoopControlUpdates` conserva la expresión que cada camino asigna a la variable de control. `createControlUpdateFunction` evalúa cada expresión distinta con la semántica del runtime y le calcula una envolvente afín: `g(v) = k · v + e(v)`, con `e` acotado, para expresiones monótonas formadas por sumas, productos y cocientes por constantes y redondeos. Esto incluye composiciones anidadas como `Piso(Piso(i / 2) / 2)`.
- Restar menos de una unidad puede no cambiar nada. Con coeficientes enteros el redondeo es exacto: `Piso(i - 0.5)` es `i - 1`, y `Techo(i - 0.5)`, `i`. `Truncar` sólo lo es si la constante es entera, porque por debajo de cero redondea hacia arriba.
- Con inicio y límite numéricos, el ciclo se recorre exactamente. Con un extremo simbólico, la envolvente da un umbral a partir del cual la actualización avanza al menos una unidad, y se recorren los enteros por debajo de él. Si todos salen de la guarda, el ciclo termina. Si todos quedan en un ciclo dentro de ella, no termina. En cualquier otro caso, el resultado queda condicionado.
- Si los caminos aplican actualizaciones redondeadas distintas, el ciclo termina sólo cuando ninguna elección de camino puede repetir un valor dentro de la guarda. El número de iteraciones se acota con el factor más lento.
- La no terminación sólo se afirma con un testigo, que la evidencia publica: un punto fijo o ciclo dentro de la guarda (`i >= 0` con `Piso`), un valor límite que cumple la guarda (`i > -1` con `i / 2`) o un inicio que no puede avanzar (`i = 0` con `i · 2`). Una división real que se acerca a 0 sin alcanzarlo produce `CLRS_ITERATION_LIMIT_UNREACHABLE`: en el programa sólo terminaría por el límite de precisión del punto flotante. Superar el límite de simulación no se presenta como no terminación.
- La suposición de positividad se omite cuando el extremo fijo es un número positivo y el simbólico crece con las entradas.

En recurrencias, una llamada `F(Piso(m / b))` con b > 1 lleva cualquier entero positivo a otro menor y no negativo. Por eso un caso base exacto `m == 0` es compatible con la medida, como ya lo era con `F(m - 1)`. Una guarda de residuo `m % c == d`, con 0 ≤ d < c, se cumple tanto como su negación para medidas arbitrariamente grandes y no acota la recursión. Esto resuelve, por ejemplo, la exponenciación rápida.

Con los demás redondeos, la medida puede volver a sí misma antes del caso base: `F(Techo(n / 2))` con base `n <= 0` no termina nunca, y `F(Piso(n / 2) + 1)` con base `n <= 1` se queda en 2. [`IntegerDescent.js`](../../src/complex/recurrence/IntegerDescent.js) lo comprueba con los valores enteros:

- Calcula cada llamada con sus redondeos, tal como está escrita. Con un intervalo, `m = Techo((a + b) / 2)`, prueba además orígenes por encima y por debajo de cero.
- Desde un umbral toda llamada resta al menos una unidad. Por debajo sólo quedan unos pocos valores, y se siguen todos hasta que una guarda los detiene. Si alguno vuelve a sí mismo o baja sin fin, no hay cota.
- En una recursión mutua recorre a la vez los valores de todas las funciones del componente.
- Una raíz se acerca a 1 sin bajar de ahí, así que su caso base tiene que incluir el 1; con `Techo`, también el 2.
- Una llamada que no se puede calcular o que da decimales no demuestra nada.

[`complexity.rounding`](../../test/complexity.rounding.test.js) contrasta cientos de ciclos y recursiones con su ejecución: lo que se afirma que termina tiene que terminar.

Dos expresiones idénticas sólo prueban igualdad si denotan un valor definido (`denotesDefiniteValue`). Dos lecturas desconocidas de un arreglo (`A[i] == A[j]`), dos llamadas a `Aleatorio` o dos resultados de funciones del usuario no se consideran iguales. Sin esta regla, un ciclo anidado con `si A[i] == A[j] retornar` se contaría como una sola iteración.

### Presentación: cotas por escenario, costo en línea e informe

[`ScenarioBounds.js`](../../src/complex/report/ScenarioBounds.js) es la única fuente de la conclusión de cada escenario: el informe (`ComplexityReportBuilder`) y la cabecera de la función en el editor la toman de `describeScenarioBounds`, así que nunca discrepan. Una prueba recorre el catálogo y lo comprueba. Por escenario conserva:

- **La afirmación**: Θ, O, Ω o no determinado, con sus condiciones. Es la misma regla de alcance de antes (`presentComplexityResult`).
- **La mejor cota verdadera disponible** cuando no hay Θ. El mejor caso nunca cuesta más que el peor, así que toma su O como techo. El peor nunca cuesta menos que el mejor, así que toma su Ω como piso, salvo que sea constante. Quicksort: el mejor caso queda entre Ω(n log n) y O(n²); el peor caso del montículo, entre Ω(n) y O(n log n).
- **La entrada testigo** que realiza el escenario (`witnesses` del análisis por escenario). La registra `WitnessConclusions` al demostrar la cota. Si toda ejecución tiene el mismo orden, el costo no depende de los valores y no se nombra ningún testigo.
- **La regla** que decidió la cota (`rules`). Un resultado sin determinar no tiene ninguna. Por ejemplo:
  - una entrada testigo;
  - la cota inferior de toda ejecución;
  - la recurrencia con un testigo;
  - el pivote libre;
  - el encierro por el mejor caso;
  - el método de una recurrencia (teorema maestro, raíz característica, Lamé…);
  - el conteo de iteraciones del código.

[`CostLinePresentation.js`](../../src/complex/report/CostLinePresentation.js) produce el texto y el hover de cada línea del editor; `DecoratorProvider` sólo los dibuja.

- **Declaración de una función:** muestra los órdenes de sus escenarios (`Θ(1) │ Θ(n)`), o uno solo si coinciden. El hover agrega la regla, el testigo y las funciones de costo completas. En una recursión, el `n` del orden es la medida de la recursión, no la longitud de un arreglo: el hover y el informe la nombran (`Longitud(A) - i`, `r - p + 1`, `(n + 1)/(i + 1)`, `b`) con `measureLabel` de `ScenarioBounds`, salvo que la medida ya se llame `n`.
- **Estructuras de control** (`si`, `sino si`, `sino`, `para`, `mientras`): muestran sólo los órdenes de su mejor y su peor ejecución, `Θ(1) │ Θ(j)` o uno solo si coinciden. El costo completo va al hover.
  - Los órdenes (`lineOrders`) los calcula `LineOrders` con las cotas de toda ejecución (`executionBounds.none`), en los símbolos de la propia línea; `Longitud(A)` se escribe con su alias.
  - Un extremo es Θ si su orden es ajustado y alguna entrada testigo lo alcanza (comparando órdenes, no expresiones). Si no, el mejor caso queda como Ω y el peor como O. Si el piso y el techo tienen el mismo orden ajustado, toda ejecución lo tiene.
  - Una estructura que contiene la llamada recursiva toma los órdenes de la función: cuando se ejecuta, cuesta lo que la recursión.
  - El alias de un tamaño crece con la entrada igual que su arreglo, así que `n > 1` no condiciona el orden de una línea, como tampoco el de la función. Una condición sobre un índice (`Θ(log i) [i > 1]`) se conserva.
  - En el código global también muestran su orden, y cuentan lo que hay dentro. No hay entradas testigo: sus extremos distintos quedan como Ω y O.
- **Ciclo con vueltas que dependen de los datos:** el hover lo escribe con `t_j`, donde `j` es la variable del `para` que lo contiene, por ejemplo `c + 3c·t_j` con `t_j` entre `0` y `max(0, j)`. Las vueltas por oráculo se guardan en `executionIterations`. La forma con `t_j` sólo se usa si, al sustituir las vueltas del mejor caso, reproduce exactamente su costo.
- **Invocación de funciones del usuario:** conserva su costo en línea (`c + TFIB(n - 1) + TFIB(n - 2)`), y el hover da los órdenes de cada función llamada.
- **Instrucciones simples:** conservan su costo operacional (`c`, `2c`).
- **Lo desconocido:** se muestra como `?` con un código breve (`? ITERATION_BOUND_MUTATED`). Las condiciones de un resultado condicionado se escriben entre corchetes: `Θ(log k) [k > 1]`.
- **Lo pendiente** ([`PendingReasons.js`](../../src/complex/report/PendingReasons.js)) es lo mismo en el hover y en el informe: los motivos del catálogo que hay en la función, cada uno en su línea, con las causas específicas antes que el costo desconocido genérico que propagan. Sólo se busca en los escenarios sin orden: si una línea tiene el suyo, no le falta nada, aunque dependa de una variable local.

Cada instrucción del código recibe una sola decoración. Al normalizar los retornos tempranos de una recursión, `si … retornar` seguido de más instrucciones pasa a ser un `si … sino`. Si el código no escribía ese `sino`, la rama sintética queda marcada como `implicit`: no tiene línea propia y abarca las instrucciones que siguen, que conservan sus ubicaciones (no toma la del `si`). Las copias de una instrucción en varias ramas comparten su ubicación: se combinan en `lineOrders` (mínimo de los pisos, máximo de los techos) y se decoran una vez.

#### Cómo se escribe un costo

El texto ([`CostExpressionFormatter.js`](../../src/complex/algebra/CostExpressionFormatter.js)) y la fórmula en LaTeX ([`CostExpressionLatexFormatter.js`](../../src/complex/report/CostExpressionLatexFormatter.js)) toman las mismas decisiones, reunidas en [`CostExpressionNotation.js`](../../src/complex/algebra/CostExpressionNotation.js) y [`ReadableNames.js`](../../src/complex/algebra/ReadableNames.js). Ninguna simplifica:

| Se escribe | Y no | Por qué |
|---|---|---|
| `n - 3i` | `n + -3i` | Un término negativo se resta. |
| `3c·tope`, `n^2·c` | `3ctope`, `n^2c` | Dos factores sólo se juntan si no se leen como otro nombre, otro número u otro exponente. |
| `⌊n / 2⌋`, `Longitud(M[i])` | `floor(n / 2)`, `anchoFila(M, i)` | Las operaciones del motor no son funciones del programa. `Piso(n / 2)` sí lo es, si la escribió el usuario. |
| `n^(1/3)`, `2.584963` | dieciséis decimales | Sólo son el error del cálculo. |
| `i'` | el índice interno | Numera las vueltas del ciclo de `i`, desde 0. |
| `⟨PARTICION⟩` | `salida(PARTICION()@16:13, p, r)` | Lo que devolvió esa llamada. |
| `⟨i⟩`, o `⟨i⟩_5` y `⟨i⟩_9` | `salida(i@5:5, 0, n)` | El valor de `i` al salir de un ciclo. Dos momentos llevan su línea. |

Quien muestra una fórmula con esos nombres los explica con `nameNotes`: los hovers y el primer paso del desarrollo dicen qué es cada `⟨…⟩` y entre qué valores está.

La fórmula de una conclusión y su curva salen de la estructura del orden ([`OrderExpression.js`](../../src/complex/asymptotic/OrderExpression.js)), nunca de su texto.

La presentación respeta el límite del informe: no simplifica ni sustituye con el álgebra del análisis. Compara costos con la forma en línea de [`CostExpressionDisplay.js`](../../src/complex/algebra/CostExpressionDisplay.js) (`displayKey`), que ya no depende del canonicalizador.

#### El informe

En el informe, cada escenario muestra además la mejor cota disponible, la entrada testigo, la regla y, en una recursión, qué es el `n` del orden (`bounds` en cada escenario serializado).

Desde la 2.2.0 cada escenario incluye también un resumen (`summary`) de lo que demuestra su cota y de lo que falta por demostrar:

- Un Θ significa que coinciden la cota inferior y la superior.
- Una O del mejor caso significa que falta descartar entradas asintóticamente más baratas.
- Una Ω del peor caso significa que falta un techo del mismo orden.
- El resumen sólo menciona una entrada testigo si hay una certificada.

Otros datos que se añadieron:

- Las medidas estructurales (`n = Longitud(A)`, la cantidad de filas o el total de celdas de una matriz) aparecen en el informe y en el hover. Se omiten cuando la recursión usa otra medida.
- Una cota tomada del otro escenario conserva las condiciones que hereda.
- Un motivo pendiente con ubicación ofrece un botón para ir a su línea.
- El método de una recurrencia se nombra con `ruleLabel`, igual que las reglas de las cotas.
- El webview reutiliza el HTML de una fórmula repetida sólo mientras dura la selección de una función. Para eso tiene un presupuesto acotado y no guarda nada de forma persistente. Una fórmula de más de 8192 caracteres se muestra como texto.

`npm run report:complexity-performance` mide el análisis y la construcción del informe sobre doce programas fijos. Comprueba que el JSON sea reproducible entre rondas y no usa los tiempos como criterio de aprobación. Véase el [contrato del bloque 24](precision-contract.md#explicabilidad-rendimiento-y-cierre-técnico--bloque-24).

El informe se construye en `ComplexityReportBuilder` y se presenta mediante `frontend/src/report/`. El constructor sólo lee el resultado: no recibe el AST, no ejecuta el programa y no vuelve a clasificar. Los metadatos de análisis siguen fuera del JSON histórico del costo. Incluye mejor/peor caso, LaTeX, grafo local, condiciones, cadena interprocedimental y una gráfica de crecimiento para cada escenario:

- **Gráfica** ([`OrderGrowth.js`](../../src/complex/report/OrderGrowth.js)). El informe lleva ya el valor del orden para cada tamaño, de 0 a 10. Con varias medidas crecen todas a la vez, así que `Θ(n m)` se dibuja como `n²`; una que sólo divide, como el paso de `Θ(n k^-1 + 1)`, se deja fija. El color va del verde al naranja de las gráficas del tema activo según el orden, y sin orden no hay curva.
- **Cadena de llamadas** (`traceFor`, en [`InterproceduralProvenanceModel.js`](../../src/complex/provenance/InterproceduralProvenanceModel.js)). Cada llamada aparece una vez, aunque el análisis la evalúe varias, y una función que ya se detalló no repite las suyas. Se detiene en 12 llamadas encadenadas o 60 pasos, los más cercanos primero, y dice en qué informe está el resto. Sin ese límite, treinta funciones en seis capas daban un informe de 48 MB.
- **Grafo.** Todas las relaciones directas de la función, con el número de llamadas de cada una.

Los controles y paneles siguen el editor de configuración de VS Code: comparten `frontend/src/controls.css` con el diagramador y ningún color es fijo, así que el informe se adapta al tema activo.

El botón **PDF** exporta el informe de la función elegida. El documento se genera en el Webview, a partir del mismo informe que está en pantalla, y no vuelve a analizar nada. Los textos de estados, cotas y evidencias están en `ReportLabels.js`, que comparten la vista y el PDF. Véase [Exportación del informe en PDF](../webviews/frontend.md#exportación-del-informe-en-pdf).

El informe se vuelve a hacer al cambiar el documento o un archivo que incluye, y el costo en línea, en todos los editores visibles, cuando se deja de escribir.

`ComplexityReportController` mantiene una única sesión por informe enlazado. Si el foco está en el propio Webview y ya no existe un editor de texto activo, ejecutar de nuevo `CLRS.showComplexityReport` revela y actualiza el panel existente en su grupo actual, en lugar de crear otra pestaña o devolver un falso error de documento ausente. La sesión puede adoptar otra instancia visible del mismo documento sin perder su URI ni sus listeners.

### Programas de varios archivos

El análisis trabaja sobre el AST combinado del [programa enlazado](../language/trees.md#varios-archivos), de modo que una llamada a una función incluida usa su costo real, igual que si estuviera en el mismo archivo.

- **Costo en línea:** `getDocumentCostAnalysisResult()` conserva sólo las instrucciones del archivo abierto, con todo lo que explica sus costos. `CodeLensProvider` y `DecoratorProvider` usan esa vista; sin ella, las líneas de otro archivo se dibujarían sobre las del abierto.
- **Informe:** presenta las funciones de todo el programa. `file` contiene el nombre relativo del archivo de cada función, o `null` si está en el documento, y **Ir** abre el que corresponda.

### Banco de referencia y oráculos de validación

El catálogo de referencia mide cuántos algoritmos analiza correctamente el módulo y detecta afirmaciones falsas. Es la métrica de cualquier ampliación del analizador.

| Pieza | Responsabilidad |
|---|---|
| [`complexity-reference-catalog.js`](../../test/fixtures/complexity-reference-catalog.js) | 83 algoritmos (recorridos, ordenamientos, búsquedas, divide y vencerás, recursión, programación dinámica, grafos) con su Θ conocido de mejor y peor caso, las entradas que realizan cada caso y una nota con el motivo de lo que sigue abierto. |
| [`EmpiricalComplexityOracle.js`](../../test/support/EmpiricalComplexityOracle.js) | Ejecuta cada llamada con CLRS VM (`testkit measure`) y suma sus pasos y el trabajo de las bibliotecas. Agotar el presupuesto no demuestra que no termine. |
| [`AsymptoticNotation.js`](../../test/support/AsymptoticNotation.js) | Lee las notaciones del analizador y del catálogo. Conserva los decimales literales para el contraste matemático y permite evaluarlas en escala logarítmica para las mediciones. |
| [`AsymptoticOrderOracle.js`](../../test/support/AsymptoticOrderOracle.js) | Contrasta órdenes sin importar el álgebra del motor, muestrear tamaños ni consultar instantáneas. Distingue equivalencia, inclusión propia, incomparabilidad y falta de prueba. |
| [`complexity-reference-baseline.json`](../../test/fixtures/complexity-reference-baseline.json) | Resultado registrado del analizador para cada entrada y el tablero resumido. |

Las pruebas [`complexity.reference`](../../test/complexity.reference.test.js), [`complexity.empirical`](../../test/complexity.empirical.test.js) y [`asymptotic.oracle`](../../test/asymptotic.oracle.test.js) comprueban que:

1. el orden esperado de cada entrada explica los pasos medidos; así se valida el propio catálogo;
2. ninguna conclusión contradice el orden esperado ni la ejecución. No se admiten excepciones;
3. el analizador conserva la línea base registrada.

Cada conclusión se clasifica como Θ correcto, O del orden exacto (falta Ω), O holgada, Ω, condicionada, no determinada, no verificable (usa una variable que no es una medida de la entrada) o afirmación falsa. Para ver el tablero se usa `npm run report:complexity-reference`. Cuando una mejora cambia resultados, la línea base se regenera con `npm run report:complexity-reference -- --write-baseline` y se revisa su diff.

La [comparación empírica](../../test/support/EmpiricalGrowth.js) exige al menos tres tamaños y contrasta todas las ventanas con tolerancia multiplicativa 1,6. En problemas con dos dimensiones se comprueba además el crecimiento independiente de cada medida. El [contrato de precisión](precision-contract.md) distingue la prueba matemática de la compatibilidad empírica y explica qué mediciones quedan inconclusas.

### Pruebas metamórficas y adversariales

`npm run report:complexity-metamorphic` genera programas equivalentes a partir del AST y los símbolos de CLRS. Contrasta efectos observables, órdenes asintóticos, dirección de las cotas y terminación; ante una discrepancia intenta reducir el par de programas. Las [reglas, controles y comandos de reproducción](precision-contract.md#pruebas-metamórficas-y-adversariales--bloque-5) no modifican la puntuación de los catálogos. La [suite específica](../../test/complexity.metamorphic.test.js) se ejecuta también en `test:complexity`.

### Generalización: variantes, transferencia y programas aleatorios

Tres pruebas comprueban que lo que el analizador acierta en el catálogo se sostiene en código escrito de otra forma: [`complexity.variants`](../../test/complexity.variants.test.js), [`complexity.validation`](../../test/complexity.validation.test.js) y [`complexity.differential`](../../test/complexity.differential.test.js). Los resultados no se suman al catálogo histórico. `npm run report:complexity-validation` reúne los contrastes en un informe de sólo lectura. Con `-- --full` usa 1500 semillas diferenciales y 50 metamórficas por generador; con `--json` entrega el desglose por familia y los identificadores necesarios para reproducir los hallazgos. Véase el [contrato del bloque 23](precision-contract.md#corpus-integral-generalización-y-validación-masiva--bloque-23).

**Transferencia a programas nuevos** ([catálogo](../../test/fixtures/complexity-transfer-catalog.js)). Incluye 24 algoritmos con sus propios argumentos de conteo y órdenes esperados. Se comprueba el coste sobre grafos, tablas, salidas dependientes de datos, llamadas, operaciones aritméticas y árboles recursivos. La [línea base](../../test/fixtures/complexity-transfer-baseline.json) registra 21/24 programas con ambos Θ y 44/48 escenarios ajustados. Las cuatro cotas parciales corresponden a la búsqueda de un par que suma cero, el primer pico interior y la suma de cantidades de divisores.

**Corpus de variantes reservado** ([`complexity-variants-catalog.js`](../../test/fixtures/complexity-variants-catalog.js)). Tiene 30 reescrituras de algoritmos del catálogo, con el mismo orden esperado:

- `mientras` en lugar de `para`;
- índices desde 1 como en CLRS;
- recorridos descendentes y guardas invertidas;
- banderas en lugar de `retornar`;
- funciones auxiliares;
- otro punto medio, o un intervalo semiabierto.

No cuenta para la métrica y las mejoras no deben ajustarse a él. `npm run report:complexity-variants` compara cada variante con la línea base de su original y la prueba exige que no haya afirmaciones falsas. La línea base del corpus está en [`complexity-variants-baseline.json`](../../test/fixtures/complexity-variants-baseline.json). Se demuestran ambos órdenes Θ en las 30 variantes, incluida la de Fibonacci con dos bases explícitas. Este resultado se limita al corpus.

**Pruebas diferenciales** ([`RandomProgramDifferential.js`](../../test/support/RandomProgramDifferential.js)). Un generador con semilla escribe funciones `F(A[], x)` con las formas que aparecen en los cursos:

- `para` ascendentes y descendentes, con límites que dependen del ciclo externo, y con `paso` si se pide `generateRandomProgram(semilla, { steps: true })`;
- ciclos que dividen o duplican;
- búsquedas con dos condiciones;
- condiciones sobre los datos, salidas tempranas e intercambios.

Cada programa se ejecuta con cinco familias de entradas y se contrastan las direcciones que valen para cualquier entrada:

- el O del peor caso es un techo para todas;
- el Ω del mejor caso es un piso para todas;
- todo orden afirmado exige que la ejecución termine.

Se contrasta la serie completa (16 a 1024). Las series truncadas, los saltos aislados y los pisos con incrementos finales compatibles pese a un término aditivo grande quedan inconclusos. El informe separa aciertos, contradicciones, errores e inconclusos. Para explorar más semillas: `npm run report:complexity-differential -- --count 1000`.

Una segunda familia ([`generateRandomRecursiveProgram`](../../test/support/RandomProgramDifferential.js)) escribe recursiones con un índice que avanza hacia el final del arreglo, retrocede o se duplica con una guarda. Incluyen salidas tempranas por los datos y recorridos lineales desde el índice. Los programas con ciclos también eligen variables en ramas con `sino` y las consultan después (`m = 0; si …: m = 1 sino: m = 2; si m == 2 …`). La prueba usa 80 semillas de ciclos y 40 de recursiones.

Las primeras corridas encontraron tres defectos, ya corregidos:

- **Un piso falso.** Si el cuerpo de un ciclo depende de su variable de control, la agregación lo sumaba a lo largo de toda la trayectoria aunque una entrada testigo no diera ninguna vuelta. `mientras i < Longitud(A) y A[i] != x` con un ciclo interno sobre `i` tenía mejor caso Θ(n²) en lugar de Θ(1). Ahora, con menos vueltas que la trayectoria, el piso cuenta sólo la guarda, y el techo con 0 vueltas no suma el cuerpo.
- **Un error en el flujo de datos.** El análisis de flujo de datos abortaba con funciones de varios ciclos y condicionales: su presupuesto de pasos era fijo y el ensanchamiento llega después de ~32 visitas por bloque. Ahora el presupuesto crece con el número de bloques.
- **Una pérdida de precisión.** Los hechos ignoraban `Piso` y las divisiones por constantes: de `i ≤ Piso(Longitud(A) / 2)` no se deducía nada y las escrituras así indexadas se suponían capaces de alargar el arreglo. Ahora una comparación deja hechos con cotas afines de cada lado (`Piso(y)` está en `[y - 1, y]`).

Con las variables elegidas en ramas aparecieron tres defectos más, anteriores a este trabajo y ya corregidos:

- **La negación de una comparación.** Suponer falsa una condición intercambiaba los operandos en lugar de negarla: `a < b` falso se guardaba como `a > b` y `m == 2` falso como `m == 2`. Con `m ∈ {0, 1}`, la rama falsa de `si m == 2` era imposible. El resto del cuerpo de un ciclo quedaba inalcanzable, el ciclo no daba una segunda vuelta y un `para` interno desaparecía del costo: se afirmaba O(n) para un ciclo Θ(n²).
- **Restricciones viejas.** Cuando las ramas de un `si` dejaban valores distintos en una variable, su nuevo valor desconocido reusaba el símbolo `m`, y las restricciones sobre el `m` anterior (`m == 2`) pasaban a hablar del nuevo. Ahora cada valor desconocido tiene su propio nombre (ver «Valores que cambian y nombres internos»).
- **Un arreglo u otro.** `B = A o []` es el mismo arreglo que `A`, si no es `NULO`. No se seguía, y un ciclo que sacaba elementos de `A` y los ponía en `B` parecía terminar.
- **La unión después de `si`/`sino`.** Los hechos después de un `si` con `sino` omitían el final de la rama `sino`. Así se suponían los valores de las otras ramas: `si x > 0: m = 0 sino: m = 5` dejaba `m = 0`, y un ciclo bajo `si m == 0` daba un mejor caso Θ(n) que es Θ(1).

**Los dos sentidos de cada Θ.** Las pruebas anteriores comprueban que ninguna entrada cueste más que el techo ni menos que el piso. [`ExtremeCases.js`](../../test/support/ExtremeCases.js) busca además la entrada más cara y la más barata de cada tamaño: el peor caso debe alcanzarse y debe existir un mejor caso tan barato como se afirma. [`complexity.extremes`](../../test/complexity.extremes.test.js) lo aplica a dos grupos de programas:

- el [catálogo de solidez](../../test/fixtures/complexity-soundness-catalog.js), con programas pequeños que llegaron a tener una conclusión falsa, agrupados por la razón;
- programas al azar de [`RandomCallPrograms.js`](../../test/support/RandomCallPrograms.js): auxiliares que comparten un arreglo o reciben toda clase de argumentos, segundos nombres de un arreglo, parámetros que se reasignan, recursiones, directas o mutuas, que cambian sus datos de nivel a nivel, y trabajo que sólo existe en las primeras vueltas o en los últimos niveles.

[`memory.extremes`](../../test/memory.extremes.test.js) hace lo mismo con las seis familias de [`RandomMemoryPrograms.js`](../../test/support/RandomMemoryPrograms.js): punteros y campos que se cambian por un camino y se usan por otro, bloques que se liberan solos, métodos que se llaman igual, posiciones que pasan a llevar a otra estructura, funciones que trabajan con varios elementos y recursiones por un bloque. `Probar` prepara la memoria, y sólo se mide lo que hace `F`.

[`library.extremes`](../../test/library.extremes.test.js) usa las cuatro familias de [`RandomLibraryPrograms.js`](../../test/support/RandomLibraryPrograms.js): cadenas que se escriben con cantidades que cambian, arreglos que se llenan y se vacían, funciones que se pasan a otras y funciones que fallan. Ahí sólo se comprueba que nada se salga de las cotas, porque las entradas no buscan los extremos. De una ejecución que termina con un error del programa también se mide lo que costó.

Con dos medidas se prueban también `m = n²/2` y `n = m²/2`. Si siempre fueran proporcionales, `n + m` crecería como `n` y no se notaría la diferencia.

`npm run report:complexity-differential -- --family extremos --count 500` explora más semillas; `--family biblioteca`, las de la biblioteca estándar, y `--family memoria`, las de la memoria.

Un hallazgo es un aviso, no una demostración. Con tamaños pequeños aún pesan los términos menores, y la entrada más barata puede no estar entre las que se prueban: de 3400 programas nuevos salieron cuatro avisos y los cuatro eran falsos. Antes de cambiar una conclusión hay que medir el programa con tamaños mayores y ver si el cociente entre los pasos y el orden se estabiliza.

La campaña histórica de 3000 semillas (1500 de ciclos y 1500 recursivas) no halló contradicciones. El informe integral distingue **semillas, fuentes distintas, ejecuciones y contrastes**. Dos semillas que generan el mismo programa dentro de una familia no aportan evidencia independiente. Las series inconclusas no cuentan como aciertos y el muestreo no demuestra que un extremo sea alcanzable.

### Casos abiertos

El catálogo tiene 77 de 83 entradas con Θ correcto en ambos escenarios y ninguna contradicción detectada. Las 6 restantes conservan cotas parciales o resultados desconocidos.

| Entrada | Mejor / peor caso | Qué falta |
|---|---|---|
| Hundimiento iterativo y recursivo | Θ(1) / O(log n) | La Ω del peor caso necesita un montículo testigo que sobreviva a los intercambios: los testigos ordenados no se usan cuando el arreglo se reescribe. |
| Ordenamiento por montículo | Θ(n) / O(n log n) | Lo mismo para cada hundimiento de la fase de extracción. |
| Quicksort | Ω(n log n) / O(n²) | Afirmar Θ exige demostrar que existen pivotes extremos (arreglo ordenado) y equilibrados. |
| Burbuja con bandera | Θ(n) / O(?) | Acotar las pasadas es un argumento de corrección del ordenamiento: cada pasada fija un elemento. |
| Mochila 0/1 | Θ(n + W) / O(?) | El programa no exige pesos no negativos. Con uno negativo se detiene al llegar a la posición -1 de la tabla, y el analizador todavía no usa esa garantía para acotar el ciclo. |

Fuera del catálogo quedan límites generales, documentados en sus secciones:

- recorridos parciales de matrices irregulares y trabajo no lineal por fila, para los que conocer sólo el total de celdas no basta;
- las banderas cuyo efecto no se puede determinar en todos los caminos de un testigo;
- el progreso que requiere más de cuatro vueltas para demostrar un descenso uniforme;
- bases disjuntas que requieren probar alcanzabilidad más allá de una barrera de enteros consecutivos;
- los casos extremos de una recursión que cambia sus datos de un nivel a otro;
- la construcción del montículo (`HUNDIR(A, i, n)` con `i` variable), cuyo costo es un cociente que el clasificador no acota;
- listas sin prueba del rango de los vecinos ni marcas inicializadas explícitas y búsqueda en profundidad recursiva sin una medida de casillas pendientes;
- cuántos nodos tiene una estructura enlazada y qué deja en sus campos una función que la crea o la cambia (ver [Programas con punteros](#programas-con-punteros)).

---
