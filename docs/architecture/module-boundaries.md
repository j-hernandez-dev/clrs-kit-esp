# Límites entre módulos

El código se divide en módulos con puntos de entrada internos y comprobaciones
automáticas. Los [contratos públicos](baseline-3.0.0.md#contratos-públicos) se
registran aparte. Los puntos de entrada organizan
el código del repositorio; no son una API pública del paquete npm o del VSIX.

## Entradas por capacidad

| Capacidad | Compartida con el navegador (`src/api/shared/`) | Sólo Extension Host (`src/api/host/`) |
|---|---|---|
| Composición | `application.js`: validación de puertos y resultados. | — |
| Textos | `text.js`: comparación y búsqueda sin mayúsculas ni acentos. | — |
| Iconos | `icons.js`: figuras del banco de iconos, generadas desde `resources/icons/source`. | — |
| Lenguaje | `language.js`, `syntax.js`, `diagnostics.js`: parseo, literales, AST y errores. | `language.js`: análisis documental, diagnósticos, inteligencia, navegación, formato y correcciones. |
| Biblioteca estándar | `standard-library.js`: catálogo declarativo de CLI y GUI. | Las implementaciones pertenecen a ejecución; no se reexportan a través del catálogo. |
| Complejidad | El navegador recibe el informe por el bridge y lo presenta. | `analysis.js`: análisis de costo y construcción del informe. |
| Ejecución | `visualization.js`: normalización del evento de ejecución para la vista. | `execution.js`: compilación, exportación, traza, runtime GUI y medición. |
| Testing | El navegador recibe la cobertura como datos. | `testing.js`: lectura de las pruebas de un archivo, avisos, etiquetas, ejecución y cobertura. |
| Diagramas | `visualization.js`: proyecciones puras del modelo y la traza, ubicaciones y esquemas de edición. | `visualization.js`: captura documental y planificación de ediciones. |
| Host ↔ Webviews | `webview.js`: contrato v1 de vistas documentales y política de contenido SVG compartida. | El adaptador por panel y el validador XML de archivos viven en la extensión. |
| Requisitos | `requirements.js`: textos de la especificación. | `requirements.js`: proyectos, avisos, tokens, ayuda y Markdown. |
| Copilot CLI | — | `copilot.js`: instalación opcional de instrucciones. |

## Dirección de las dependencias

- **Navegador:** `frontend/src/` puede usar su propio código y las entradas
  declaradas de `src/api/shared/`. La UI sigue recibiendo datos del Extension
  Host mediante los bridges; no importa sus controladores ni su infraestructura.
- **Extension Host:** `extension/` puede usar las API compartidas y de host;
  accede al núcleo por esas entradas. Sólo `extension/extension.js` importa
  `vscode` directamente. Los adaptadores reciben la API por composición.
- **Núcleo:** las implementaciones de `src/` no importan sus fachadas ni los
  consumidores. El CLI mantiene su entrada dentro de `src/`. Los enlaces
  entre áreas del núcleo se declaran en
  [module-policy.mjs](../../scripts/architecture/module-policy.mjs). La matriz
  conserva las direcciones existentes de la línea base, aunque algunas áreas
  se relacionen en ambos sentidos. Una nueva dirección requiere revisión y
  ningún ciclo real entre módulos está permitido.
- **Fachadas:** declaran reexportaciones nombradas, dentro de sus áreas
  autorizadas. Al mover una implementación dentro de su área basta actualizar
  la ruta en la fachada; los consumidores mantienen su entrada.

El analizador AST inspecciona imports y reexportaciones, imports dinámicos
literales y las formas directas de `require`. Recorre las dependencias
transitivas desde **todos** los archivos de `frontend/src/` y las fachadas
compartidas, aunque un archivo no esté conectado al punto de entrada de Vite.
En ese recorrido no admite Node, VS Code, GTK ni paquetes fuera de la lista
explícita de dependencias aptas para el navegador. Los destinos no resolubles y
los imports calculados fallan. La única excepción calculada es la carga del
binding GTK en `GuiEnvironmentProbe.js`, fuera del alcance del navegador.

El grafo también verifica que el lexer, parser, AST, análisis semántico y
catálogo estándar no alcancen áreas de ejecución, compilación o
infraestructura, ni siquiera mediante módulos intermedios que usen sólo
JavaScript.

La CLI sólo ejecuta programas: su entrada no alcanza `src/complex/`. Usa
`ProgramCompilationService`, que compila y ejecuta sin el análisis de costo;
`CompilationService` lo extiende con ese análisis para la extensión.

El generador JavaScript, sus visitantes y el ensamblado del runtime tampoco
pueden depender de IO o lanzadores. El módulo existente de probe GTK se usa
en el ensamblado únicamente como fuente serializable; sus operaciones
nativas las ejecuta el hijo, no el generador.

Los nombres públicos de la biblioteca estándar, de la GUI y de la función
principal viven sólo en `src/standard-library/LibraryNames.js`. Es una hoja
sin dependencias: el compilador, el análisis, el diagrama y los errores
lo importan en lugar de escribir esos nombres como texto, y el
informe de costo puede consumirlo como valor. El runtime GUI serializado
lo recibe declarado en su fuente con el mismo identificador,
`GuiFunctionName`. El mismo módulo define las bibliotecas que se pueden
incluir (`LibraryModule`) y a cuál pertenece cada función.

El catálogo GUI vive en `src/standard-library/gui/`; el runtime Node vive en
`src/runtime/gui/`. Sólo la infraestructura GUI puede acceder al probe desde
infraestructura. La API compartida de trazas y el navegador no pueden importar
el runtime GUI. Los exportadores CLI y GUI comparten staging, cerrojo de
archivos y validación de grafos npm, sin usar el gestor privado de GTK.

El motor de costo no puede depender de `src/complex/report/`. El informe
consume sus resultados y utilidades de representación: no puede volver
a analizar el flujo, ejecutar solvers ni clasificar costos, ni siquiera
a través de una dependencia intermedia.

En `src/diagram/`, el modelo y la proyección de trazas no dependen del parser,
del planificador ni del runtime. El navegador no puede importar la captura o
el planificador. La entrada de producción del diagrama tampoco alcanza el
parser, aunque las herramientas de prueba puedan inyectar una vista local.

Se examina el código fuente versionado y el nuevo código que Git no ignora.
La regla de exclusión para salidas de cobertura está anclada a los directorios
de reportes; los archivos fuente bajo `src/complex/coverage/` y
`frontend/src/coverage/` deben quedar versionados. El
[ejemplo manual del diagrama](../../test/internal/diagram-demo.mjs) vive en
pruebas, ya que cruza deliberadamente los límites del producto.

Este control describe dependencias de **nuestro código**, no el interior de
cada paquete de terceros ni el JavaScript generado como texto. No sustituye
la compilación de los bundles, los controles de runtime ni la validación del
protocolo Host/Webview.

## Comprobación y ampliación

```sh
npm run check:architecture
npm run typecheck:contracts
```

`check:architecture` inspecciona el grafo del repositorio y comprueba los tipos;
`test/architecture.boundaries.test.js` ejecuta el corpus de cruces válidos e
inválidos. Ambos forman parte de `release:check` y de la integración continua. Un
fallo de un import
indica la ruta, la línea y la regla, y en los cruces transitivos del navegador
incluye la cadena de dependencias.

La comprobación JSDoc es incremental. `tsconfig.architecture.json` aplica
reglas estrictas sin emitir código a los resultados y puertos de aplicación,
los campos de edición del diagrama y los eventos de ejecución. El
[fixture de tipos](../../test/architecture.contract-types.js) verifica que
tanto los usos correctos como los errores previstos sigan detectándose. Para
ampliar el alcance, declara el contrato en JSDoc, activa `@ts-check` y añade el
archivo a la configuración. Las validaciones en ejecución siguen vigentes.
