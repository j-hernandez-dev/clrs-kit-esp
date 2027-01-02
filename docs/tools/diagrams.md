# Diagramas de flujo

De qué sale el diagrama de un programa, cómo se edita el código desde él y cómo se recorre una ejecución. Cómo se dibuja, sus límites y sus
criterios de aceptación están en el [motor del diagrama](diagram-engine.md), y lo que es propio de las estructuras, en
[su documento](diagram-structures.md).

Las llamadas GUI conservan las figuras derivadas de la sintaxis. La traza
transporta la espera y a qué respuesta pertenece cada paso; la reproducción señala
los nodos existentes sin añadir figuras o flechas ajenas al programa.
Qué pasos hay lo dice [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/debugger.md#lo-que-no-está-en-dap).

## Del documento al panel

El Extension Host construye el modelo estructural. El Webview selecciona el alcance visible y lo proyecta en una escena gráfica, que distribuye y dibuja como SVG. El Webview no recibe el texto fuente ni vuelve a leer el programa.

[`DiagramDocumentSession`](../../extension/adapters/DiagramDocumentSession.js) enlaza el panel con un archivo y, si se eligió, con la parte que se dibuja. El enlace no depende de que el `TextEditor` original siga siendo la instancia visible: al mover el archivo o el Webview entre grupos o ventanas, la sesión adopta el editor visible del mismo documento. El panel conserva su contexto al ocultarse, responde a cada nueva señal `webview-ready` y se reutiliza al volver a ejecutar el comando sobre el mismo documento y alcance.

Al cerrar un archivo, VS Code descarta su `TextDocument`; al volver a abrirlo crea otro, con su propia cuenta de versiones. Por eso el panel no compara versiones de dos documentos: cada uno tiene su [`DiagramBinding`](../../extension/controllers/DiagramBinding.js), y lo que esperaba algo del anterior se descarta. El diagrama de un archivo cerrado sigue a la vista, y usarlo —**Ir**, editar, guardar o ejecutar— lo vuelve a abrir. Si entretanto cambió en el disco, se muestra lo que tiene ahora y la edición no se aplica. Si ya no existe, lo dice un aviso o, si la vista se acaba de cargar y no enseña nada, ella misma. **Guardar como** conserva el panel, que pasa a mostrar el archivo nuevo. Guardar no es un cambio: no se vuelve a enviar nada.

[`DiagramDocumentProjection`](../../src/diagram/document/DiagramDocumentProjection.js) reutiliza el AST y los diagnósticos del snapshot de `DocumentAnalysisService` para documentos completos. Una selección se analiza una vez por revisión y alcance: sus límites pueden no coincidir con un subárbol del archivo y no se ejecuta semántica aislada. Leer el programa es cosa de [CLRS SDK](../architecture/sdk.md#los-diagramas-los-informes-y-los-requisitos) y hay que esperarlo: si entretanto se edita, esa lectura se descarta. El Host conserva sólo la captura vigente de cada sesión; reenviar el estado o mover el cursor no reconstruye el modelo. Si existe el AST, se muestra con sus diagnósticos semánticos. Ante un error sintáctico, el visor conserva el último modelo válido sin tratarlo como editable para esa revisión. Sin uno, muestra la [pantalla de error](../architecture/webviews.md#pantallas-de-carga-y-de-error), no un programa vacío.

`DiagramDomInteraction` proyecta además los errores sintácticos y semánticos localizables sobre el SVG renderizado. La ubicación 1-based del diagnóstico se relaciona con el nodo más específico del modelo vigente y la figura recibe `clrs-diagram-diagnostic-error`, `aria-invalid` y el número de diagnósticos asociados. La presentación reutiliza el contorno rojo y el brillo exterior de un fallo de ejecución y añade una insignia `!`, que lo distingue de él. Es un estado independiente ([composición de estados](diagram-engine.md#estados)), para que reproducir una traza, buscar, seleccionar o editar no borre el aviso. El resaltado se reconstruye después de cada render, cambio de alcance o actualización documental y se limpia al desaparecer el diagnóstico. Si una fuente sintácticamente inválida todavía no posee una figura segura en el último modelo válido, se mantiene el reporte textual y no se señala un nodo aproximado.

| Parte | Implementación |
|---|---|
| Documento y panel | `DiagramDocumentSession`, `VSCodeDiagramHost` |
| Controlador | [`DiagramCommandController`](../../extension/controllers/DiagramCommandController.js) decide qué documento se muestra, cuándo se vuelve a dibujar y quién atiende cada petición: `DiagramEditRequests`, `DiagramIncludeActions`, `DiagramSvgExport` o `DiagramExecutionFeed` |
| Modelo de flujo | `src/diagram/model/`: visitantes, identidades, coordenadas y proyección del AST |
| Captura y transporte | `DiagramDocumentProjection`, `DiagramModelPacket`, `diagram-model` |
| Identidad editable | `DiagramEditableIdentity`, `DiagramContext`, [`ProgramPaths`](../../src/diagram/model/ProgramPaths.js) y [`EditableFields`](../../src/diagram/model/EditableFields.js) |
| Editor flotante | `DiagramNodeEditor`, `DiagramNodeEditorModel` |
| Inserción estructural | `DiagramInsertionEditor`, `DiagramInsertionEditorModel` |
| Creación de funciones y estructuras | `DiagramDeclarationEditor`, `DiagramDeclarationEditorModel` |
| Métodos de una estructura | `DiagramMethodLinks`, `DiagramMethodLinksModel` |
| Esquema compartido de edición | `src/diagram/editing/DiagramEditSchema.js` |
| Transformación autoritativa | [`DiagramSourceEditService`](../../src/diagram/editing/DiagramSourceEditService.js) comprueba la petición (`DiagramEditIntent`), encuentra su destino (`DiagramEditTargets`), escribe los campos (`DiagramFieldEdits`) o la estructura (`DiagramStructureEdits`) sobre las líneas del programa (`SourceLayout`) y verifica las funciones (`DiagramFunctionEnvelope`). `prepare` dice qué textos quedarían, y `complete` da el plan cuando ya se leyeron |
| Errores de edición | `DiagramEditingError` |
| Estado | `DiagramModelStore` |
| Escena gráfica | [Contrato de escena](diagram-engine.md#escena): grupos, figuras, flechas, etiquetas e identidades antes de medir o distribuir |
| Medición de etiquetas | [Contrato tipográfico](diagram-engine.md#medidas-de-texto): dimensiones por ID, líneas y posición de la línea base, bajo demanda |
| Geometría de figuras | [Contrato geométrico](diagram-engine.md#figuras): tamaño, contorno, caja de texto y separadores en coordenadas locales de cada nodo |
| Puertos | [Anclajes de las conexiones](diagram-engine.md#puertos): origen y destino de cada flecha sobre los contornos de las figuras, en vertical y horizontal |
| Distribución | [`ForwardFlow`](diagram-engine.md#distribución) coloca cada función por su estructura, con ejes y carriles por rama y regresos laterales por nivel; `ConnectionPath` traza los tres estilos y `ScopeLayout` compone los marcos de las funciones |
| Renderizado | [Sesión y vista](diagram-engine.md#sesión-y-vista): `DiagramRenderJob`, `NativeSvgRenderer` y `NativeSvgDrawing`. Con más de 400 figuras, `DrawingWindow` [monta sólo lo que se ve](diagram-engine.md#sólo-se-monta-lo-que-se-ve) |
| Actualización | [Dibujo incremental](diagram-engine.md#dibujo): `SceneTracker` reconoce las figuras entre revisiones y `SvgTree` escribe sólo las diferencias |
| Integración con el código | [`DiagramLocations`, `DiagramRevisionDrift` y `DiagramCoverageState`](diagram-engine.md#diagnósticos-y-cobertura) relacionan errores, cursor y cobertura con las figuras |
| Navegación | [`DiagramViewport`](diagram-engine.md#encuadre-zoom-y-minimapa) mueve la vista; `useDiagramFraming` conserva el encuadre entre dibujos; `DiagramNavigation` y `DiagramMinimap` |
| Sincronización | `Bridge`, `DiagramLocations`, `DiagramDomInteraction` |
| Trazas | Reductor de mensajes en `ExecutionTraceState`; secuencia visual pura en `src/diagram/execution/`; [`useDiagramPlayback`](diagram-engine.md#reproducción) elige el paso, la cadencia y las acciones |
| Estados visuales | [`DiagramVisualState`](diagram-engine.md#estados) decide el contorno, los anillos y las insignias; `DiagramStatePresenter` aplica sólo los cambios |
| Animación de reproducción | `DiagramPlaybackAnimation` |
| Exportación | [`NativeSvgExporter`](diagram-engine.md#exportación) |
| Temas | `ThemeManager`, `themes/presets/` y [tokens propios](diagram-engine.md#temas) con contraste comprobado. `DiagramStateColors` adapta los colores de estado al lienzo |

Cada modelo generado asigna una identidad determinista e inmutable a sus nodos y conexiones. Para los nodos procedentes de código, el descriptor conserva la figura CLRS editable, el rango fuente, el ámbito, el bloque contenedor, la rama, el índice de sentencia y el tamaño directo del bloque cuando determina el impacto de una eliminación. Para las conexiones, conserva su relación de control (`sequence`, `branch`, `loop-entry`, `loop-back`, entre otras) y, cuando la operación es estructuralmente segura, el punto exacto de inserción dentro del bloque. Las fusiones continúan siendo auxiliares y sólo se materializan cuando al menos una rama puede proseguir: un bloque anidado cuyas rutas terminan en `retornar` propaga que no existe continuación y no deja un punto de cruce desconectado. El inicio de una función representa su declaración y el `Fin` sintético de una función representa un punto seguro donde puede materializarse posteriormente `retornar`. `ProgramPaths` nombra cada lugar del programa con una ruta, como `function_F/body/statement:2/then`, y encuentra en el AST lo que hay en ella; `EditableFields` dice de qué nodos sale cada campo. El modelo y la edición usan las mismas dos piezas, así que lo que enseña una figura y lo que se escribe al aceptarla no pueden separarse.

Una función declarada dentro de otra tiene su propio marco, y el flujo de la que la contiene pasa de largo: declararla no es ejecutarla. Si dos funciones se llaman igual, el ámbito de la segunda es `function_F-2`; la reproducción las distingue por su línea.

`DiagramExpressionVisitor` traduce la estructura del AST a etiquetas legibles sin convertirla en otra sintaxis. Los operadores internos `&&` y `||` se proyectan como `y` y `o`, la negación como `no` y los literales lógicos conservan exactamente `VERDAD` y `FALSO`; los arreglos se proyectan recursivamente con sus corchetes, comas, llamadas y dimensiones. Un número se muestra como está escrito, `1e3` o `0.10`. Así las condiciones y asignaciones visibles, junto con sus valores iniciales de edición, conservan la sintaxis CLRS mientras el AST y el documento permanecen intactos.

`identity`, `location` y `synthetic` siguen siendo no enumerables en el modelo de dominio. `DiagramModelPacket` las incluye expresamente en el canal, comprueba las referencias del grafo y las restaura como no enumerables en la vista. El JSON del modelo no cambia. Cada flecha dibujada se relaciona con su descriptor por su `modelId`, sin inferirlo por geometría.

`DiagramDomInteraction` proyecta esas identidades sobre el SVG ya renderizado. Las figuras editables y las conexiones que poseen un punto de inserción son operables mediante puntero, `Enter` o barra espaciadora; `Escape` y el fondo del lienzo limpian la selección. El estado seleccionado permanece en React por identidad, por lo que sobrevive a un nuevo render del tema sin almacenar nodos DOM obsoletos. Si el código cambia, la selección [sigue a la misma figura](diagram-engine.md#interacción-y-edición) o se suelta; nunca pasa a la que ocupó su lugar. Los elementos incorporan rol, orden de tabulación, estado `aria-pressed` y etiquetas descriptivas. La interacción detiene el inicio accidental del paneo, mientras CSS aumenta el contorno de la figura o el grosor de la flecha durante hover, foco y selección, respetando `prefers-reduced-motion`. Todas las flechas comparten una punta, que toma el color de su línea; la que se señala, se enfoca o se selecciona recibe una copia, que crece de forma sutil y se retira después. El contorno rectangular nativo del grupo SVG se suprime para no superponer una caja ajena a la figura. Cada conexión incorpora además una copia SVG transparente. Todas las copias quedan debajo de todos los trazos visibles, para que una no tape la línea vecina junto a una unión. Cada una ofrece una zona de selección de 18 px —24 px en dispositivos de puntero grueso— sin alterar la geometría, las puntas ni la exportación.

Seleccionar una conexión editable abre `DiagramInsertionEditor`. Antes de aceptar, una frase dice dónde quedará la figura, con los textos del diagrama: `describeDiagramInsertion` nombra la función, la rama o el ciclo y las instrucciones vecinas. Su paleta ofrece retorno, asignación, entrada, salida, decisión, `mientras`, ambos sentidos de `para` y llamada de subproceso; `retornar` se oculta cuando el punto no pertenece a una función. Los campos reutilizan las definiciones del editor de nodos, por lo que la creación y la edición conservan la misma sintaxis y vocabulario visual. Al insertar empiezan vacíos y muestran un ejemplo, que no es un dato. Mientras la solicitud está pendiente, la selección queda ligada a esa flecha y no puede sustituirse silenciosamente por otra entidad antes de recibir la respuesta correlacionada del Host.

La conexión `No` de una decisión sin alternativa conserva un punto de inserción sintético. Si el usuario inserta allí una figura, el servicio autoritativo verifica que el AST vigente todavía carezca de esa rama y crea de forma atómica `sino` junto con la instrucción o estructura inicial solicitada. Del mismo modo, el modelo `Inicio → Fin` de un documento completamente vacío expone el punto canónico `__main__/body`, permitiendo crear la primera sentencia sin inventar un AST paralelo en el Webview.

La creación de declaraciones no se representa como una figura insertable en una flecha. El botón **Crear subproceso** (icono `create-subprocess`) abre `DiagramDeclarationEditor`, cuya acción principal se presenta como **Crear subproceso**; solicita un identificador y una lista opcional de parámetros y emite la operación `create-function`. Esta acción sólo está disponible cuando la sesión representa el documento completo: una selección parcial no posee autoridad suficiente para decidir el orden de declaraciones de nivel superior. El Host comprueba que el nombre no sea el de otra función, propia o de un archivo incluido, genera `retornar 0` como contenido inicial válido y vuelve a analizar el programa antes de aplicar una única edición reversible.

**Crear un tipo de dato / estructura** (icono `create-structure`) está a su derecha y abre el mismo formulario con otros campos. Hace falta que el documento vea `clrs.lib.mem`, propia o de un archivo incluido; si no, el botón está deshabilitado y dice por qué. Sus reglas, y las de los métodos que se enlazan en él, están en [Las estructuras en el diagrama](diagram-structures.md). Editar una estructura abre el mismo formulario. En el diagrama de una parte del archivo sólo se puede consultar, porque sus métodos y sus llamadas pueden estar en el resto.

Una figura seleccionada abre `DiagramNodeEditor` sobre el lienzo. El formulario es una proyección de un borrador producido por `DiagramNodeEditorModel`: no extrae datos de la etiqueta, sino del descriptor `editor` que los visitantes construyen directamente desde el AST. Retorno, asignación, lectura, escritura, decisión, ciclo `mientras`, ambos sentidos de `para`, llamada de subproceso y declaración de función comparten el mismo contrato de formulario; cada tipo declara sus campos, obligatoriedad y valores iniciales equivalentes a los snippets del lenguaje. Las dos figuras de `para` (`for-to` y `for-downto`) tienen variable, inicialización, límite (rotulado «Hasta» o «Bajahasta») y un campo **Paso** opcional: vacío conserva el 1 implícito y un valor agrega la cláusula `paso`, que también aparece en la etiqueta (`Para i = 0 hasta n paso 2`). La expresión de una terminal de retorno es opcional: en un `Fin` sintético, aceptar el valor vacío cierra el formulario sin producir una edición, mientras que introducir una expresión materializa `retornar`. El terminal de inicio de cada función muestra únicamente su firma y permite editar identificador y parámetros. `DiagramEditorPresence` aplica a los editores de nodo, inserción y función una entrada breve de opacidad, desplazamiento y escala, y conserva el último formulario durante 130 ms para completar su salida antes de desmontarlo. El panel **Inclusiones** sale con la misma animación antes de dejar su lugar a la pastilla; ambos usan `useExitPresence`. La animación queda desactivada cuando el sistema solicita movimiento reducido.

La llamada `Principal()` del flujo global es una proyección sintética de la declaración de entrada y no una sentencia independiente del archivo. Su identidad abre **Subproceso · llamada** y conserva visibles el identificador y los argumentos derivados, pero el borrador se marca de sólo lectura: los campos permiten consultar y copiar sus valores, `Aceptar` permanece bloqueado y la figura tampoco puede eliminarse. La protección no depende únicamente de la interfaz; `DiagramNodeEditorModel` impide construir una intención de edición y `DiagramSourceEditService` rechaza una carga manipulada con `CLRS_DIAGRAM_EDIT_READ_ONLY`. De este modo, la llamada implícita nunca modifica el encabezado real ni materializa una segunda invocación que ejecutaría el programa dos veces. La declaración sí puede editarse o eliminarse desde el terminal de inicio de su subgraph; el Host retira su encabezado y cuerpo completos y la siguiente regeneración hace desaparecer automáticamente la llamada global. El Host valida que una actualización legítima conserve el número y el orden de declaraciones y que no introduzca identificadores de función duplicados; para una eliminación verifica que desaparezca exactamente la declaración seleccionada.

Los tres formularios comparten `DiagramFormFields`. Un aviso, sea un campo obligatorio vacío o una llamada incorrecta, aparece al salir de su campo y se retira al volver a escribir en él ([`useFieldReview`](../../frontend/src/hooks/useFieldReview.js)); con el botón del ratón pulsado espera a que se suelte, para no mover lo que se pulsa. Un campo es una línea de código: Intro acepta, también en los campos altos, y los saltos de un texto pegado pasan a ser espacios. La excepción es «Campos», de una estructura: Intro pasa a la línea siguiente y acepta con Ctrl. Un botón que no se puede usar dice por qué.

El editor conserva la acción `Ir` como navegación explícita al rango fuente, cierra con `Cancelar` o `Escape`, valida campos requeridos y representa `Aceptar`/`Eliminar` mediante intenciones inmutables y serializables (`update-node` y `delete-node`). Cada intención transporta identidad, figura, rango fuente y contexto estructural del bloque. La vista no es autoridad sobre el documento: el Webview sólo solicita una operación correlacionada y queda bloqueado mientras el Host responde.

`Eliminar` utiliza una confirmación en dos etapas. El formulario calcula únicamente la presentación del impacto —una instrucción, una rama alternativa, un bloque de control o una función completa— y explica que el cambio será una sola operación compatible con Deshacer de VS Code. La intención incluye esa confirmación, pero el Host no confía en ella: vuelve a obtener el tipo de impacto desde la identidad AST y rechaza cualquier discrepancia. `Escape` regresa del aviso al formulario sin modificar el código.

## Cómo cambia el código

`DiagramSourceEditService` reutiliza la captura exacta del Host. Comprueba la revisión y busca la figura o la flecha en su propio modelo, de donde salen los rangos, los ámbitos y las ramas: la vista sólo dice qué se pulsó. Admite exclusivamente los campos de `DiagramEditSchema`, sin saltos de línea ni caracteres nulos y de hasta 4096 caracteres; a un campo que no cambió no se le exige nada. Un comentario escrito en un campo no puede alcanzar a lo que va detrás: `5 // cinco` se admite al final de la línea, y `5 /*` se rechaza, porque comentaría las instrucciones siguientes. Después analiza una vez el texto resultante y comprueba que las funciones, con sus parámetros y su anidamiento, queden como corresponde a la operación. Un rechazo no escribe nada y da su causa en el formulario, que conserva lo escrito.

| Operación | Qué se escribe |
|---|---|
| Actualizar | Sólo los campos que cambiaron. El resto de la instrucción, con su formato y sus comentarios, queda como estaba; aceptar sin cambios cierra el formulario y no escribe |
| Insertar | Justo después de la instrucción anterior de su bloque y de los comentarios que la siguen con más sangría. Si es la primera, antes de la que lo era y de los comentarios pegados encima de ella |
| Eliminar | Las líneas de la instrucción, también si son varias, con el comentario que empieza en ellas; de una estructura, todas sus ramas; de un `sino si`, sólo el suyo. Un `sino` que se queda sin instrucciones se va con la última |
| Crear subproceso | La función, separada por líneas en blanco, antes de `Principal` y de los comentarios que la describen o, si no está, al final |
| Crear estructura | La declaración, separada por líneas en blanco, después de las inclusiones y de las estructuras que haya antes de la primera instrucción |
| Cambiar o eliminar una estructura | Su nombre y los campos distintos, o sus líneas; y la firma, `este` y las llamadas de cada función que se enlaza o se suelta. Son varios cambios separados, que VS Code aplica y deshace juntos |

Lo nuevo usa la sangría y el salto de línea del archivo. El flujo global admite instrucciones tanto al inicio como al final de su secuencia; mientras no tenga ninguna, la primera se escribe antes de las funciones.

Una estructura no puede quedar vacía. `si` y `mientras` se insertan con `escribir "Pendiente"` en su cuerpo, y `para`, escribiendo su variable: así el programa sigue sin errores aunque no declare nada. Eliminar la última instrucción de un cuerpo obligatorio produce `CLRS_DIAGRAM_EDIT_EMPTY_BLOCK`.

Entre varias terminales explícitas de una función, únicamente la última terminal estructural queda protegida: los retornos anteriores pueden eliminarse como sentencias, pero el cierre siempre conserva un `Retornar` o un `Fin`. Vaciar la expresión del retorno final elimina la sentencia completa y proyecta un `Fin` sintético, editable y no eliminable; escribir una expresión en ese `Fin` materializa nuevamente una sentencia `retornar`. Si el retorno era la única instrucción, la función se marca con `// Subproceso sin instrucciones` debajo de su encabezado, ocupe las líneas que ocupe: sin esa marca, `F()` sería una llamada. El terminal de inicio elimina la función entera; los comentarios que tenga encima se conservan.

El diagrama de una parte del programa se edita igual. Al elegirla se completan sus líneas con la sangría de la primera y el comentario que acompañe a la última, así que elegir un ciclo desde su primera letra es elegir sus líneas. Si empieza o termina en medio de una instrucción se pueden cambiar sus campos, pero no insertar ni eliminar. Cada edición comprueba además que el archivo entero siga siendo válido, salvo que ya tuviera errores.

`DiagramDocumentSession.applyEdits` vuelve a comprobar versión, origen de la selección y texto esperado antes de crear un solo `WorkspaceEdit`. Si el documento o el alcance ya no corresponden, no se modifica el archivo. Deshacer revierte toda la operación como una sola edición de VS Code.

El botón de guardado no depende del editor que tenga el foco. El Webview emite `save-document`, `DiagramCommandController` verifica que la solicitud pertenezca al panel vigente y `VSCodeDiagramHost` delega en `DiagramDocumentSession.save()`, que guarda exactamente el `TextDocument` enlazado al diagrama.

La edición se comprueba de tres maneras. [`diagram.edit.contrast`](../../test/diagram.edit.contrast.test.js) hace todas las ediciones posibles de programas al azar, con toda clase de formato (`CLRS_DIAGRAM_EDIT_SEED=500` elige otros), y compara cada resultado con un modelo aparte: el árbol que debía quedar, las líneas que no se tocan y los comentarios, que ni se pierden ni se separan de su instrucción. [`diagram.edit.text`](../../test/diagram.edit.text.test.js) fija el texto exacto de los casos que conviene leer. [`diagram.document.session`](../../test/diagram.document.session.test.js) escribe, guarda, cierra, cambia en el disco y reabre archivos al azar: la vista debe acabar enseñando su texto y toda edición, tener respuesta. El [corpus de recorridos](../../test/diagram.execution.corpus.test.js) serializa y restaura el modelo antes de verificar nodos, aristas y pasos. Las [pruebas de proyección](../../test/diagram.projection.contract.test.js) cuentan los análisis de la revisión y del candidato; el Extension Host comprueba rangos, `VERDAD`/`FALSO`, Deshacer y rechazo de una revisión antigua.

## Archivo exportado y aspecto

El SVG exportado debe ser autónomo: no puede depender de `foreignObject`, estilos exclusivos del navegador ni el fondo general del Webview. Los fondos internos de subgraphs sí forman parte del diagrama.

Las figuras de instrucción de una línea miden lo mismo y crecen con su contenido; [cada forma](diagram-engine.md#figuras) deja su texto dentro del contorno. El inicio de una función muestra su firma en una sola línea y los retornos explícitos usan la etiqueta `Retornar expresión`. Los rótulos `Sí` y `No` llevan una placa opaca con el color del marco.

Las etiquetas usan la fuente del código: familia, tamaño y grosor vienen de las variables `--ui-code-font*` de `controls.css`, que toman las de `editor.fontFamily`, `editor.fontSize` y `editor.fontWeight`. Un cambio de fuente vuelve a medir y dibujar el diagrama. Los campos del editor de figuras usan las mismas variables.

El [archivo exportado](diagram-engine.md#exportación) se dibuja al pedirlo, desde la misma geometría que el lienzo. No contiene zoom, estados ni interacción, y lleva alternativas monoespaciadas y el ancho de cada renglón por si falta la fuente. El fondo es transparente.

La barra inferior separa dos operaciones, en tres grupos: ejecutar el programa y su estado; recorrer los pasos; y el contador con la velocidad. El botón de contorno del primer grupo solicita **Ejecutar código fuente**; el Webview envía `execute-document` y `DiagramCommandController` comprueba que el mensaje pertenezca al panel vigente antes de entregar su `DiagramDocumentSession` al mismo `CodeCommandController` utilizado por `CLRS.runCode`. De este modo se guarda y ejecuta exactamente el archivo enlazado aunque el foco esté en el Webview o éste se encuentre en otra ventana, sin depender de `activeTextEditor`, duplicar el runtime ni crear otra terminal. Los del grupo central (primero, anterior, reproducir o pausar, siguiente y último) recorren después la traza recibida; reproducir lleva el color de la acción principal, para no confundirlo con ejecutar. Todos sus iconos son del [banco](../development/guide.md#añadir-o-usar-un-icono).

El diagrama se abre con **Editar diagrama de flujo**, en el menú **Herramientas** de la barra superior del editor. La exportación SVG sólo está en la barra propia del diagramador, sin comando de VS Code: el botón de exportar aparece inmediatamente después de guardar y envía `request-export-svg`; el Host responde con `export-svg`, que atienden `Bridge` y `NativeSvgExporter`. Un separador delimita estas dos operaciones frente a creación de funciones y navegación. Sus iconos salen del [banco de iconos](../development/guide.md#añadir-o-usar-un-icono) de la extensión.

Los menús, listas, campos y botones siguen el editor de configuración de VS Code: medidas, radios, tipografía y colores se definen una vez en `frontend/src/controls.css`, que comparte con el informe de complejidad, y siempre provienen del tema activo del editor. El tema elegido en la barra sólo cambia el lienzo. Las listas abiertas usan `appearance: base-select` para mostrar ese mismo estilo; donde el motor no lo admite queda la lista nativa.

**Centrar y ajustar el nodo activo** sincroniza primero las dimensiones de `svg-pan-zoom` con el tamaño vigente del Webview y después calcula el zoom y el desplazamiento del nodo. El enfoque permanece así correcto al redimensionar una ventana o un grupo de editores de VS Code y no depende de ejecutar previamente **Ajustar el flujo visible**. Ajustar y centrar usan el espacio que dejan libre las barras y el formulario abierto. Editar el diagrama o el código conserva el zoom y la posición.

Los brillos de hover, error e indicación de ubicación (`Ir`) interpolan su filtro durante 180 ms, sin retraso inicial y con el mismo desvanecido al retirarse. En reposo no hay filtro alguno. Seleccionar una figura mantiene el brillo de su contorno junto a las hormigas marchantes; seleccionar una flecha conserva brillo y grosor mientras siga abierto el editor de inserción. Las flechas visitadas usan el mismo verde que las figuras ejecutadas y también crecen de 3 a 4 px durante hover. La ejecución activa mantiene prioridad sobre la selección de una figura, que pasa a un anillo exterior, sin modificar geometría, relleno ni texto. [`DiagramVisualState`](diagram-engine.md#estados) define la prioridad entre todos los estados.

## Inclusiones

El diagrama muestra sólo el archivo enlazado al panel, aunque el programa [incluya otros](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/language.md#inclusión-de-archivos). `incluir` no tiene figura y las definiciones de otros archivos no se dibujan. Las llamadas a ellas son nodos normales y editables, porque pertenecen al archivo visible.

| Parte | Implementación |
|---|---|
| Proyección de la cabecera, de las funciones que se pueden llamar y de las bibliotecas que se ven | `DiagramIncludesProjection` |
| Edición de la cabecera | `DiagramIncludeEdits` |
| Ruta de archivos recorridos | `DiagramIncludeTrail` |
| Panel y ruta en la vista | `DiagramIncludesPanel`, `DiagramTrail`, `DiagramIncludesModel` |
| Sugerencias del formulario de llamada | `DiagramCallCatalog`, `DiagramCallAssistance` |

El panel **Inclusiones** lista las inclusiones directas, bibliotecas y archivos, con su estado: correcta, `No existe`, `Con errores` o `Sin revisar`, que se usa mientras el archivo tiene errores de sintaxis. La cabecera se lee con `scanIncludeHeader`, así que el panel sigue disponible aunque el resto del código no se pueda analizar. Empieza abierto si hay archivos o problemas; con bibliotecas solas queda la pastilla.

- **Agregar:** el Host ofrece las bibliotecas que faltan y la opción de elegir un archivo; con todas incluidas, pasa directo a los archivos. Para un archivo calcula la ruta relativa y rechaza duplicados y archivos de otra unidad. La inclusión se escribe al final de la cabecera. Una biblioteca también se puede agregar en un documento sin guardar.
- **Quitar:** retira la línea de la cabecera. Las llamadas que queden sin definición se informan como al editar el texto.
- **Abrir:** solo los archivos. El mismo panel pasa a mostrar el archivo incluido, que también se abre en el editor. La ruta de archivos permite volver. Si un archivo de la ruta deja de incluir al siguiente, los pasos afectados se ocultan hasta que la inclusión regrese.

Ambas ediciones usan el mismo camino que las demás: revisión comprobada, un solo `WorkspaceEdit` y Deshacer nativo. El diagrama de una selección no tiene cabecera, así que no ofrece el panel.

El formulario de llamadas propone primero las funciones propias, después las de archivos incluidos y al final las de las bibliotecas que ve el documento, también las que le llegan de otros archivos. Una función del programa oculta la de biblioteca con el mismo nombre. Con una función conocida muestra su firma desde que se completa el nombre; los avisos esperan a que se salga del campo. Si se escribe una función de una biblioteca que falta, el formulario indica cuál incluir; no impide aceptar el cambio.

Durante la reproducción, los pasos de otros archivos cuentan como `INCLUDED_FILE_STEP`: conservan resaltada la llamada desde la que se entró y la barra muestra «Ejecutando util.clrs». El código global de un archivo incluido no tiene una llamada que resaltar y sólo muestra el mensaje. El evento `start` de la traza lleva los nombres relativos de los archivos, y cada paso recibe el suyo en `sourceName`.

Al medir la cobertura desde el panel **Pruebas**, el diagrama muestra la del archivo que dibuja, también si es uno incluido.

## Contrato de recorrido visual

La traza del runtime es la evidencia de la ejecución real y no se reescribe
para satisfacer la presentación. Tanto la ejecución GUI como la normal por
terminal publican ubicaciones y transiciones estructurales reales, incluidas
la entrada y salida de cada marco de función. El Webview combina esa traza con
el AST/modelo vigente para derivar una **secuencia visual normalizada**. No
lee posiciones, geometría ni proximidad del SVG, y no inventa instrucciones
CLRS, eventos DAP, cobertura ni flechas.

Cada paso normalizado identifica la figura, el contexto de ejecución, el frame
cuando corresponde, el índice del evento real que lo originó y las conexiones
del modelo que llegan a él. Una figura alcanzada siempre ocupa un paso antes de
quedar visitada; no existe una segunda ruta que coloree terminales o conexiones
fuera de esa secuencia. La misma lista gobierna el contador, los controles
para recorrerla, la reproducción automática, el foco activo, las figuras
visitadas, las flechas recorridas y la animación del flujo.

La traza guarda los primeros 100 000 pasos de un programa y los primeros 10 000
de cada prueba (`ExecutionStepLimit`). El programa sigue, y `describeTraceLimit`
escribe bajo los controles cuánto se ve y cómo terminó lo demás. Entonces no se
completa el `Fin` global ni se señala ninguna figura como la que falló: eso
ocurrió después de los pasos guardados. Con 100 000 pasos, el diagrama tarda
alrededor de 1.5 s en cargarlos, usa unos 100 MB y avanza un paso en menos de
20 ms. En un programa de 9600 figuras, ordenar los pasos tarda cerca de 1 s,
porque cada uno se busca sólo entre las figuras de su línea. Lo que crece con la traza es `projectDiagramExecutionEdges`, que repasa
los pasos anteriores en cada movimiento: es lo primero que habría que mejorar
para subir más el límite.

Las reglas de pasos son:

- `Inicio` global existe exactamente una vez y es el primer paso de toda
  ejecución presentada. No se agrega otro `Inicio` al entrar en funciones.
- Proceso, entrada, salida y llamada son pasos lineales y continúan por su
  sucesor estructural.
- Una decisión `si` es un paso en cada evaluación. Sólo se recorre la rama
  tomada; la rama No sin `sino` alcanza la continuación exterior. La rama sólo
  llega a `Fin` cuando no hay sucesor alcanzable en el ámbito.
- La decisión de `mientras` es un paso en cada evaluación. Un resultado
  verdadero recorre `loop-entry`, el cuerpo y `loop-back`; un resultado falso
  sale a la continuación y no vuelve a visitar cuerpo ni decisión.
- `para` es una sola figura y cada visita, un solo paso. La primera inicializa y
  comprueba; tras el cuerpo, cada regreso por `loop-back` actualiza la variable
  y vuelve a comprobar. El runtime emite un evento para cada parte y la
  secuencia los reúne. La regla es idéntica para `hasta` y `bajahasta`, con o
  sin `paso`; al terminar alcanza la continuación o el `Fin` real del ámbito.
- Una estructura es un paso cuando el flujo pasa por ella. La traza no la menciona,
  porque declararla no ejecuta nada: lo agrega el modelo, como `Fin`.
- Declarar una función dentro de otra no es un paso: sólo lo es entrar en ella
  cuando se la llama.
- El terminal con la firma de una función es un paso de entrada en cada
  invocación. No es el mismo paso que la figura de llamada.
- `Retornar expresión` es un paso terminal real: finaliza inmediatamente el
  frame, omite toda figura posterior y todo regreso al ciclo envolvente, y no
  agrega un `Fin` sintético.
- El `Fin` de función es un paso cuando el frame termina naturalmente; el
  `Fin` global es el último paso de una ejecución correcta no truncada. Error,
  cancelación o truncamiento no completan un `Fin` que no haya sido alcanzado.

`Fin` representa el cierre de un ámbito, nunca el fin local de una rama o del
cuerpo de un ciclo. El generador sólo materializa el terminal del ámbito y
propaga la continuidad de ramas y bloques anidados. Una rama sin alternativa,
una salida falsa, una fusión o un cuerpo terminado conservan su sucesor
exterior; un `Retornar` explícito, en cambio, comunica que esa ruta no continúa.

`DiagramExecutionProjection` distingue la llamada automática global
`Principal()` del encabezado que comparte su ubicación: la llamada y la entrada
de función son pasos distintos. Por contexto mantiene una pila de frames con
`frameId`, `parentFrameId`, función y ámbito. La llamada conserva implícitamente
la posición alcanzada en el llamador; al procesar `Retornar` o la salida natural
se desapila el frame y el siguiente evento se proyecta directamente sobre su
continuación. Por ello llamadas anidadas, repetidas, recursivas o ejecutadas
dentro de expresiones, ramas y ciclos no vuelven a presentar la llamada ni la
declaración al regresar.

Las conexiones se resuelven exclusivamente por sus identidades y relaciones
del modelo (`sequence`, `branch`, `loop-entry`, `loop-back` y salida de ciclo).
Una ruta puede atravesar fusiones auxiliares sin convertirlas en pasos, pero
sólo incorpora las aristas realmente recorridas. Los saltos entre función y
llamador pertenecen a la secuencia sin crear una flecha inexistente entre
ámbitos. El estado visual es un plegado puro del prefijo elegido: el destino
es activo, los pasos anteriores son visitados y las transiciones entrantes son
recorridas. Rebobinar reconstruye ese plegado y no deja clases DOM acumuladas.

Durante el avance consecutivo de reproducción, `DiagramPlaybackAnimation` recorre esas trayectorias con un cometa que enciende cada flecha y, al llegar, [rodea de luz la figura](diagram-engine.md#reproducción). La secuencia completa dura 4200 ms en `0.1×`, 800 ms en `0.5×`, 480 ms en `1×` y 240 ms en `2×`; tanto el avance manual como el automático consultan la velocidad seleccionada. Es una decoración visual no bloqueante: no modifica la cadencia de los pasos, la traza ni la ejecución en vivo. Sus trazos transitorios no se incorporan al modelo, al minimapa ni a la instantánea exportable; se eliminan al terminar y se cancelan al rebobinar, cambiar de traza o regenerar el SVG. Con movimiento reducido se omiten esta animación y las de selección.

El diagrama de una ejecución normal puede reproducir la traza después de finalizar. Los inicios, retornos y `Fin` reciben el mismo brillo exterior de ejecución o error que procesos, entradas, salidas y decisiones. Esta representación permanece separada del estado DAP: cerrar o regenerar el Webview no debe alterar una sesión de depuración, y los pasos de un programa que se depura no llegan al diagrama. En un archivo de pruebas se reproduce [cada prueba por separado](diagram-engine.md#pruebas), también después de depurarla.

