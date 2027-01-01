# Pruebas del repositorio

Aquí se describen las pruebas del propio proyecto. Las que escriben los
usuarios, en archivos `.prueba.clrs`, se explican en
[la biblioteca de pruebas](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/testing.md).

## Qué ejecutar

| Para | Comando |
|---|---|
| Comprobar un módulo mientras se trabaja en él | `node --test "test/diagram.*.test.js"` |
| Todas las pruebas unitarias | `npm run test:unit` |
| Las pruebas dentro de VS Code | `npm run test:extension` |
| Un espacio de trabajo restringido, dentro de VS Code | `npm run test:extension:trust` |
| Límites entre módulos y tipos de los contratos | `npm run check:architecture` |
| Estilo, variables sin usar y componentes sin importar | `npm run lint` |
| Contratos públicos y versiones sincronizadas | `npm run check:release-contracts` |
| Todo lo anterior y los builds, como antes de publicar | `npm run release:check` |

`npm run test:unit` ejecuta todos los archivos `test/*.test.js`, así que una
prueba nueva no necesita registrarse en ninguna lista. El comienzo del nombre
indica el módulo:

| Módulo | Archivos |
|---|---|
| Lenguaje y bibliotecas | `syntax.*`, `semantic.*`, `ast.*`, `library.*`, `source.*`, `include.*` |
| Editor | `language.*`, `editor.*` |
| Costo de la biblioteca gráfica | `gui.*` |
| Biblioteca de memoria | `memory.*` |
| Complejidad | `npm run test:complexity` |
| Diagramador | `diagram.*` |
| Depurador y pruebas de los usuarios | `debug.*`, `testing.*` |
| Requisitos | `requirements.*` |
| Conexión con CLRS SDK | `sdk.*`. Las del propio SDK están en Rust: [desarrollo del SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/internals/architecture.md) |

Casi todas leen o ejecutan programas con CLRS SDK. Usan el de la carpeta que diga `CLRS_SDK` o, si no,
el compilado en `clrs-sdk`, una carpeta que está junto a ésta o dentro de ella:

```powershell
cargo build --manifest-path ../clrs-sdk/Cargo.toml --package clrs --package testkit
```

`testkit` es el programa de las pruebas del SDK: ejecuta un programa sin terminal (`evaluate`) y cuenta los
pasos de una llamada (`measure`), que es contra lo que se comprueba el análisis de complejidad. Las ayudas que
lo usan están en `test/support/`. No hacen falta la red, un navegador ni una pantalla.

## Programas de ejemplo

Los casos que comparten varias pruebas están en `test/fixtures/`:

