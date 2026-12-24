# Diagramas de flujo

Para la migración de Mermaid a ELK.js y SVG nativo, consulta la
[auditoría y matriz de equivalencia funcional](diagram-renderer-equivalence.md).

Las llamadas GUI conservan las figuras derivadas de la sintaxis. La traza
transporta espera, reanudación y contexto de callbacks; la reproducción señala
los nodos existentes sin añadir figuras o flechas ajenas al programa.
Su contrato de flujo se comparte con [runtime GUI](../gui/runtime-pipeline.md)
y se verifica en el [corpus GUI](../gui/acceptance.md).

## Diagramas de flujo

El Extension Host construye el modelo estructural. El Webview selecciona el alcance visible y lo proyecta en una escena gráfica independiente del motor. El adaptador de Mermaid, activo en la extensión, traduce esa escena a su notación y monta el SVG. El adaptador nativo dibuja la misma escena con la distribución de ELK.js y sólo se incluye en la compilación de comparación. El Webview no recibe el texto fuente ni vuelve a ejecutar el parser.

`DiagramDocumentSession` enlaza cada panel con la URI, el `TextDocument` y, cuando corresponde, el alcance seleccionado que originó el diagrama. El enlace no depende de que el `TextEditor` original siga siendo la instancia visible: al mover el archivo o el Webview entre grupos o ventanas, la sesión adopta el editor visible del mismo documento. El panel conserva su contexto al ocultarse, responde a cada nueva señal `webview-ready` y se reutiliza al volver a ejecutar el comando sobre el mismo documento y alcance.

[`DiagramDocumentProjection`](../../src/diagram/document/DiagramDocumentProjection.js) reutiliza el AST y los diagnósticos del snapshot de `DocumentAnalysisService` para documentos completos. Una selección se analiza una vez por revisión y alcance: sus límites pueden no coincidir con un subárbol del archivo y no se ejecuta semántica aislada. El Host conserva sólo la captura vigente de cada sesión; reenviar el estado o mover el cursor no reconstruye el modelo. Si existe el AST, se muestra con sus diagnósticos semánticos. Ante un error sintáctico, el visor conserva el último modelo válido sin tratarlo como editable para esa revisión.

`DiagramDomInteraction` proyecta además los errores sintácticos y semánticos localizables sobre el SVG renderizado. La ubicación 1-based del diagnóstico se relaciona con el nodo más específico del modelo vigente y la figura recibe `clrs-diagram-diagnostic-error`, `aria-invalid` y el número de diagnósticos asociados. La presentación reutiliza el contorno rojo y el brillo exterior de un fallo de ejecución, pero conserva un estado independiente para que reproducir una traza, buscar, seleccionar o editar no borre el aviso. El resaltado se reconstruye después de cada render, cambio de alcance o actualización documental y se limpia al desaparecer el diagnóstico. Si una fuente sintácticamente inválida todavía no posee una figura segura en el último modelo válido, se mantiene el reporte textual y no se señala un nodo aproximado.

