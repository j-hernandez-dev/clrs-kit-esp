# Límites entre módulos

El código se divide en módulos con puntos de entrada internos y comprobaciones automáticas. Los
[contratos públicos](contracts.md#contratos-públicos) se registran aparte. Los puntos de entrada organizan el código del
repositorio; no son una API pública del VSIX.

## Entradas por capacidad

| Capacidad | Compartida con el navegador (`src/api/shared/`) | Sólo Extension Host (`src/api/host/`) |
|---|---|---|
| Composición | `application.js`: validación de puertos y resultados. | — |
| Textos | `text.js`: comparación y búsqueda sin mayúsculas ni acentos. | — |
| Iconos | `icons.js`: figuras del banco de iconos, generadas desde `resources/icons/source`. | — |
| Lenguaje | `syntax.js`, `diagnostics.js`: tipos de nodo, rutas de biblioteca y presentación de los errores. | `language.js`: análisis de los documentos, colores de un fragmento e inclusión de archivos. |
| Bibliotecas de CLRS | `standard-library.js`: sus funciones, sus parámetros y las convenciones de las pruebas. | — |
| Complejidad | El navegador recibe el informe por el bridge y lo presenta. | `analysis.js`: análisis de costo y construcción del informe. |
| Ejecución | `visualization.js`: normalización del evento de ejecución para la vista. | `execution.js`: archivos del disco y pasos de una ejecución. |
| Pruebas | El navegador recibe la cobertura como datos. | `testing.js`: los pasos y la cobertura de las pruebas. |
| Diagramas | `visualization.js`: proyecciones puras del modelo y la traza, ubicaciones y esquemas de edición. | `visualization.js`: captura documental y planificación de ediciones. |
| Host ↔ Webviews | `webview.js`: contrato v1 de vistas documentales y política de contenido SVG compartida. | El adaptador por panel y el validador XML de archivos viven en la extensión. |
| Requisitos | `requirements.js`: textos de la especificación. | `requirements.js`: proyectos, avisos, colores, ayuda y Markdown. |
| Copilot CLI | — | `copilot.js`: instalación opcional de instrucciones. |

## Dirección de las dependencias

- **Navegador:** `frontend/src/` puede usar su propio código y las entradas declaradas de `src/api/shared/`. La UI sigue recibiendo
  datos del Extension Host mediante los bridges; no importa sus controladores ni su infraestructura.
- **Extension Host:** `extension/` puede usar las API compartidas y de host, y accede al núcleo por esas entradas. Sólo
  `extension/extension.js` importa `vscode` directamente. Los adaptadores reciben la API por composición.
- **Núcleo:** las implementaciones de `src/` no importan sus fachadas ni los consumidores. Qué áreas usa cada una se declara en
  [module-policy.mjs](../../scripts/architecture/module-policy.mjs), y sólo `infrastructure/` y `copilot/` usan Node.js. Una nueva
  dirección requiere revisión, y ningún ciclo entre módulos está permitido.
- **Fachadas:** declaran reexportaciones nombradas, dentro de sus áreas autorizadas. Al mover una implementación dentro de su área
  basta actualizar la ruta en la fachada; los consumidores mantienen su entrada.

El analizador inspecciona imports y reexportaciones, imports dinámicos literales y las formas directas de `require`. Recorre las
dependencias transitivas desde **todos** los archivos de `frontend/src/` y las fachadas compartidas, aunque un archivo no esté
conectado al punto de entrada de Vite. En ese recorrido no admite Node, VS Code ni paquetes fuera de la lista explícita de los aptos
para el navegador. Los destinos que no se pueden resolver y los imports calculados fallan.

Los nombres públicos de las bibliotecas y de la función principal viven sólo en `src/standard-library/LibraryNames.js`. Es una hoja
sin dependencias: el análisis, el diagrama y los errores lo importan en lugar de escribir esos nombres como texto. El mismo módulo
define las bibliotecas que se pueden incluir y a cuál pertenece cada función. `test/library.functions.test.js` exige que lo que
la extensión sabe de ellas sea lo que dice CLRS SDK.

El motor de costo no puede depender de `src/complex/report/`. El informe consume sus resultados y utilidades de representación: no
puede volver a analizar el flujo, ejecutar solvers ni clasificar costos, ni siquiera a través de una dependencia intermedia.

En `src/diagram/`, el modelo y la proyección de trazas no dependen del análisis ni del planificador de ediciones. El navegador no puede
importar la captura ni el planificador. Ninguna vista analiza un programa: muestran lo que envía la extensión.

Se examina el código versionado y el nuevo que Git no ignora. La regla de exclusión para salidas de cobertura está anclada a los
directorios de reportes; los archivos fuente bajo `frontend/src/coverage/` deben quedar versionados.

Este control describe dependencias de **nuestro código**, no el interior de cada paquete de terceros. No sustituye la compilación de
los bundles ni la validación del protocolo Host/Webview. Los límites entre las piezas del SDK los comprueban
[sus propias pruebas](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/internals/architecture.md#piezas).

## Comprobación y ampliación

```sh
npm run check:architecture
npm run typecheck:contracts
```

`check:architecture` inspecciona el grafo del repositorio y comprueba los tipos; `test/architecture.boundaries.test.js` ejecuta el
corpus de cruces válidos e inválidos. Ambos forman parte de `release:check` y de la integración continua. Un fallo de un import indica
la ruta, la línea y la regla, y en los cruces transitivos del navegador incluye la cadena de dependencias.

La comprobación JSDoc es incremental. `tsconfig.architecture.json` aplica reglas estrictas sin emitir código a los resultados y puertos
de aplicación, los campos de edición del diagrama y los eventos de ejecución. El
[fixture de tipos](../../test/architecture.contract-types.js) verifica que tanto los usos correctos como los errores previstos sigan
detectándose. Para ampliar el alcance, declara el contrato en JSDoc, activa `@ts-check` y añade el archivo a la configuración. Las
validaciones en ejecución siguen vigentes.