| Archivo | Contenido |
|---|---|
| `include-corpus.v1.json` | Programas de varios archivos, guardados en `include/`: diamantes, ciclos, duplicados, rutas no admitidas y choques de nombres. `include.corpus.test.js` los ejecuta y los lee. Un caso nuevo es una carpeta y su entrada en el JSON. |
| `memory-corpus.v1.json` | Programas completos con [memoria](#con-memoria), guardados en `memory/`, con lo que escriben y lo que cuesta cada función. `memory.acceptance.test.js` los pasa por la ejecución, el diagrama y la complejidad. |
| `requirements/ordenamiento/` | Un proyecto con [requisitos](../tools/requirements.md) en tres archivos. `requirements.acceptance.test.js` exige la misma especificación desde cualquiera de ellos y la compara con `especificacion.md`. |
| `diagram-*-corpus.v1.*` | Recorridos paso a paso, rendimiento y programas de hasta 10 000 figuras del [diagramador](../tools/diagram-engine.md). |
| `complexity-*` | [Catálogos y líneas base](../tools/complexity-validation.md) del analizador. |

### Con memoria

Son los que se escribirían con el libro delante, cada uno completo y sin dejar memoria sin liberar. Entre todos usan las 27
funciones y los 11 tipos:

| Programa | Qué enseña |
| --- | --- |
| [`pila`](../../test/fixtures/memory/pila.clrs), [`cola`](../../test/fixtures/memory/cola.clrs) | Un bloque que crece y otro que se usa en círculo, con métodos. |
| [`lista-doble`](../../test/fixtures/memory/lista-doble.clrs), [`arbol`](../../test/fixtures/memory/arbol.clrs) | Nodos enlazados en los dos sentidos: insertar, buscar, eliminar y liberarlo todo. |
| [`tabla-hash`](../../test/fixtures/memory/tabla-hash.clrs), [`grafo`](../../test/fixtures/memory/grafo.clrs) | Un bloque de punteros y otro de estructuras, con una lista en cada posición. |
| [`monticulo`](../../test/fixtures/memory/monticulo.clrs), [`rapido`](../../test/fixtures/memory/rapido.clrs) | Ordenar con índices y con punteros. |
| [`matriz`](../../test/fixtures/memory/matriz.clrs), [`texto`](../../test/fixtures/memory/texto.clrs) | Filas y columnas en un solo bloque, y las funciones que trabajan con varios elementos. |
| [`conjuntos`](../../test/fixtures/memory/conjuntos.clrs) | Punteros que llevan a elementos del mismo bloque. |
| [`registros`](../../test/fixtures/memory/registros.clrs), [`huecos`](../../test/fixtures/memory/huecos.clrs) | Dónde queda cada campo, y qué hace el gestor con lo que se libera. |
| [`lista-propiedad`](../../test/fixtures/memory/lista-propiedad.clrs), [`arbol-propiedad`](../../test/fixtures/memory/arbol-propiedad.clrs) | Lo mismo sin llamar a `Liberar`: transferir, prestar y clonar. |
| [`carpetas`](../../test/fixtures/memory/carpetas.clrs) | Dueños compartidos, y referencias débiles hacia arriba. |
| [`inventario`](../../test/fixtures/memory/inventario/) | La estructura en su archivo, un programa que lo incluye y sus pruebas. |

[`memory.acceptance`](../../test/memory.acceptance.test.js) los pasa por la extensión: escriben lo que deben, el diagrama los
reproduce sin saltos y se sabe lo que cuesta cada función que no depende de cuántos nodos hay.

## Pruebas dentro de VS Code

Activan la extensión de verdad: comandos, diagnósticos, panel Pruebas, DAP y
vistas. `.vscode-test.mjs` usa el VS Code instalado si lo encuentra, o descarga
la versión estable; `VSCODE_EXECUTABLE_PATH` elige otro. Cada ejecución copia sus
archivos a un espacio de trabajo temporal, con un perfil desechable. También necesitan
[CLRS SDK](../architecture/sdk.md#comprobarlo).

Las unitarias usan en su lugar `test/support/EditorDouble.js`, que imita lo que se vio en
VS Code: por ejemplo, que `document.save()` cierra el editor de un programa nuevo. Si una
prueba necesita otro comportamiento del editor, primero hay que comprobar cómo es de verdad.

## Ensayos opcionales

Se piden expresamente porque necesitan un navegador o varios minutos.
Ninguno forma parte de `release:check`.

### Vistas en un navegador

Reciben la ruta de Edge o Chromium y usan las vistas ya compiladas:

```powershell
npm run build:webview
npm run test:webview:navigation -- "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
```

| Comando | Qué comprueba |
|---|---|
| `test:webview:chromium` | Medidas de texto, distribución de cada ámbito, zonas de clic, exportación y cambio de tema en seis configuraciones. |
| `test:webview:report` | El informe con su controlador: fórmulas, curvas, colores del tema, navegación, archivos incluidos y PDF, sin que la CSP bloquee nada. |
| `test:webview:requirements` | La ventana de requisitos con su controlador: lista, teclado, búsqueda, enlaces, cambios en el código, PDF y Markdown, en paneles anchos y estrechos. |
| `test:webview:editing` | Selecciona, edita, inserta y elimina con ratón y teclado, también estructuras y sus métodos. El código debe ser idéntico al del servicio de edición. |
| `test:webview:navigation` | Ajusta, centra, busca, arrastra, redimensiona y usa el minimapa sin redibujar. |
| `test:webview:playback` | Reproduce la traza de un programa real y mide la animación y la cadencia. |
| `test:webview:tests` | Ejecuta pruebas reales y las recorre desde la lista de la barra, también en paneles estrechos. |
| `test:webview:integration` | Diagnósticos, cobertura, cursor, fragmentos y archivos incluidos. |
| `test:webview:export` | Exporta el SVG, lo valida como el Host y lo compara con el lienzo. |
| `test:webview:incremental` | Cuenta los elementos que crea, retira o mueve cada operación, y que editar no acumule memoria. |
| `test:webview:large` | [Programas de miles de figuras](../tools/diagram-engine.md#sólo-se-monta-lo-que-se-ve). `--only <texto>` elige comprobaciones y `--verbose` muestra su duración. |

### Informes y mediciones

| Comando | Resultado |
|---|---|
| `npm run report:complexity-reference` | Tablero del catálogo de referencia. Con `-- --write-baseline` regenera la línea base. |
| `npm run report:complexity-variants` | Las variantes frente a sus originales, con la misma opción. |
| `npm run report:complexity-differential` | Programas aleatorios contra su ejecución: `-- --count 1000 --seed 1 --family ciclos\|recursion\|extremos\|biblioteca\|memoria\|todas`. |
| `npm run report:complexity-validation` | Todo lo anterior junto: [la campaña completa](../tools/complexity-validation.md#la-campaña-completa). |
| `npm run bench:diagram` | [Rendimiento del diagramador](../tools/diagram-performance.md). Con `-- --browser <ruta>` mide también el dibujo. |
| `node scripts/architecture/collect-baseline.mjs metrics` | [Mediciones de cada parte](../architecture/contracts.md#mediciones) y tamaños de los archivos publicados. |

## Integración continua

`.github/workflows/integral-corpus.yml` se ejecuta en cada envío:

- Un trabajo comprueba lo que no depende del sistema: contratos, arquitectura,
  tipos y estilo.
- Los demás compilan CLRS SDK y ejecutan las pruebas en Windows y en Linux. Usan siempre el
  commit del SDK que dice `CLRS_SDK_REF`, así que un cambio de allí no rompe nada sin avisar.
  Después crean el VSIX, lo instalan en un perfil limpio y lo conservan.

Cada comprobación es un paso y se ejecuta aunque falle otra, para que un aviso de
contratos no oculte el resultado de las pruebas. `test/project.automation.test.js`
exige que la integración continua y `release:check` comprueben lo mismo.
