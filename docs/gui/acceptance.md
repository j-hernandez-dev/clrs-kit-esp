# Aceptación de la biblioteca GUI

Este documento dice qué se comprueba de `clrs.lib.gui` 3.0.0, cómo repetirlo y
en qué plataformas se ha hecho. El contrato es el
[catálogo de la API](api-catalog.md) y las decisiones están en
[library-3.0.md](library-3.0.md). Una combinación que no se ha ejecutado queda
**pendiente**, no aprobada.

## 1. Programas de aceptación

Son programas `.clrs` completos de
[`test/fixtures/gui/scenarios/`](../../test/fixtures/gui/scenarios/). Pasan por el
análisis, la semántica y la generación, y se ejecutan en un proceso de Node:

| Programa | Qué recorre |
| --- | --- |
| [first-interface.clrs](../../test/fixtures/gui/scenarios/first-interface.clrs) | Etiqueta, campo y botón; dos clics producen dos avisos. |
| [reservation-form.clrs](../../test/fixtures/gui/scenarios/reservation-form.clrs) | Formulario con hora, radios, ayuda, validación y un diálogo que se oculta y vuelve. |
| [course-navigation.clrs](../../test/fixtures/gui/scenarios/course-navigation.clrs) | Barra de menú, pestañas, tabla y lista jerárquica en una ventana. |
| [library-inventory.clrs](../../test/fixtures/gui/scenarios/library-inventory.clrs) | Los 44 componentes y todas las funciones que no esperan a una persona. |

Los tres primeros esperan a una persona.
[ScenarioPerson.mjs](../../test/fixtures/gui/ScenarioPerson.mjs) hace su papel en las
pruebas: pulsa, escribe y elige sobre los controles nativos.

## 2. Matriz mínima

[`minimum-matrix.v1.json`](../../test/fixtures/gui/minimum-matrix.v1.json) declara un
programa por caso, con el error o la salida que debe dar. Cada uno se ejecuta en
su propio proceso, con el doble y con GTK real.

