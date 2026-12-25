# Pruebas del repositorio

El corpus incorpora la biblioteca GUI como área obligatoria. Su matriz,
regresiones multiplataforma y ensayos opt-in están delimitados en
[aceptación GUI](../gui/acceptance.md). `npm run test:gui:corpus` ejecuta
el cruce de capas sin GTK instalado; `npm run test:gui:corpus:native`
comprueba la instalación privada y los componentes con GTK real.

## Pruebas del repositorio

El repositorio contiene pruebas `*.test.js`, fixtures CLRS y corpus JSON versionados. Estas pruebas del código fuente no deben confundirse con los archivos `.prueba.clrs` que los usuarios ejecutan desde el panel Pruebas.

| Capa de validación | Cobertura principal |
|---|---|
| Unitarias Node | Dominio, lenguaje, compilación, pruebas CLRS, complejidad y diagrama. |
| Corpus versionados | Edición estructural del diagrama, literales de arreglo, GUI y exportación portable. |
| Extension Host | Activación real, comandos, proveedores, Testing API, terminal, Webviews y DAP. |
| Build frontend | Compilación reproducible de React y KaTeX. |

`test/fixtures/integral-corpus.v1.json` funciona como matriz de cierre: cada área obligatoria referencia pruebas existentes y no duplicadas. La validación exige parser y semántica, ejecución, pruebas, comparación, depuración, cobertura, acciones rápidas, jerarquía de llamadas, diagramador, literales de arreglo, programas de varios archivos, exportación portable y regresiones multiplataforma. `test/fixtures/array-literals-corpus.v1.json` detalla la trazabilidad de esta última capacidad del lenguaje desde el contrato del AST hasta complejidad; `test/fixtures/gui/portable-export-corpus.v1.json` delimita por separado las comprobaciones reproducibles del generador portable y los smoke tests nativos. Ambas pruebas de corpus verifican además que sus evidencias formen parte de un comando ejecutado por el release.

`test/fixtures/include-corpus.v1.json` describe programas de varios archivos, guardados en `test/fixtures/include/`: inclusión en diamante, ciclos, duplicados, rutas no admitidas y choques de nombres. `test/include.corpus.test.js` exige que la compilación, la ejecución y el editor den el mismo resultado en cada uno, y ejecuta los ejemplos de la sección «Inclusión de archivos» del README. Para agregar un caso basta con crear su carpeta y su entrada en el manifiesto.

`test/fixtures/requirements/ordenamiento/` es un proyecto con [requisitos en comentarios](../language/requirements.md) repartidos en tres archivos. `test/requirements.acceptance.test.js` exige la misma especificación desde cualquiera de ellos, compara el Markdown con `especificacion.md`, comprueba que el PDF contenga lo mismo y que el programa se ejecute igual, y valida los ejemplos y la tabla de etiquetas del README.

### Comandos principales

