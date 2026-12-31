# Pruebas del repositorio

Aquí se describen las pruebas del propio proyecto. Las que escriben los
usuarios, en archivos `.prueba.clrs`, se explican en
[la biblioteca de pruebas](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/testing-library.md).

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
| Conexión con CLRS SDK | `sdk.*`. Las del propio SDK están en Rust: [desarrollo del SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/development.md) |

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
| `memory-corpus.v1.json` | Programas completos con [memoria](../language/memory.md#programas-de-ejemplo), guardados en `memory/`, con lo que escriben y lo que cuesta cada función. `memory.acceptance.test.js` los pasa por la ejecución, el diagrama y la complejidad. |
| `requirements/ordenamiento/` | Un proyecto con [requisitos](../language/requirements.md) en tres archivos. `requirements.acceptance.test.js` exige la misma especificación desde cualquiera de ellos y la compara con `especificacion.md`. |
| `diagram-*-corpus.v1.*` | Recorridos paso a paso, rendimiento y programas de hasta 10 000 figuras del [diagramador](../visualization/diagram-engine.md). |
| `complexity-*` | [Catálogos y líneas base](../analysis/precision-contract.md) del analizador. |

## Pruebas dentro de VS Code

Activan la extensión de verdad: comandos, diagnósticos, panel Pruebas, DAP y
vistas. `.vscode-test.mjs` usa el VS Code instalado si lo encuentra, o descarga
la versión estable; `VSCODE_EXECUTABLE_PATH` elige otro. Cada ejecución copia sus
archivos a un espacio de trabajo temporal, con un perfil desechable. También necesitan
[CLRS SDK](../extension/sdk.md#comprobarlo).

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
| `test:webview:large` | [Programas de miles de figuras](../visualization/diagram-engine.md#sólo-se-monta-lo-que-se-ve). `--only <texto>` elige comprobaciones y `--verbose` muestra su duración. |

### Informes y mediciones

| Comando | Resultado |
|---|---|
| `npm run report:complexity-reference` | Tablero del catálogo de referencia. Con `-- --write-baseline` regenera la línea base. |
| `npm run report:complexity-variants` | Las variantes frente a sus originales, con la misma opción. |
| `npm run report:complexity-differential` | Programas aleatorios contra su ejecución: `-- --count 1000 --seed 1 --family ciclos\|recursion\|todas`. |
| `npm run bench:diagram` | [Rendimiento del diagramador](../visualization/diagram-performance.md). Con `-- --browser <ruta>` mide también el dibujo. |
| `node scripts/architecture/collect-baseline.mjs metrics` | [Mediciones de cada parte](../architecture/baseline-4.0.0.md#mediciones) y tamaños de los archivos publicados. |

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

---

El empaquetado se describe en [Build, VSIX y publicación](release.md).
