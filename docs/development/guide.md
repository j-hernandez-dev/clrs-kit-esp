# Guía de desarrollo

Cómo preparar el equipo, qué hay que tocar en cada cambio y qué reglas sigue el código. Cómo está hecha la extensión está en la
[arquitectura](../architecture/overview.md), y cómo se comprueba, en las [pruebas](testing.md).

## Preparar el equipo

- Visual Studio Code compatible con `^1.125.0`.
- Node.js 22 o posterior, con npm, para compilar y probar la extensión. Quien la usa no lo necesita.
- [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk), que usan casi todas las pruebas, en una carpeta junto a ésta y [compilado](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/development/guide.md#compilar-y-probar) con Rust.

```powershell
npm ci
npm --prefix frontend ci
git clone https://github.com/j-hernandez-dev/clrs-sdk ../clrs-sdk
cargo build --manifest-path ../clrs-sdk/Cargo.toml --package clrs --package testkit
```

## Ejecutar la extensión en desarrollo

1. Abre la raíz del repositorio en VS Code.
2. Compila la extensión y las vistas con `npm run build`.
3. Pulsa `F5` para abrir una ventana **Extension Development Host**.
4. Abre en ella un archivo `.clrs`.

La compilación no inicia ningún servidor: escribe `extension-dist/extension.js` y los archivos
de `frontend/dist/`. Las ayudas del editor, ejecutar y depurar necesitan además
[CLRS SDK](../architecture/sdk.md), instalado o [compilado](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/development/guide.md#compilar-y-probar).

## Dependencias

| Tipo | Paquete | Propósito |
|---|---|---|
| Producción | `sax` | Lector XML estricto que valida el SVG antes de guardarlo. |
| Desarrollo | `@vscode/test-cli`, `@vscode/test-electron` | Pruebas dentro de VS Code. |
| Desarrollo | `@vscode/vsce` | Empaquetado del VSIX. |
| Desarrollo | `esbuild` | Compilación de la extensión. |
| Desarrollo | `typescript` | Comprobación de los tipos declarados en JSDoc. |
| Desarrollo | `eslint`, `@eslint/js`, `globals` | Estilo. |
| Tipos | `@types/vscode`, `@types/node`, `@types/mocha` | Las API que se usan desde JavaScript. |

El frontend tiene su propio `package.json` y su lock. Sus dependencias sólo pasan a la raíz si
también las usa la extensión.

## Cambios frecuentes

### Cambiar la sintaxis del lenguaje

1. En [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk): la [lectura](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/internals/architecture.md#lectura), el significado, la generación y la
   máquina virtual, el depurador, y el árbol que recibe la extensión (`clrs/src/tree.rs`).
2. También ahí, las ayudas del editor y el formato, en `language-service`.
3. En la extensión: los tipos de nodo (`src/ast/core/`), a qué se refiere cada nombre (`SemanticBinder`), el costo y el diagrama.
4. La gramática de colores, los fragmentos y `src/language/ReservedWords.js`.
5. `copilot/clrs.instructions.md` y los programas de ejemplo.

### Añadir una función a una biblioteca

1. En [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk): su firma y su ayuda, en `catalog`, y lo que hace, en `clrs-vm/src/library/`.
2. Su nombre en `src/standard-library/LibraryNames.js` y sus parámetros en `LibraryFunctions.js`, para el formulario de llamadas del
   diagrama. Uno que se puede omitir acaba en `?`.
3. Qué devuelve y cuánto cuesta, en el catálogo de su biblioteca, en `src/standard-library/`.
4. La gramática de colores y `copilot/clrs.instructions.md`.

`test/library.functions.test.js` compara todo eso con lo que dice el SDK, y `test/library.*.test.js` y `test/editor.library.names.test.js`
comprueban que nada quede incompleto. Los ejemplos de código del README, de las plantillas y de Copilot deben incluir las bibliotecas
que usan: lo mira `test/library.documentation.test.js`.

### Usar un cambio del SDK

1. Hacerlo y subirlo en [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk), con sus pruebas. Con las dos carpetas una junto a otra, las pruebas de aquí
   usan lo que haya compilado allí.
2. Poner ese commit en `CLRS_SDK_REF`, en `.github/workflows/integral-corpus.yml`, en el mismo commit que lo que lo use.
3. Si un SDK anterior ya no sirve, subir también `MINIMUM_SDK_VERSION`: [qué versiones sirven](../architecture/sdk.md#qué-versiones-sirven).

### Cambiar la biblioteca de memoria

[Cómo está hecha](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/internals/architecture.md#la-memoria) lo dice el SDK. Además:

1. Una función nueva necesita también su costo (`MemoryCallContracts.js`) y quién puede ser dueño de lo que da (`OwnerFlow.js`, y
   `owners.rs` en el SDK).
2. Las pruebas comparan programas al azar con su ejecución. Una construcción nueva se añade a sus generadores, en `test/support/`: lo
   que nunca generan, nunca lo prueban.
3. `node scripts/complexity/differential-random-programs.mjs --family memoria` prueba otras semillas del análisis de complejidad.

### Añadir una capacidad del editor

Si trata del lenguaje, va en [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/editors.md#cómo-está-hecho), para que valga en cualquier editor:

1. Implementarla en `language-service` y contestarla en `clrs/src/editor/`.
2. Pedirla en `extension/language/LanguageFeatures.js` y dar forma a la respuesta en `LanguageShapes.js`.
3. Probarla allí en `clrs/tests/editor.rs` y aquí en `test/language.server.test.js`.

Si es de la extensión, como el costo o los requisitos:

1. Implementar la lógica, independiente de VS Code, en el dominio correspondiente de `src/`.
2. Crear un adaptador en `extension/providers/` y registrarlo. Un comando va en `extension/commands/` y en `contributes.commands`; el de un botón recibe su documento con `targetUri`.
3. Componerlo en la [capacidad](../architecture/composition.md) que le corresponde.
4. Agregar pruebas unitarias y dentro de VS Code.

### Cambiar un Webview

1. Modificar `frontend/src/`.
2. Mantener el bridge tipado y la autoridad en el Host.
3. Verificar accesibilidad, narrow layouts, reduced motion y forced colors.
4. Ejecutar pruebas relevantes.
5. Ejecutar `npm run build:webview`.

### Añadir o usar un icono

`resources/icons/source/` es el banco de iconos de toda la extensión. Cada icono es un SVG y todo lo demás se genera desde ahí, así que un icono nunca se dibuja dentro de un componente.

Para añadir uno:

1. Crear `resources/icons/source/<nombre>.svg`, con el nombre en inglés, en minúsculas y con guiones, según lo que representa (`fit-view`, no `boton-ajustar`).
2. Dibujarlo como los Codicons: cuadrícula de 16 × 16, trazo de 1 px con extremos redondeados y sólo `path`, `circle` o `rect`. El color es siempre `currentColor`. Copiar la etiqueta `<svg>` de otro icono del banco.
3. Ejecutar `npm run build:icons` y guardar en Git también lo generado. El comando rechaza un SVG que no cumple estas reglas, y `test/icon.bank.test.js` falla si lo generado quedó desactualizado.

Para usarlo:

| Lugar | Uso |
|---|---|
| Webviews de React | `<Icon name="save" />`, de `frontend/src/icons/Icon.jsx`. Toma el color del texto. |
| Otro código, sin React | `ICONS`, de `src/api/shared/icons.js`: las figuras de cada icono. |
| Comandos y menús en `package.json` | `"icon": { "light": "./resources/icons/light/save.svg", "dark": "./resources/icons/dark/save.svg" }` |
| Vistas y paneles desde el Host | Un `Uri` a esos mismos archivos `light` y `dark`. |

En comandos y vistas nativas conviene seguir usando un Codicon (`$(play)`) cuando ya existe uno adecuado: VS Code lo adapta a cada tema. Hoy ninguno necesita un archivo del banco, así que `light` y `dark` no se publican. El primero que lo use debe agregar su carpeta a `files`, en `package.json`; `test/platform.regression.test.js` lo avisa.

## Convenciones

### Nombres

- **En inglés, lo que es desarrollo:** carpetas, archivos, clases, funciones, variables, comandos internos y guiones.
- **En español, lo que lee o escribe quien usa CLRS:** mensajes, títulos, ajustes, el propio lenguaje y los programas CLRS de ejemplo,
  con sus carpetas. También los comentarios, los documentos, los commits y lo que se cuenta en GitHub.

### Código

- JavaScript ESM con `import` y `export`, y JSDoc donde ayuda a describir una frontera.
- Objetos de dominio congelados con `Object.freeze`.
- Errores con códigos estables y mensajes públicos en español. Los detalles para desarrollo pueden
  ir en inglés.
- Sólo se exporta lo que usa otro archivo, también en los `index.js` y en las entradas de `src/api/`.
- Una pieza se puede sustituir desde fuera sólo si alguna prueba lo necesita.

### Arquitectura

- No importar `vscode` desde `src/`. En la extensión, sólo `extension/extension.js` lo importa.
- No acceder a archivos, red o procesos desde un Webview.
- No leer un programa por otro camino que CLRS SDK, ni analizar dos veces un documento.
- No guardar un estado que se puede volver a calcular.
- No presentar una cota asintótica como `Θ` sin una demostración suficiente.
- No acoplar el diagrama al ciclo de vida DAP.
- No guardar texto ni resultados en los `TestItem`: el archivo se lee de nuevo al ejecutar.
- Un comando pregunta a `VSCodeClrsDocumentResolver` cuál es el programa en uso, y nunca a
  `activeTextEditor`: ahí puede estar el panel Salida o no haber nada.

### Pruebas

- Un error se reproduce con una prueba antes de corregirlo.
- Un doble de VS Code sólo imita lo que se comprobó en el editor real. Uno que supone de más da por
  bueno lo que no funciona.
- Una regla que debe cumplirse siempre se comprueba con entradas al azar contra otra fuente: CLRS SDK,
  un modelo aparte o la ejecución del programa. La semilla permite repetirlas.
- No se comprueban frases de documentos ni la forma del código.

## Si algo no funciona

| Síntoma | Revisión recomendada |
|---|---|
| El cambio visual no aparece en el VSIX | Ejecutar `npm run build:webview` y comprobar que `frontend/dist` cambió. |
| Un Webview queda en blanco | Revisar consola del Webview, CSP, hashes de assets y `loadWebviewHtml`. |
| La extensión no activa | Ejecutar `npm run build:extension` y `npm run test:extension`; revisar la fuente `extension/extension.js` y la entrada publicada `extension-dist/extension.js`. |
| Un comando no aparece | Verificar que `package.json` lo contribuya y que se registre: `test/application.composition.test.js` compara las dos listas. |
| Un comando dice que falta CLRS SDK | Instalarlo, indicar su carpeta en `clrs.sdk.carpeta` o compilarlo: [dónde se busca](../architecture/sdk.md#dónde-lo-busca). |
| Las pruebas dicen que falta CLRS SDK | `cargo build --package clrs --package testkit`, en `clrs-sdk`, una carpeta junto a ésta. |
| Un análisis termina en `O(?)` | Consultar razón, condiciones, proveniencia y corpus antes de ampliar el clasificador. |
| La prueba DAP no inicia | Verificar VS Code estable, `VSCODE_EXECUTABLE_PATH` y configuración `clrs`. |
| Una prueba no aparece en el panel Pruebas | Verificar el sufijo `.prueba.clrs`, el prefijo `Probar` y el error que el panel muestra junto al archivo. |

## Contribuir

CLRS Kit Español y [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk) se distribuyen bajo la [licencia MIT](../../LICENSE)
desde la versión 4.0.0; las anteriores conservan la suya, [`GPL-3.0-only`](https://spdx.org/licenses/GPL-3.0-only.html). Al redistribuir el
proyecto, conserva los avisos de autoría y licencia. Las dependencias de terceros mantienen sus propias
licencias.

Todo el código es del mismo autor. Si se acepta código de otras personas, primero hay que comprobar con qué licencia lo aportan.

Antes de proponer o publicar un cambio:

- mantener el alcance de CLRS como lenguaje educativo;
- respetar las fronteras entre dominio, VS Code y Webview;
- acompañar el cambio con pruebas proporcionales al riesgo;
- actualizar el documento que describe lo que cambia, en el mismo commit.