| Comando | Alcance |
|---|---|
| `npm run lint` | ESLint sobre código fuente y pruebas. |
| `npm run check:architecture` | Límites del grafo, ciclos, compatibilidad del navegador y corpus de infracciones. Incluye los tipos de contratos. |
| `npm run typecheck:contracts` | Comprobación estricta e incremental de contratos JSDoc, sin emitir código. |
| `npm run test:trust` | Política de capacidades, cambios de confianza y confirmación de escrituras. |
| `npm run pretest:unit` | Núcleo del lenguaje, snapshots, aislamiento de procesos, lock portable y bootstrap GUI. |
| `npm run test:unit` | Suite Node principal. |
| `npm run test:webview:chromium -- "<ruta absoluta a Edge o Chromium>"` | Ensayo optativo con perfil temporal y la política de contenidos del panel: medidas de texto, distribución de cada ámbito, sustitución de una revisión, ciclos anidados, función aislada y cierre. Repite figuras, flechas, interacción y exportación en seis configuraciones, pulsa sobre las líneas para comprobar que responde la flecha correcta y cambia de tema sin redibujar. |
| `npm run test:webview:editing -- "<ruta absoluta a Edge o Chromium>"` | Ensayo optativo: selecciona, edita, inserta y elimina en el panel compilado con ratón y teclado, y exige que el código resultante sea idéntico al del servicio de edición. |
| `npm run test:webview:navigation -- "<ruta absoluta a Edge o Chromium>"` | Ensayo optativo: ajusta, centra, busca, arrastra, redimensiona y usa el minimapa en el panel compilado. Comprueba las posiciones en pantalla y que navegar no redibuja el diagrama. |
| `npm run test:webview:playback -- "<ruta absoluta a Edge o Chromium>"` | Ensayo optativo: ejecuta un programa real y reproduce su traza en el panel compilado. Compara cada paso con la secuencia calculada aparte y mide la animación y la cadencia. |
| `npm run test:webview:tests -- "<ruta absoluta a Edge o Chromium>"` | Ensayo optativo: ejecuta pruebas reales y usa la lista de la barra del panel compilado con ratón y teclado. Compara cada paso con la secuencia calculada aparte y comprueba que la función elegida se vea entera, también en paneles estrechos. |
| `npm run test:webview:integration -- "<ruta absoluta a Edge o Chromium>"` | Ensayo optativo: diagnósticos, cobertura de una prueba real, cursor, fragmentos y archivos incluidos en el panel compilado. Comprueba qué figura se marca y que sólo un cambio visible vuelve a dibujar. |
| `npm run test:webview:export -- "<ruta absoluta a Edge o Chromium>"` | Ensayo optativo: exporta con el botón del panel compilado, valida el archivo como el Host y lo compara con el lienzo como documento independiente. |
| `npm run test:webview:incremental -- "<ruta absoluta a Edge o Chromium>"` | Ensayo optativo: cuenta en el panel compilado los elementos que crea, retira o mueve cada operación. Comprueba que sólo cambia lo afectado, que el lienzo nunca queda vacío y que editar repetidamente no acumula memoria. |
| `npm run test:webview:large -- "<ruta absoluta a Edge o Chromium>"` | Ensayo optativo: [programas de miles de figuras](../visualization/diagram-engine.md#sólo-se-monta-lo-que-se-ve) en el panel compilado. Sólo se monta lo que se ve, pero buscar, recorrer con el teclado, ejecutar, editar y exportar abarcan el programa entero. Incluye escritura rápida, cambios de documento, aperturas repetidas, 9000 pasos y un fallo al dibujar. `--only <texto>` elige comprobaciones y `--verbose` muestra su duración. |
| `npm run test:gui:export` | Exportación GUI portable de cinco archivos, lock, staging, respaldo y publicación transaccional. |
| `npm run test:gui:packable` | Región canónica de carga GUI, recorrido Node normal intacto, loader obligatorio en la variante `pkg` y validaciones estructurales. |
| `npm run test:gui:prepare-packable` | Generador CJS, nombres dinámicos, plataformas, regeneración y preservación del JavaScript fuente. |
| `npm run test:gui:bootstrap` | Bootstrap CJS, extracción física, entorno GTK, redirección nativa estrecha y arranque packable. |
| `npm run test:gui:portable-manifest` | Manifest portable, scripts host, assets y validación determinista del lock de runtime/desarrollo. |
| `npm run test:gui:portable-corpus` | Corpus sin red de identidad, frontera GUI/no GUI, cinco artefactos, arranque normal, preparación reproducible y atomicidad. |
| `npm run test:cli:export-architecture` | Contrato, clasificación, manifest, transacción, lock npm v3 y presentación diferenciada CLI/GUI. |
| `npm run test:cli:export-corpus` | Corpus determinista CLI: cuatro fuentes, snapshots repetibles, aislamiento GUI y ejecución temporal intacta, sin red ni build nativo. |
| `npm run test:cli:export-docs` | Coherencia determinista entre contrato, guía CLI/GUI, README, requisitos, comandos y salidas de build documentadas. |
| `npm run test:cli:lock:native` | Ensayo opt-in con npm real: lock CLI v3 validado y ausencia de `node_modules`, sin ejecutar scripts. |
| `npm run test:cli:install:native` | Ensayo opt-in: traslada el proyecto CLI, ejecuta `npm ci`, conserva el lock, valida `pkg` local y ejecuta el entry normal con `npm start` y Node. |
| `npm run test:cli:build:native` | Smoke test opt-in del host: construye el binario CLI, lo aísla y valida stdin/stdout/stderr, argumentos, exit code y ausencia de residuos GUI. |
| `npm run test:gui:portable-lock:native` | Ensayo opt-in con npm real: genera sólo el lock portable en un temporal, sin instalar ni ejecutar scripts. |
| `npm run test:gui:portable-install:native` | Ensayo opt-in con npm y GTK reales: `npm ci`, binding autorizado, CLI de `pkg` disponible y `npm start` sobre el entry normal. |
| `npm run test:gui:portable-build:native` | Smoke test opt-in por host: build `pkg`, ejecutable aislado, extracción inicial de GTK y reutilización byte a byte en el segundo arranque. |
| `npm run test:terminal` | Presentación CLI, procesos reales con E/S, diagnósticos, reloj monotónico y progreso GUI. |
| `npm run test:trajectory` | Trayectorias de ciclos. |
| `npm run test:complexity:reference` | Catálogo de referencia del analizador de complejidad: orden esperado frente a la ejecución medida, afirmaciones falsas y línea base. |
| `npm run report:complexity-reference` | Tablero del catálogo de referencia; con `-- --write-baseline` regenera la línea base. |
| `npm run test:complexity:generalization` | Corpus de variantes reservado y pruebas diferenciales con programas aleatorios: lo que el analizador acierta en el catálogo debe sostenerse en código escrito de otra forma. |
| `npm run report:complexity-variants` | Tablero de las variantes frente a sus originales; con `-- --write-baseline` regenera su línea base. |
| `npm run report:complexity-differential` | Ejecuta programas aleatorios con ciclos y con recursión (`-- --count 1000 --seed 1 --family ciclos\|recursion\|todas`) y muestra cada contradicción con su programa. |
| `npm run test:diagram:corpus` | Edición, proyección, recorridos A–Q, corpus de rendimiento, escena, tipografía, figuras, puertos y contrato de renderizado. Incluye la distribución de los corpus y de programas al azar, qué piezas se montan en un diagrama grande, alineación y rutas de secuencias, condicionales y ciclos en seis configuraciones, composición de funciones y subprocesos, aislamiento de ámbitos, dibujo SVG nativo, trazo de las conexiones sin colisiones ni cruces, composición de estados visuales, y continuidad de la selección al cambiar el código. Instalar antes con `npm --prefix frontend ci`; no abre el navegador. |
| `npm run bench:diagram` | [Medición optativa del diagramador](../visualization/diagram-performance.md). Sólo Host por defecto; con `-- --browser <ruta-absoluta>` también mide el render en Chromium tras compilar el frontend. `--dist` indica otra compilación y `--corpus stress` usa los programas de hasta 10 000 figuras. |
| `npm run test:extension` | Extension Host real mediante `vscode-test`. |
| `npm run test:extension:trust` | Extension Host con Workspace Trust habilitado y perfil restringido desechable. Requiere ejecutar `npm run build` si los bundles aún no existen. |
| `npm run test:all` | Arquitectura, lint, suites Node, corpus, build y Extension Host. |
| `npm run test:corpus:integrity` | Integridad de la matriz, metadatos de release, rutas Windows/POSIX y frontera publicable. |
| `npm run test:corpus` | Cierre integral: integridad, Aprendizaje y `test:all`. |
| `npm run release:check` | Alias obligatorio del corpus integral para publicación. |

### Estrategia

Desde 1.9.6, `test:terminal` forma parte de `test:all` y del cierre de release.
Combina pruebas de procesos Node reales para la ejecución CLRS con streams
TTY y planificadores inyectados para animación determinista. Las pruebas de
aprovisionamiento utilizan copias temporales y dobles explícitos; no descargan
GTK ni modifican el runtime privado del desarrollador. La barra porcentual se
prueba con contadores de bytes controlados porque npm no entrega un total fiable.

La ejecución local valida Windows; no certifica por sí sola la matriz nativa
Linux/macOS ni la apariencia en cada emulador de terminal. Los resultados deben
distinguir entrada y cancelación en procesos reales de las señales inyectadas
o de los streams TTY simulados.

- **Unitarias:** modelos, validadores, servicios y adaptadores con puertos falsos.
- **Caracterización:** preservan comportamiento estable del frontend, transpilador y diagramador.
- **Solidez:** contraejemplos para evitar clasificaciones asintóticas incorrectas.
- **Corpus:** escenarios versionados que cruzan varias capas reales.
- **Extension Host:** activación, comandos, diagnósticos, artefactos y DAP dentro de VS Code.
- **Testing API:** descubrimiento, selección, exclusión, ejecución, presentación, depuración y reconciliación de fuentes externas de casos.

`.vscode-test.mjs` utiliza una instalación local de VS Code cuando la encuentra o descarga/usa la estable gestionada por `@vscode/test-electron`. Puede forzarse una instalación mediante `VSCODE_EXECUTABLE_PATH`.

Las pruebas de Extension Host y Workspace Trust copian sus archivos de prueba
a un workspace temporal por ejecución; no guardan ni generan artefactos en
el fixture versionado. `CLRS_TEST_FIXTURE_ROOT` permite seleccionar un
directorio alternativo del que leer esos archivos.

`.github/workflows/integral-corpus.yml` declara la misma ejecución en `windows-latest`, `ubuntu-latest` y `macos-latest`; Linux utiliza `xvfb-run` para el Extension Host. La entrada manual `portable_build_native` habilita además el smoke test de ejecutable host con Node 24 y conserva una evidencia separada por plataforma. La prueba local de rutas mantiene cobertura determinista aunque la matriz remota aún no se haya ejecutado para una revisión concreta.
La entrada manual `cli_native` ejecuta por separado la instalación y el arranque
normal del proyecto CLI trasladado en esos tres hosts; no construye todavía el
ejecutable.
La entrada `cli_build_native` construye y ejecuta el binario CLI correspondiente
a cada host, también con evidencia separada y sin cross-compilation.

---

El empaquetado se describe en [Build, VSIX y publicación](release.md).

