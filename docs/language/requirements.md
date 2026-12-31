# Requisitos en comentarios

Un programa puede declarar sus requisitos en comentarios de bloque y enlazar
con ellos el código que los cumple o los comprueba. Este documento es la
autoridad de la sintaxis, del modelo que se obtiene y de sus avisos.

La guía para usarlo está en el [README](../../README.md#especificacion-requisitos).
El [proyecto de ejemplo](../../test/fixtures/requirements/ordenamiento/) tiene
varios archivos y su especificación en Markdown; `requirements.acceptance.test.js`
lo recorre entero y comprueba también los ejemplos y las etiquetas de la guía.

## Sintaxis

```text
/*
#id RF-001
#requisito Ordenar una secuencia
#descripcion
    El programa debe ordenar los enteros del arreglo
    de menor a mayor, conservando sus repeticiones.

#titulo Gestión
#cabecera Atributo:Valor
    #version 1.0
    #prioridad Alta

#titulo Material de apoyo
    #extra Ejercicios:
        - Ordenar en orden inverso.
        - Repetir con valores negativos.
*/
```

| Marca | Significado |
|---|---|
| `#etiqueta valor` | Encabezado de la ficha o fila de una tabla. |
| `#titulo Nombre` | Una tabla con ese título. |
| `#cabecera Uno:Dos` | Los nombres de las dos columnas, en la línea que sigue al título y a su misma altura; también se admite con más sangría. Es opcional; sin ella son `Atributo` y `Valor`. |
| `#extra Nombre:valor` | Fila con un atributo propio. El valor puede seguir o ir entero debajo. |
| `#verifica RF-001:Aprobada` | Enlace con un resultado. |
| `- elemento` | Elemento de una lista dentro de un valor. |

Todo empieza con `#` y una palabra reservada, y los dos puntos separan dos
partes. Los espacios que los rodean no cuentan.

### Qué comentarios se leen

| El comentario contiene | Se interpreta como |
|---|---|
| `#id` o `#requisito` | Un requisito. `#id`, `#requisito` y `#descripcion` son obligatorias. |
| `#proyecto Título` | El proyecto. |
| `#implementa ID` o `#verifica ID` | Enlaces del código que sigue. El comentario puede llevar más texto, como la documentación de la función. |
| Nada de lo anterior | Un comentario ordinario. Sólo se avisa si una etiqueta se parece mucho a una de éstas. |

Sólo cuentan los comentarios de bloque cerrados. Un `//` que empieza con una
de esas etiquetas produce un aviso.

`@` no es un símbolo de los requisitos: queda para las pruebas. Una etiqueta de
requisito escrita con él, como `@id`, no se lee y produce un aviso. `#` seguido de
un número, como `#1`, es texto.

### Sangría

Una marca abarca su línea y todas las que tienen **más sangría** debajo; se
cierra en la primera línea con la misma o menos. No hay marca de cierre.

- La sangría se mide en columnas del archivo, con tabulaciones de cuatro, como
  la del código.
- El contenido escrito junto a `/*` está a la altura del comentario; una
  etiqueta seguida de otra marca está al nivel de ésta.
- Dentro de una fila todo es texto, también `#`. Si una línea empieza con una
  etiqueta conocida se avisa, porque suele ser un error.

### Contenido

- **Etiquetas:** en minúsculas y sin acentos. `RequirementLabels.js` es la
  lista única, con el nombre que muestra la ficha.
- **Títulos:** los decide quien escribe. No hay ninguno predeterminado: el
  texto que sigue a `#titulo` se muestra tal cual, y el
  autocompletado sólo propone algunos (`SUGGESTED_SECTIONS`).
- **Otros nombres libres:** los de `#cabecera` y `#extra` admiten acentos y
  espacios, y se muestran con mayúscula inicial. No pueden llevar dos puntos; el
  valor de `#extra`, sí.
- **Párrafos y listas:** las líneas seguidas forman un párrafo; una línea en
  blanco lo separa del siguiente. Un elemento de lista continúa en las líneas
  con más sangría que su guion. Las listas tienen un solo nivel.
- **Filas sin sección:** forman una tabla general, que va primero.
- **Filas y secciones vacías:** se omiten sin aviso, para poder partir de una
  plantilla. La excepción es `#extra Nombre`, porque pudieron
  faltar los dos puntos.
- **Repeticiones:** sólo `#criterio` y `#extra` se repiten en un requisito.
- **Criterios:** se numeran `CA-01`, `CA-02`… en el orden de la ficha, desde
  uno en cada requisito.
- **Identificadores:** `RF-` (funcional) o `RNF-` (no funcional) y tres
  dígitos. `#dependencias` admite una nota junto a cada identificador.
- **Resultado de una prueba:** lo que sigue a los dos puntos en
  `#verifica RF-001:Aprobada`. Es texto libre, se muestra como se escribe y lo
  declara el usuario: nada lo comprueba, lo guarda ni lo cambia. `Aprobada` y
  `Fallida`, las dos que se sugieren, llevan color.

## Lector

`readRequirementComments(sourceCode)` (`RequirementCommentReader.js`) devuelve
`{ requirements, projects, links, warnings, marks }`, inmutable. Lee el texto con
`findCommentRanges`, sin analizar el programa: funciona aunque el archivo tenga
errores. No resuelve nada entre comentarios: eso corresponde al
[proyecto](#proyecto).

| Archivo | Responsabilidad |
|---|---|
| `../language/CommentLines.js` | Líneas del comentario con su sangría y posición. |
| `RequirementLabels.js` | Etiquetas, con su ayuda y sus valores habituales, e identificadores. |
| `RequirementCommentReader.js` | Marcas, tablas y valores. |
| `RequirementWarnings.js` | Códigos y mensajes. |
| `RequirementProjectLoader.js` | Qué archivos forman el proyecto. |
| `RequirementProject.js` | Orden, identificadores repetidos y enlaces. |
| `LinkTargets.js` | Código al que apunta un enlace. De qué función es lo dice [CLRS SDK](../extension/sdk.md#los-diagramas-los-informes-y-los-requisitos). |
| `RequirementSource.js` | Archivo ya leído, y su caché mientras no cambie el texto. |
| `RequirementProjectService.js` | Entrada del Extension Host: proyectos con caché compartida. |
| `RequirementTokens.js` | Colores de las marcas. |
| `RequirementCompletionContext.js` | Qué se está escribiendo en una posición. |
| `RequirementIntelligenceService.js` | Autocompletado, ayuda y navegación. |
| `RequirementSpecification.js` | El proyecto listo para presentarse. |
| `SpecificationText.js` | Textos comunes de la ventana y las exportaciones; el navegador los toma de `src/api/shared/requirements.js`. |
| `RequirementFilters.js` | Qué requisitos cumplen los filtros, qué valores se ofrecen y cómo se describe una selección. |
| `SpecificationMarkdown.js` | Exportación a Markdown. |

Un valor es una lista de bloques `{ kind: "paragraph", text }` o
`{ kind: "list", items }`. Las ubicaciones siguen la convención del AST: líneas
y columnas desde 1, con `endColumn` en el último carácter.

Lo que tiene un error se omite, pero siempre con un aviso, y el resto del
requisito se conserva. Si el identificador no es válido, `id` es `null` e
`idText` guarda lo escrito.

## Proyecto

`loadRequirementProject({ sourceCode, documentName, sourcePath, resolver })`
carga el proyecto de un documento. Es asíncrono e inmutable, y su resultado se
puede enviar a una Webview.

### Qué archivos lo forman

- **Con `#proyecto`:** la raíz es la carpeta más cercana hacia arriba, desde la
  del documento, que tiene un `.clrs` con `#proyecto`. Entran todos los `.clrs`
  de esa carpeta y de sus subcarpetas, los incluya el programa o no. Se omiten
  las subcarpetas con su propio `#proyecto`, `node_modules`, las que empiezan
  con punto y los enlaces simbólicos.
- **Sin `#proyecto`:** el documento y los archivos que incluye, también a
  través de otros. El título es el nombre del documento.
- **Sin guardar:** sólo el documento, con el título de su `#proyecto` si lo
  tiene.

Los archivos se leen con el [`SourceResolver`](frontend.md#inclusión-de-archivos)
del enlazador, cuyo método `listDirectory` recorre las carpetas. `readIfChanged`
los lee sin detener la extensión, y del disco sólo los que cambiaron desde la carga
anterior, por su fecha y su tamaño. En el editor, los documentos abiertos se leen de su
buffer.

Se recorren hasta 5000 carpetas, por niveles; si hay más, `isPartial` es
verdadero. `unreadable` nombra los archivos que no se pudieron leer.

### Qué resuelve

- **Orden:** primero los `RF`, después los `RNF`, por número; al final, los que
  no tienen un identificador válido.
- **Enlaces:** cada requisito recibe `implementations` y `verifications`, con
  el archivo, la función y la línea de código. El destino es la primera línea
  de código que sigue al comentario, sin contar comentarios, líneas vacías ni
  `incluir`. `functionName` es la función que se declara ahí o la que contiene
  esa línea.
- **Dependencias:** `exists` indica si el requisito está en el proyecto.
- **Repetidos:** todas las declaraciones se conservan, con un aviso en cada
  una, y todas reciben los enlaces de ese identificador.
- **Dos `#proyecto` en la raíz:** `conflicts` los enumera, hay un error en cada
  uno y `requirements` queda vacío, porque no se sabe de cuál es cada requisito.

`warnings` reúne los avisos de todos los archivos. Sus ubicaciones llevan
`sourceId`, y `related` señala la otra declaración cuando la hay.

[`requirements.contrast`](../../test/requirements.contrast.test.js) escribe requisitos al azar con
cualquier formato y exige leer lo mismo que se escribió, y que aceptar cualquier
sugerencia del editor no los estropee. `CLRS_REQUIREMENT_SEED` explora otros.
[`test:webview:requirements`](../development/testing.md#vistas-en-un-navegador) recorre la ventana en un
navegador.

## Editor

[`RequirementChangeMonitor`](../../extension/adapters/RequirementChangeMonitor.js)
avisa de todo lo que puede cambiar un proyecto, a los avisos y a la ventana: la
edición, el guardado y el cierre de documentos, los `.clrs` del espacio de
trabajo que cambian en el disco y lo que se mueve o borra desde VS Code. Al
volver a VS Code también avisa, porque no vigila las carpetas movidas desde otro
programa ni lo que está fuera del espacio de trabajo.

La capacidad [createRequirementsCapability](../../extension/composition/createRequirementsCapability.js)
crea el servicio y publica los avisos. Entra al núcleo por
`src/api/host/requirements.js`.

### Colores

`marks` contiene sólo lo que el lector reconoce. `getRequirementTokens` lo
convierte en tokens semánticos y `LanguageFeatures` los une a los del
código, que da [CLRS SDK](../extension/sdk.md#las-ayudas-del-editor). Se usan tipos estándar de VS Code, a los que cualquier tema da color:

| Marca | Tipo |
|---|---|
| `#etiqueta` | `keyword` |
| El texto de `#titulo` | `class` |
| `:` y `-` | `operator` |
| Los nombres de `#cabecera` y `#extra` | `property` |
| Identificadores válidos | `enumMember` |
| Resultado de `#verifica` | `string` |

El texto libre, los comentarios ordinarios y las etiquetas que no se reconocen
conservan el color de comentario. Una gramática TextMate no puede distinguirlos,
porque depende del comentario completo.

### Avisos en el panel Problemas

`CLRSRequirementDiagnosticsProvider` tiene su propia colección, aparte de los
diagnósticos del programa, y actualiza a la vez todos los documentos abiertos:
un cambio en uno puede resolver un aviso en otro. Espera lo mismo que los demás
diagnósticos.

- Un documento sin comentarios de requisitos no carga ningún proyecto.
- Con `#proyecto`, una sola carga sirve a todos los documentos abiertos que
  pertenecen a él. Sólo se vuelve a leer lo que cambió.
- Se ignoran los documentos que no están en el disco ni son nuevos, como la
  versión de Git de una comparación.

### Ayuda al escribir

`CLRSRequirementIntelligenceProvider` adapta `RequirementIntelligenceService`.
Responde a `#`, `:`, `-` y al espacio, porque VS Code no sugiere por sí
solo dentro de un comentario.

| Se escribe | Se ofrece |
|---|---|
| `#` en un comentario nuevo | `#id`, que escribe las tres etiquetas obligatorias, `#proyecto`, `#implementa` y `#verifica`. |
| `#` en un requisito | Las etiquetas que faltan, `#titulo` y, debajo de un título sin filas, `#cabecera`. Bajo un título no se ofrecen las del encabezado. |
| El valor de `#titulo` | Títulos sugeridos que aún no están. |
| El valor de `#estado`, `#prioridad`, `#riesgo`, `#dificultad` o `#metodo` | Valores habituales. Se admite cualquier otro. |
| El valor de `#id` | El siguiente número libre de cada tipo en el proyecto. |
| El valor de `#implementa`, `#verifica` o `#dependencias` | Los requisitos del proyecto que aún no se nombran. |
| Lo que sigue a `#verifica RF-001:` | `Aprobada` y `Fallida`. |

- Un comentario sin cerrar cuenta hasta la línea del cursor.
- Si la marca quedaría como texto de otra por su sangría, al aceptarla se coloca
  en su nivel (`reindent`).
- Una línea en blanco sólo ofrece algo si se pide con `Ctrl+Espacio`.
- Después de una etiqueta con valores se escribe el espacio con el comando
  `type`: así responde sólo este proveedor. `triggerSuggest` mostraría también
  los fragmentos de código.

Al pasar el cursor, una etiqueta muestra su ayuda y un identificador, el resumen
de su requisito. `Ctrl` + clic en un identificador abre su declaración, y
**Buscar todas las referencias** muestra las dependencias y los enlaces.

Los fragmentos `requisito`, `requisitocompleto`, `proyecto`, `implementa` y
`verifica` escriben el comentario entero desde el código.

### Enter

Las reglas de `language-configuration.json` conservan la sangría interior
después de ` * ` y entran un nivel tras `#titulo`, `#cabecera`, `#extra Nombre` y las
etiquetas cuyo valor suele ir debajo. En ese archivo la acción se llama
`indent`; `indentAction`, el nombre de la API, se ignora sin avisar.

## Ventana

`CLRS.showRequirements` abre una sola ventana con el proyecto del documento
activo. A la izquierda, un buscador y los requisitos con su archivo, como las
funciones del informe de complejidad. A la derecha, un documento con todas las
fichas. La lista marca la que se está leyendo.

La pestaña se titula «Especificación de requisitos - `<archivo>`», con el archivo
desde el que se busca el proyecto: el último en que se pidió la ventana.

| Pieza | Responsabilidad |
|---|---|
| `RequirementSpecification.js` | Convierte el proyecto en textos y datos simples, y aparta las ubicaciones. |
| [`RequirementsController`](../../extension/controllers/RequirementsController.js) | Una ventana, su documento y sus publicaciones. |
| [`VSCodeRequirementsHost`](../../extension/adapters/VSCodeRequirementsHost.js) | Panel nativo y apertura de archivos en el editor. |
| `frontend/src/requirements/` | Vista React: filtros, fichas y avisos. El panel lateral y la disposición son los del informe de complejidad: `DocumentSidebar` y `document-view.css`. |

La vista no conoce rutas: cada destino es un número, su posición en la lista de
ubicaciones que conserva el controlador. **Ir** abre la línea de `#id`; los
enlaces de «Código relacionado», la función que lleva `#implementa` o
`#verifica`. Una petición sobre una publicación anterior no hace nada, porque
sus números ya no valen.

La ventana muestra también los avisos de todo el proyecto, incluidos los de
archivos que no están abiertos.

### Búsqueda y filtros

El buscador está siempre a la vista. Debajo, **Filtros** está plegado y sin nada
elegido al abrir la ventana. Con filtros, el encabezado dice cuántos criterios
hay y cuántos requisitos quedan, y **Limpiar** los quita sin borrar la búsqueda.

| Criterio | Valores |
|---|---|
| Búsqueda | Todas las palabras escritas, en cualquier orden, en el identificador, el nombre o la descripción. |
| Tipo | «Funcional» y «No funcional». |
| Cobertura | «Sin implementar» y «Sin verificar»: no hay código con `#implementa` o con `#verifica`. |
| Estado, Prioridad | Los escritos en `#estado` y `#prioridad`, en cualquier tabla. |
| Archivo | Los que declaran requisitos. |

- Basta un valor de cada criterio, y se cumplen todos los criterios. No se
  distinguen mayúsculas ni acentos.
- Un criterio que no separa nada no se ofrece; la cobertura, siempre. El número
  de cada valor cuenta todo el proyecto.
- Un valor elegido que desaparece del código sigue en la lista, para quitarlo.
- Al filtrar, y al quitar los filtros, se conserva la ficha que se leía; si queda
  oculta, se vuelve al principio. Ir a una dependencia oculta quita la búsqueda y los filtros.
- No se guardan. La vista los conserva mientras está abierta y los descarta si
  cambia el número `project` de la publicación, que identifica al proyecto.
- Los avisos son de todo el proyecto y no se filtran.

`filterSpecification` es la única regla: la usan la ventana, el PDF y el
Markdown. Los dos botones envían los filtros con su petición, y el Host los
devuelve a la vista con la del PDF.

### Actualización

El controlador recarga el proyecto 300 ms después del último cambio y sólo
publica si cambió algo de lo que se muestra. La vista conserva la posición y la
ficha que se leía.

La sesión guarda la URI del documento, no el documento: si se cierra, su archivo
se lee del disco, y si se mueve en VS Code, la sesión lo sigue. Si se borra pero
queda su proyecto, se muestra el proyecto. Un documento sin guardar que se cierra
continúa en el archivo activo si tiene el mismo texto, que es lo que ocurre al
guardarlo por primera vez.

| Estado | Lo que muestra |
|---|---|
| Sin requisitos | Cómo declarar uno y, sin `#proyecto`, qué archivos se revisaron. |
| Dos `#proyecto` en la raíz | Sólo ese error, con los dos lugares. |
| `closed` | El documento se cerró sin guardarse. |
| `unreadable` | No se pudo leer su archivo ni queda su proyecto. |

Los dos últimos usan la [pantalla de error común](../webviews/frontend.md#pantallas-de-carga-y-de-error).

### Ancho y teclado

Un botón oculta y muestra el panel, como en el informe de complejidad. Con menos de 560 px el panel va encima del documento y ocupa como mucho la mitad del alto.

La lista es una sola parada del tabulador. Dentro, las flechas, `Inicio` y `Fin`
cambian de requisito y `Entrar` lleva el foco a su ficha. En el buscador, `Flecha
abajo` o `Entrar` pasan al resultado y `Escape` lo vacía.

## Exportación a PDF

El botón **PDF** exporta los requisitos que muestra la ventana, con el formato del informe
de complejidad. Usa la [base común](../webviews/frontend.md#exportación-del-informe-en-pdf)
y el mismo recorrido: la vista genera el archivo, el Host lo comprueba y lo
guarda. Se propone la carpeta raíz del proyecto y el nombre `<título>-requisitos.pdf`.

Si la [búsqueda o los filtros](#búsqueda-y-filtros) ocultan alguno, el archivo lo indica: el nombre termina
en `-requisitos-filtrados`, y la portada lleva «4 de 12» y los filtros. Unos
filtros que no ocultan nada producen el archivo completo, sin marcas. Sin
resultados no se puede exportar.

`frontend/src/requirements/pdf/SpecificationPdf.js` aporta el contenido:

| Nivel | Estilo |
|---|---|
| Proyecto | «ESPECIFICACIÓN DE REQUISITOS» y el título, con un recuadro de datos. |
| Requisito | Recuadro propio con su tipo, su identificador, su nombre y su archivo. |
| `#titulo` | Apartado numerado, como «Notación asintótica». La numeración empieza en cada requisito. |

- Las filas sin título van en una tabla general, y los enlaces con el código,
  en «Código relacionado», con la función y su archivo pero sin la línea, que
  cambia al editar. El resultado de una prueba va después; `Aprobada`, en
  verde, y `Fallida`, en rojo.
- Los identificadores de `#dependencias` son enlaces al recuadro de su requisito,
  también en otra página. El que no está en el documento, porque no existe o por
  los filtros, queda como texto.
- Una tabla que no cabe continúa en la página siguiente y repite sus
  encabezados. Una fila de hasta 200 puntos no se reparte.
- Los avisos del proyecto no se exportan. Sin requisitos, o con dos `#proyecto`,
  no hay botón.

## Exportación a Markdown

El botón **MD** guarda la especificación como texto, para editarla, convertirla o
entregarla a otra herramienta. `createSpecificationMarkdown` lo escribe en la
extensión, sin pasar por la vista; el permiso, la carpeta y el nombre son los del
PDF.

| Contenido | Markdown |
|---|---|
| Proyecto, requisito y sección | Títulos de nivel 1, 2 y 3 |
| Descripción | Párrafos y listas |
| Filas | Tablas, con los elementos de una lista separados por `<br>`, porque una celda no admite listas |
| Enlaces con el código | Sección «Código relacionado», sin la línea y con el resultado de cada prueba, si lo tiene |

No lleva índice, fecha, totales ni avisos; sólo una selección filtrada añade una
línea bajo el título con lo que contiene. El texto se lee como se escribió: se
escapan sólo los signos que Markdown interpretaría en ese lugar, como `*A` o
`Pila<T>`, y se dejan los demás, como `n_max`, `a * b` o `[3, 1]`. El código
entre acentos graves y los enlaces con una dirección reconocible se respetan.

## Avisos

Salvo `PROJECT_CONFLICT`, que es un error, son advertencias. Ninguno impide
analizar, ejecutar ni exportar el programa. Todos los códigos empiezan con
`CLRS_REQUIREMENT_`.

| Código | Situación |
|---|---|
| `UNKNOWN_LABEL`, `UNNAMED_LABEL` | La etiqueta no existe o falta su nombre. |
| `WRONG_SYMBOL` | Una etiqueta de requisito escrita con `@`. En un comentario ordinario se avisa sólo de la primera. |
| `LABEL_COLON` | Dos puntos después de una etiqueta. |
| `MISSING_LABEL`, `EMPTY_LABEL` | Falta una etiqueta obligatoria o su contenido. |
| `REPEATED_LABEL`, `SECOND_ID` | Etiqueta repetida o segundo requisito en el comentario. |
| `INVALID_ID` | El identificador no tiene la forma indicada. |
| `RESULT_COLON`, `RESULT_IN_IMPLEMENTATION` | Hay un texto tras el identificador sin dos puntos, o un resultado en `#implementa`. |
| `SECOND_LINK` | Dos identificadores en una misma etiqueta de enlace. |
| `UNNAMED_EXTRA`, `EMPTY_EXTRA` | A `#extra` le falta el nombre o el valor. |
| `UNNAMED_SECTION`, `NESTED_SECTION` | Sección sin título o dentro de otra. |
| `INVALID_COLUMNS`, `MISPLACED_COLUMNS` | `#cabecera` no lleva dos nombres o no va entre el título y sus filas. |
| `HEADER_IN_SECTION` | `#id`, `#requisito` o `#descripcion` dentro de una sección. |
| `INDENTED_MARK`, `LOOSE_TEXT` | La sangría convierte una marca en texto, o deja un texto fuera de su etiqueta. |
| `SEPARATE_COMMENT`, `ONLY_IN_REQUIREMENT` | Etiqueta en un tipo de comentario que no le corresponde. |
| `LINE_COMMENT` | Etiqueta en un comentario `//`. |
| `PROJECT_CONFLICT` | Hay más de un `#proyecto` en la carpeta raíz. |
| `DUPLICATE_ID` | El identificador se declara más de una vez en el proyecto. |
| `UNKNOWN_ID` | Un enlace o una dependencia nombra un requisito que no está. |
| `LINK_WITHOUT_CODE` | No hay código después de `#implementa` o `#verifica`. |