| Área | Dónde se comprueba |
| --- | --- |
| Contratos | `gui.contract.test.js`: 44 nombres únicos, firmas y dominios. |
| Migración | `gui.pipeline.test.js`: los siete nombres anteriores ya no existen; en textos y comentarios se respetan. |
| Visibilidad | `library.visibility.test.js`: sin biblioteca, con ella y a través de otro archivo. |
| Validación | Matriz mínima: ids, propiedades, lectura, escritura, dominios, acciones y eventos. |
| Creación | Inventario y `gui.runtime.test.js`: crear, configurar, mostrar, ocultar y terminar. |
| Vínculos | Matriz mínima: mover un hijo, ciclos y dos menús o ayudas para un destino. |
| Eventos | `gui.events.test.js`: mismo estado, dos clics, reentrada y cierre durante una espera. |
| Selección | Matriz mínima: dos grupos de radios, varias filas, texto libre y opciones repetidas. |
| Datos | Matriz mínima: `24:00`, segundos, año bisiesto, intervalos, filas cortas y ciclos. |
| Navegación | Matriz mínima: quitar la página activa, cambiar la ruta y rehacer un menú. |
| Accesibilidad | Ensayos nativos y [ventanas reales](#4-ventanas-reales). |
| Herramientas | `gui.editor`, `gui.cost`, `gui.debug`, `gui.testing` y `gui.diagram.trace`. |
| Distribución | Inventario ejecutado de forma normal, exportado y como ejecutable. |

## 3. Cómo repetirlo

```powershell
node --test "test/gui.*.test.js"
npm run release:check
```

El primero ejecuta las pruebas de la biblioteca, con los programas y la matriz,
sobre un doble de GTK. El segundo añade el resto del proyecto. Ninguno necesita GTK.
`test/gui.corpus.test.js` comprueba además que exista cada prueba que el
[corpus](../../test/fixtures/gui/acceptance-corpus.v1.json) presenta como evidencia.

Los ensayos con GTK real se piden de forma expresa:

```powershell
npm run test:gui:corpus:native
npm run test:gui:scenarios -- .runtime/packages
npm run test:gui:random -- .runtime/packages 1 4000
npm run test:gui:debug:native
npm run test:gui:portable-install:native
npm run test:gui:portable-build:native
node scripts/gui/validate-schema-repair.mjs
```

El primero instala node-gtk en una carpeta de prueba de `.runtime/`, la usa en
procesos con tiempo límite y la retira. Incluye los programas y la matriz, que el
segundo ejecuta solos con un node-gtk ya instalado, y las operaciones al azar del
tercero. Ningún ensayo administra
paquetes del sistema, y la reparación de schemas es específica de Windows.

El ensayo al azar aplica miles de operaciones a todos los componentes, sin mostrar
ventanas. Comprueba que cada función sólo dé los errores que declara, que una
operación que falla no cambie nada, que se lea lo que se escribió y que cada cambio
de estado avise una vez con el valor actual. El segundo argumento es la semilla: con
la misma, repite las mismas operaciones. El tercero, cuántas.

Para trabajar sin red, `validate-corpus`, `validate-debug`, `validate-export` y
`validate-portable-build` aceptan la carpeta de un node-gtk ya instalado. El
informe lo declara, porque entonces no se comprueba su descarga:

```powershell
node scripts/gui/validate-corpus.mjs informe.json --node-gtk .runtime/packages
```

En GitHub Actions, `integral-corpus.yml` ejecuta lo mismo que `release:check` en
Windows y Linux con Node 22, 24 y 26, y en macOS con Node 24. Sus entradas manuales `gui_native` (Windows) y
`portable_build_native` (Windows, Linux y macOS) usan GTK real.

## 4. Ventanas reales

Los cuatro programas se abrieron en Windows y se usaron con ratón y teclado:

| Programa | Comprobado |
| --- | --- |
| Primera interfaz | Se abre sin avisos; dos clics escriben dos líneas; cerrar termina el programa. |
| Reserva | Una sola modalidad marcada, ayuda al detener el puntero, cambio de hora, diálogo que se oculta y vuelve. Repetido sólo con `Tab`, `Mayús` + `Tab`, flechas y `Entrar`. |
| Curso | El menú cambia de página, la flecha abre la unidad, las teclas mueven la selección y la tabla conserva la suya. |
| Inventario | Tema oscuro, páginas, acordeón, alerta y cierre. |

## 5. Plataformas

| Combinación | Estado |
| --- | --- |
| Windows 11 x64, Node 24.16.0, node-gtk 4.1.1, GTK 4.22.4 | comprobada el 22 de diciembre de 2026 |
| Windows con Node 22 o 26 y GTK real | pendiente |
| GTK 4.10, la versión mínima | pendiente |
| Ubuntu x64 en GitHub, Node 24, GTK 4.22.4 del sistema | comprobada el 28 de diciembre de 2026: el inventario completo, en un ejecutable |
| macOS arm64 en GitHub, Node 24, GTK 4.24.2 de Homebrew | **falla**: `node-gtk` 4.1.1 no se carga (`CLRS_GUI_DEP_NATIVE_LOAD_FAILED`), tampoco sin empaquetar |
| Windows y Linux en arm64 | pendiente |

El detalle de la combinación comprobada, con cada ensayo y lo que omitió, está en
[library-3.0.win32-x64.node24.json](../../test/fixtures/gui/library-3.0.win32-x64.node24.json).
También quedan pendientes:

- la descarga de node-gtk con esta versión: los ensayos usaron un binario ya instalado;
- elegir a mano un archivo o una carpeta en el selector: sólo se comprobó abrirlo y cancelarlo;
- la pulsación larga en una pantalla táctil, que abre `MenuContextual`.

Linux y macOS necesitan GTK 4, GLib y sus bibliotecas dinámicas instaladas por el
sistema.

### Límite conocido en Windows

El selector de carpetas de Windows puede fallar y terminar el programa si se
cancela apenas se abre y, justo después, el programa queda ocupado unos segundos.
El fallo ocurre dentro de Windows (`DUI70.dll` o `explorerframe.dll`), no en la
biblioteca. Medido con ocho selectores por ejecución:

| Cancelado a los | Programa | Ejecuciones con fallo |
| ---: | --- | ---: |
| 80 ms | ocupado 3 s | 3 de 25 |
| 80 ms | libre | 0 de 25 |
| 3 s | ocupado 3 s | 0 de 16 |

Lo descubrió el ensayo de eventos, que se detenía tras cancelar sus selectores.
Ahora ejecuta esa parte antes de abrirlos.

## 6. Evidencias anteriores

Corresponden a las versiones 1.9 y 2.0, con 24 componentes y los nombres de entonces:

| Alcance | Evidencia |
| --- | --- |
| Instalación privada, reutilización, controles, eventos y selectores de archivo | [acceptance.win32-x64.node24.json](../../test/fixtures/gui/acceptance.win32-x64.node24.json) |
| Instalación npm con red, binding, `pkg` y arranque normal | [export.win32-x64.node24.json](../../test/fixtures/gui/export.win32-x64.node24.json) |
| Ejecutable aislado, extracción y reutilización | [portable-build.win32-x64.node24.json](../../test/fixtures/gui/portable-build.win32-x64.node24.json) |
| Depuración con GTK real | [debug.win32-x64.node24.json](../../test/fixtures/gui/debug.win32-x64.node24.json) |
| Detección y reparación de schemas dañados | [schema-repair.win32-x64.node24.json](../../test/fixtures/gui/schema-repair.win32-x64.node24.json) |
| Requisitos e implementación | [contract-traceability.v1.json](../../test/fixtures/gui/contract-traceability.v1.json) |

La publicación sigue el procedimiento general de
[Build, VSIX y publicación](../development/release.md). node-gtk no forma parte del
VSIX.