| Parte | Implementación |
|---|---|
| Controlador y panel | `DiagramCommandController`, `VSCodeDiagramHost` |
| Modelo de flujo | `src/diagram/model/`: visitantes, identidades, coordenadas y proyección del AST |
| Captura y transporte | `DiagramDocumentProjection`, `DiagramModelPacket`, `diagram-model` |
| Identidad editable | `DiagramEditableIdentity`, `DiagramContext` |
| Editor flotante | `DiagramNodeEditor`, `DiagramNodeEditorModel` |
| Inserción estructural | `DiagramInsertionEditor`, `DiagramInsertionEditorModel` |
| Creación de funciones | `DiagramFunctionEditor`, `DiagramFunctionEditorModel` |
| Esquema compartido de edición | `src/diagram/editing/DiagramEditSchema.js` |
| Transformación autoritativa | `DiagramSourceEditService`: intención, destinos AST, edición de texto y envolvente de funciones |
| Errores de edición | `DiagramEditingError` |
| Corpus de regresión | `test/diagram.editing.corpus.test.js`, `test/fixtures/diagram-editing-corpus.v1.json` |
| Estado | `DiagramModelStore` |
| Escena gráfica | [Contrato de escena](diagram-renderer-equivalence.md#8-bloque-4--escena-gráfica-independiente-del-motor): grupos, figuras, flechas, etiquetas e identidades antes de medir o distribuir |
| Medición de etiquetas | [Contrato tipográfico](diagram-renderer-equivalence.md#9-bloque-5--medición-tipográfica-y-dimensionamiento-de-etiquetas): dimensiones por ID, líneas y posición de la línea base, bajo demanda |
| Geometría de figuras | [Contrato geométrico](diagram-renderer-equivalence.md#10-bloque-6--geometría-y-dimensionamiento-de-figuras): tamaño, contorno, caja de texto y separadores en coordenadas locales de cada nodo |
| Puertos | [Anclajes de las conexiones](diagram-renderer-equivalence.md#11-bloque-7--puertos-y-puntos-de-conexión): origen y destino de cada flecha sobre los contornos de las figuras, en vertical y horizontal |
| Distribución | [Adaptador ELK.js](diagram-renderer-equivalence.md#12-bloque-8--distribución-con-elkjs): coordenadas y rutas bajo demanda en un [Web Worker cancelable](diagram-renderer-equivalence.md#13-bloque-9--distribución-en-web-worker). [Secuencias y condicionales](diagram-renderer-equivalence.md#14-bloque-10--flujos-lineales-y-condicionales) con ejes y carriles por rama; [ciclos y conexiones de retorno](diagram-renderer-equivalence.md#15-bloque-11--ciclos-y-conexiones-de-retorno) con regreso lateral por nivel. La vista y la exportación aún usan Mermaid. |
| Funciones y subprocesos | [Composición de ámbitos](diagram-renderer-equivalence.md#16-bloque-12--funciones-y-subprocesos): marcos independientes, títulos y firmas, agrupación en filas o columnas y geometría estable al aislar una función |
| Renderizado | [Sesión y contrato de renderizado](diagram-renderer-equivalence.md#7-bloque-3--frontera-de-renderizado-implantada), adaptador `MermaidRenderer` e índice `MermaidElements`. [Renderizador SVG nativo](diagram-renderer-equivalence.md#17-bloque-13--renderizador-svg-nativo): `NativeSvgRenderer` y `NativeSvgDrawing`, sólo con el modo de compilación `diagram-native` |
| Navegación | `DiagramViewport`, `DiagramNavigation`, `DiagramMinimap` |
| Sincronización | `Bridge`, `DiagramLocations`, `DiagramDomInteraction` |
| Trazas | Reductor de mensajes en `ExecutionTraceState`; secuencia visual pura en `src/diagram/execution/` |
| Animación de reproducción | `DiagramPlaybackAnimation` |
| Exportación | `SvgExporter`, `DiagramSvgStyler` |
| Temas | `ThemeManager` y `themes/presets/` |

Cada modelo generado asigna una identidad determinista e inmutable a sus nodos y conexiones. Para los nodos procedentes de código, el descriptor conserva la figura CLRS editable, el rango fuente, el ámbito, el bloque contenedor, la rama, el índice de sentencia y el tamaño directo del bloque cuando determina el impacto de una eliminación. Para las conexiones, conserva su relación de control (`sequence`, `branch`, `loop-entry`, `loop-back`, entre otras) y, cuando la operación es estructuralmente segura, el punto exacto de inserción dentro del bloque. Las fusiones continúan siendo auxiliares y sólo se materializan cuando al menos una rama puede proseguir: un bloque anidado cuyas rutas terminan en `retornar` propaga que no existe continuación y no deja un punto de cruce desconectado. El inicio de una función representa su declaración y el `Fin` sintético de una función representa un punto seguro donde puede materializarse posteriormente `retornar`.

`DiagramExpressionVisitor` traduce la estructura del AST a etiquetas legibles sin convertirla en otra sintaxis. Los operadores internos `&&` y `||` se proyectan como `y` y `o`, la negación como `no` y los literales lógicos conservan exactamente `VERDAD` y `FALSO`; los arreglos se proyectan recursivamente con sus corchetes, comas, llamadas y dimensiones. Así las condiciones y asignaciones visibles, junto con sus valores iniciales de edición, conservan la sintaxis CLRS mientras el AST y el documento permanecen intactos. Aceptar un editor sin cambiar un literal lógico vuelve a materializar el mismo literal válido. Si una asignación contiene un arreglo multilínea, `DiagramSourceEditService` reemplaza el rango completo de la sentencia al aceptar una edición, evitando dejar filas o cierres residuales.

`identity`, `location` y `synthetic` siguen siendo no enumerables en el modelo de dominio. `DiagramModelPacket` las incluye expresamente en el canal, comprueba las referencias del grafo y las restaura como no enumerables en la vista. El JSON histórico del modelo y la definición Mermaid no cambian. Cada conexión emite su `modelId` como identificador Mermaid para relacionar la flecha con su descriptor sin inferirlo por geometría.

`DiagramDomInteraction` proyecta esas identidades sobre el SVG ya renderizado. Las figuras editables y las conexiones que poseen un punto de inserción son operables mediante puntero, `Enter` o barra espaciadora; `Escape` y el fondo del lienzo limpian la selección. El estado seleccionado permanece en React por identidad, por lo que sobrevive a un nuevo render del tema sin almacenar nodos DOM obsoletos. Los elementos incorporan rol, orden de tabulación, estado `aria-pressed` y etiquetas descriptivas. La interacción detiene el inicio accidental del paneo, mientras CSS aumenta el contorno de la geometría Mermaid o el grosor de la flecha durante hover, foco y selección, respetando `prefers-reduced-motion`. Para que la punta acompañe al trazo sin colorear otras conexiones que Mermaid haga compartir, cada flecha recibe un clon aislado de su marcador; su punta conserva el color temático o el verde de ejecución y crece de forma sutil durante hover, foco o selección, y el marcador original se restaura al desmontar la interacción. El contorno rectangular nativo del grupo SVG se suprime para no superponer una caja ajena a la figura. Cada conexión incorpora además una copia SVG transparente situada detrás del trazo visible: ofrece una zona de selección de 18 px —24 px en dispositivos de puntero grueso— sin alterar la geometría, las puntas ni la exportación visual de Mermaid.

Seleccionar una conexión editable abre `DiagramInsertionEditor`. Antes de aceptar, el panel identifica el destino estructural como secuencia del bloque, rama Sí o rama No y como inicio, punto intermedio o final. Su paleta ofrece retorno, asignación, entrada, salida, decisión, `mientras`, ambos sentidos de `para` y llamada de subproceso; `retornar` se oculta cuando el punto no pertenece a una función. Los campos reutilizan las definiciones y valores iniciales del editor de nodos, por lo que la creación y la edición conservan la misma sintaxis y vocabulario visual. Mientras la solicitud está pendiente, la selección queda ligada a esa flecha y no puede sustituirse silenciosamente por otra entidad antes de recibir la respuesta correlacionada del Host.

La conexión `No` de una decisión sin alternativa conserva un punto de inserción sintético. Si el usuario inserta allí una figura, el servicio autoritativo verifica que el AST vigente todavía carezca de esa rama y crea de forma atómica `sino` junto con la instrucción o estructura inicial solicitada. Del mismo modo, el modelo `Inicio → Fin` de un documento completamente vacío expone el punto canónico `__main__/body`, permitiendo crear la primera sentencia sin inventar un AST paralelo en el Webview.

La creación de declaraciones no se representa como una figura insertable en una flecha. El botón **Crear subproceso** (icono `create-subprocess`) abre `DiagramFunctionEditor`, cuya acción principal se presenta como **Crear subproceso**; solicita un identificador y una lista opcional de parámetros y emite la operación `create-function`. Esta acción sólo está disponible cuando la sesión representa el documento completo: una selección parcial no posee autoridad suficiente para decidir el orden de declaraciones de nivel superior. El Host comprueba duplicados contra el AST vigente, inserta la función antes de `Principal`, genera `retornar 0` como contenido inicial válido y vuelve a analizar el programa antes de aplicar una única edición reversible.

Una figura seleccionada abre `DiagramNodeEditor` sobre el lienzo. El formulario es una proyección de un borrador producido por `DiagramNodeEditorModel`: no extrae datos de la etiqueta Mermaid, sino del descriptor `editor` que los visitantes construyen directamente desde el AST. Retorno, asignación, lectura, escritura, decisión, ciclo `mientras`, ambos sentidos de `para`, llamada de subproceso y declaración de función comparten el mismo contrato de formulario; cada tipo declara sus campos, obligatoriedad y valores iniciales equivalentes a los snippets del lenguaje. Las dos figuras de `para` (`for-to` y `for-downto`) tienen variable, inicialización, límite (rotulado «Hasta» o «Bajahasta») y un campo **Paso** opcional: vacío conserva el 1 implícito y un valor agrega la cláusula `paso`, que también aparece en la etiqueta (`Para i = 0 hasta n paso 2`). La expresión de una terminal de retorno es opcional: en un `Fin` sintético, aceptar el valor vacío cierra el formulario sin producir una edición, mientras que introducir una expresión materializa `retornar`. El terminal de inicio de cada función muestra únicamente su firma y permite editar identificador y parámetros. `DiagramEditorPresence` aplica a los editores de nodo, inserción y función una entrada breve de opacidad, desplazamiento y escala, y conserva el último formulario durante 130 ms para completar su salida antes de desmontarlo. El panel **Inclusiones** sale con la misma animación antes de dejar su lugar a la pastilla; ambos usan `useExitPresence`. La animación queda desactivada cuando el sistema solicita movimiento reducido.

La llamada `Principal()` del flujo global es una proyección sintética de la declaración de entrada y no una sentencia independiente del archivo. Su identidad abre **Subproceso · llamada** y conserva visibles el identificador y los argumentos derivados, pero el borrador se marca de sólo lectura: los campos permiten consultar y copiar sus valores, `Aceptar` permanece bloqueado y la figura tampoco puede eliminarse. La protección no depende únicamente de la interfaz; `DiagramNodeEditorModel` impide construir una intención de edición y `DiagramSourceEditService` rechaza una carga manipulada con `CLRS_DIAGRAM_EDIT_READ_ONLY`. De este modo, la llamada implícita nunca modifica el encabezado real ni materializa una segunda invocación que ejecutaría el programa dos veces. La declaración sí puede editarse o eliminarse desde el terminal de inicio de su subgraph; el Host retira su encabezado y cuerpo completos y la siguiente regeneración hace desaparecer automáticamente la llamada global. El Host valida que una actualización legítima conserve el número y el orden de declaraciones y que no introduzca identificadores de función duplicados; para una eliminación verifica que desaparezca exactamente la declaración seleccionada.

El editor conserva la acción `Ir` como navegación explícita al rango fuente, cierra con `Cancelar` o `Escape`, valida campos requeridos y representa `Aceptar`/`Eliminar` mediante intenciones inmutables y serializables (`update-node` y `delete-node`). Cada intención transporta identidad, figura, rango fuente y contexto estructural del bloque. React y Mermaid no son autoridad sobre el documento: el Webview sólo solicita una operación correlacionada y queda bloqueado mientras el Host responde.

`Eliminar` utiliza una confirmación en dos etapas. El formulario calcula únicamente la presentación del impacto —una instrucción, una rama alternativa, un bloque de control o una función completa— y explica que el cambio será una sola operación compatible con Deshacer de VS Code. La intención incluye esa confirmación, pero el Host no confía en ella: vuelve a obtener el tipo de impacto desde la identidad AST y rechaza cualquier discrepancia. `Escape` regresa del aviso al formulario sin modificar el código.

`DiagramSourceEditService` reutiliza la captura exacta del Host. Comprueba la revisión y la identidad de la figura o flecha visible; obtiene los rangos, ámbitos y ramas del AST del Host. Admite exclusivamente los campos de `DiagramEditSchema`, sin saltos de línea, caracteres nulos ni cargas excesivas. Sólo vuelve a analizar el texto candidato y verifica la envolvente de funciones que corresponde a la operación.

Una actualización sustituye únicamente la sentencia o encabezado correspondiente y conserva la indentación y el cuerpo de `si`, `mientras` y `para`. Una eliminación simple retira su línea completa; eliminar una estructura de control utiliza el rango completo del AST, incluidas sus ramas asociadas. Una rama `sino si` puede retirarse sin afectar el `si`, otras alternativas ni el `sino` posterior. Si se elimina la última sentencia directa de la rama `No`, el rango autoritativo incluye también su encabezado `sino`, evitando conservar un bloque alternativo vacío; mientras existan sentencias hermanas sólo se retira la seleccionada. Entre varias terminales explícitas de una función, únicamente la última terminal estructural queda protegida: los retornos anteriores pueden eliminarse como sentencias, pero el cierre siempre conserva un `Retornar` o un `Fin`. Vaciar la expresión del retorno final elimina la sentencia completa y proyecta un `Fin` sintético, editable y no eliminable; escribir una expresión en ese `Fin` materializa nuevamente una sentencia `retornar`. Cuando el retorno era la única instrucción raíz, un comentario canónico no ejecutable conserva el bloque de la declaración sin introducir un retorno sin expresión. El terminal de inicio sí puede eliminar una función mediante el rango completo de su declaración y cuerpo. Los demás cuerpos obligatorios de decisión o ciclo no pueden quedar vacíos y producen `CLRS_DIAGRAM_EDIT_EMPTY_BLOCK`.

Una inserción resuelve el `scopeId`, contenedor, rama e índice contra el AST nuevo, conserva el estilo de indentación y salto de línea del archivo y coloca la sentencia antes, entre o después de las instrucciones correctas. Las estructuras de control incluyen un cuerpo inicial válido que luego puede editarse desde su propia figura. El texto candidato se analiza antes de entregarse al adaptador de VS Code y también se comprueba que conserve la envolvente de funciones del documento. El flujo global admite llamadas a cualquier función declarada tanto al inicio como al final de su secuencia; si aún no contiene sentencias ejecutables, utiliza la primera declaración como ancla segura e inserta antes de ella. Regresiones específicas protegen los tres casos.

Las inserciones desde un diagrama de fragmento sólo se permiten cuando la selección comienza al inicio de una línea. Esta restricción evita separar accidentalmente la sangría que permanece fuera del alcance seleccionado; para cualquier selección parcial insegura, el Host solicita abrir el diagrama completo en lugar de inferir offsets.

`DiagramDocumentSession.applyEdits` vuelve a comprobar versión, origen de la selección y texto esperado antes de crear un solo `WorkspaceEdit`. Si el documento o el alcance ya no corresponden, no se modifica el archivo. Deshacer revierte toda la operación como una sola edición de VS Code.

El botón de guardado no depende del editor que tenga el foco. El Webview emite `save-document`, `DiagramCommandController` verifica que la solicitud pertenezca al panel vigente y `VSCodeDiagramHost` delega en `DiagramDocumentSession.save()`, que guarda exactamente el `TextDocument` enlazado al diagrama.

El corpus de edición visual reúne 31 requisitos trazables. Su recorrido integral aplica cambios a partir de identidades serializadas. El [corpus A–Q](../../test/diagram.execution.corpus.test.js) serializa y restaura el modelo antes de verificar nodos, aristas y pasos. Las [pruebas de proyección](../../test/diagram.projection.contract.test.js) cuentan los análisis de la revisión y del candidato; el Extension Host comprueba rangos, `VERDAD`/`FALSO`, Deshacer y rechazo de una revisión antigua.

El SVG exportado debe ser autónomo: no puede depender de `foreignObject`, estilos exclusivos del navegador ni el fondo general del Webview. Los fondos internos de subgraphs sí forman parte del diagrama.

`MermaidInitializer` utiliza un padding compacto de 8 px. Como Mermaid aplica ese espacio de manera diferente según la figura, las etiquetas compensan la geometría antes del layout: procesos, subprocesos, terminales, entrada/salida y preparaciones cortas parten de una altura común, que depende del tamaño de la fuente, mientras las etiquetas extensas conservan crecimiento natural y los conectores se anclan sobre la forma definitiva. El padding menor reduce el espacio interior de los rombos sin imponerles la altura rectangular; los puntos de fusión mantienen sus proporciones propias. El inicio de una función conserva una sola línea con su firma y los retornos explícitos usan la etiqueta única `Retornar expresión`, como las demás instrucciones; así la edición, la vista Mermaid y la exportación SVG comparten la misma geometría. La reserva horizontal también se serializa en texto SVG mediante espacios no separables invisibles, evitando que terminales breves como `Fin` colapsen hacia una forma casi circular tanto en la vista como en la exportación autónoma. `DiagramSvgStyler` completa las etiquetas `Sí`/`No` de las conexiones después del render: tanto el fondo SVG como su variante HTML reciben un relleno temático opaco, sin borde y con radio máximo para formar una cápsula compacta sin modificar la trayectoria de la flecha.

Las etiquetas usan la fuente del código: familia, tamaño y grosor vienen de las variables `--ui-code-font*` de `controls.css`, que toman las de `editor.fontFamily`, `editor.fontSize` y `editor.fontWeight`. La regla `svg[id^="diagram-"]` de `style.css` la aplica también al SVG provisional en el que Mermaid mide cada etiqueta, para que la figura se calcule con la misma tipografía con la que se muestra. Es necesaria porque la CSP descarta la hoja de estilos que Mermaid incrusta. Las alturas mínimas se expresan en `em` y un cambio de fuente vuelve a dibujar el diagrama. Los campos del editor de figuras usan las mismas variables.

La exportación SVG conserva ahora una instantánea del diagrama después del layout y del estilizado, pero antes de que `svg-pan-zoom` incorpore su viewport interactivo. `SvgExporter` reutiliza esa geometría exacta y sustituye cada `foreignObject` por texto y fondos SVG nativos: el archivo resultante mantiene tamaños, proporciones, conectores, colores, tipografía y etiquetas de rama próximos a la vista del editor, sigue siendo transparente y no depende de HTML ni de propiedades exclusivas del Webview. Los fondos nativos de las etiquetas de conexión serializan `rx` y `ry` a la mitad de su altura, junto con opacidad completa, por lo que las cápsulas también funcionan en visores SVG externos. Las etiquetas nativas neutralizan el trazo heredado de las clases de figura para que los glifos no reciban el contorno de los nodos. Además, la familia calculada en el editor se acompaña de alternativas monoespaciadas portables (`Consolas`, `Courier New` y `monospace`), evitando letras deformadas cuando un visor externo no dispone de la fuente preferida. El grosor de la fuente también se conserva. El texto SVG nativo no se reparte solo en líneas: `markWrappedLines` marca en la copia los saltos que hizo el navegador, sin tocar el diagrama en pantalla. Como Mermaid puede omitir el `viewBox` del elemento insertado, la captura lo deriva del `getBBox()` real con un margen estable antes de serializar; así la solicitud de exportación siempre entrega dimensiones autónomas válidas al Extension Host y permite abrir el diálogo de guardado.

La barra inferior separa dos operaciones. El botón de contorno `▷`, situado junto al estado, solicita **Ejecutar código CLRS**; el Webview envía `execute-document` y `DiagramCommandController` comprueba que el mensaje pertenezca al panel vigente antes de entregar su `DiagramDocumentSession` al mismo `CodeCommandController` utilizado por `CLRS.runCode`. De este modo se guarda y ejecuta exactamente el archivo enlazado aunque el foco esté en el Webview o éste se encuentre en otra ventana, sin depender de `activeTextEditor`, duplicar el runtime ni crear otra terminal. Los controles `|←`, `←`, `▶`, `→` y `→|` recorren después la traza recibida.

El diagrama se abre con el botón **Diagrama de flujo** de la barra superior del editor. La exportación SVG sólo está en la barra propia del diagramador, sin comando de VS Code: el botón de exportar aparece inmediatamente después de guardar y envía `request-export-svg`; el Host responde con `export-svg`, que atienden `Bridge` y `SvgExporter`. Un separador delimita estas dos operaciones frente a creación de funciones y navegación. Sus iconos salen del [banco de iconos](../development/change-guides.md#añadir-o-usar-un-icono) de la extensión.

Los menús, listas, campos y botones siguen el editor de configuración de VS Code: medidas, radios, tipografía y colores se definen una vez en `frontend/src/controls.css`, que comparte con el informe de complejidad, y siempre provienen del tema activo del editor. El tema elegido en la barra sólo cambia el lienzo. Las listas abiertas usan `appearance: base-select` para mostrar ese mismo estilo; donde el motor no lo admite queda la lista nativa.

**Centrar y ajustar el nodo activo** sincroniza primero las dimensiones de `svg-pan-zoom` con el tamaño vigente del Webview y después calcula el zoom y el desplazamiento del nodo. El enfoque permanece así correcto al redimensionar una ventana o un grupo de editores de VS Code y no depende de ejecutar previamente **Ajustar el flujo visible**.

Los brillos de hover, error e indicación de ubicación (`Ir`) interpolan su filtro durante 180 ms, sin retraso inicial y con el mismo desvanecido al retirarse. El filtro neutro y los colores directos evitan un salto de color al final de la interpolación. Seleccionar una figura mantiene el brillo de su contorno junto a las hormigas marchantes; seleccionar una flecha conserva brillo y grosor mientras siga abierto el editor de inserción. Las flechas visitadas usan el mismo verde que las figuras ejecutadas y también crecen de 3 a 6 px durante hover. La ejecución activa mantiene prioridad sobre la selección de una figura, sin modificar geometría, relleno ni texto.

### Inclusiones

El diagrama muestra sólo el archivo enlazado al panel, aunque el programa [incluya otros](../language/frontend.md#inclusión-de-archivos). `incluir` no tiene figura y las definiciones de otros archivos no se dibujan. Las llamadas a ellas son nodos normales y editables, porque pertenecen al archivo visible.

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

El formulario de llamadas propone primero las funciones propias, después las de archivos incluidos y al final las de las bibliotecas que ve el documento, también las que le llegan de otros archivos. Una función del programa oculta la de biblioteca con el mismo nombre. Si se escribe una función de una biblioteca que falta, el formulario indica cuál incluir; no impide aceptar el cambio.

Durante la reproducción, los pasos de otros archivos cuentan como `INCLUDED_FILE_STEP`: conservan resaltada la llamada desde la que se entró y la barra muestra «Ejecutando util.clrs». El código global de un archivo incluido no tiene una llamada que resaltar y sólo muestra el mensaje. El evento `start` de la traza lleva los nombres relativos de los archivos, y cada paso recibe el suyo en `sourceName`.

La cobertura que se proyecta sobre el diagrama corresponde sólo al archivo que se prueba.

### Contrato de recorrido visual

La traza del runtime es la evidencia de la ejecución real y no se reescribe
para satisfacer la presentación. Tanto la ejecución GUI como la normal por
terminal publican ubicaciones y transiciones estructurales reales, incluidas
la entrada y salida de cada marco de función. El Webview combina esa traza con
el AST/modelo vigente para derivar una **secuencia visual normalizada**. No
lee posiciones, geometría ni proximidad del SVG, y no inventa instrucciones
CLRS, eventos DAP, cobertura ni flechas Mermaid.

Cada paso normalizado identifica la figura, el contexto de ejecución, el frame
cuando corresponde, el índice del evento real que lo originó y las conexiones
del modelo que llegan a él. Una figura alcanzada siempre ocupa un paso antes de
quedar visitada; no existe una segunda ruta que coloree terminales o conexiones
fuera de esa secuencia. La misma lista gobierna el contador, `|←`, `←`, `→`,
`→|`, la reproducción automática, el foco activo, las figuras visitadas, las
flechas recorridas, el pulso y el destello de llegada.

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
- `para` separa Preparación y Decisión de bucle. La primera visita inicializa;
  tras el cuerpo, cada nueva visita a Preparación actualiza la variable y
  recorre `loop-back`, y cada Decisión evalúa si existe otra iteración. La
  regla es idéntica para `hasta` y `bajahasta`, con o sin `paso`; la rama falsa alcanza la
  continuación o el `Fin` real del ámbito.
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

Durante el avance consecutivo de reproducción, `DiagramPlaybackAnimation` recorre esas trayectorias y reserva los últimos 100 ms para el destello de llegada. La secuencia completa dura 650 ms en `0.5×`, 450 ms en `1×` y 250 ms en `2×`; tanto el avance manual como el automático consultan la velocidad seleccionada. Es una decoración visual no bloqueante: no modifica la cadencia de los pasos, la traza ni la ejecución en vivo. Sus trazos transitorios no se incorporan al modelo, al minimapa ni a la instantánea exportable; se eliminan al terminar y se cancelan al rebobinar, cambiar de traza o regenerar el SVG. Con movimiento reducido se omiten el pulso y las animaciones de selección.

El diagrama de una ejecución normal puede reproducir la traza después de finalizar. Las clases de estado se aplican al nodo Mermaid y la hoja visual contempla tanto figuras directas como la geometría anidada de sus terminales; por ello los inicios, retornos y `Fin` reciben el mismo brillo exterior de ejecución o error que procesos, entradas, salidas y decisiones. Esta representación permanece separada del estado DAP: cerrar o regenerar el Webview no debe alterar una sesión de depuración.

---

