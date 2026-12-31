# Guías de modificación

## Guías de modificación

### Cambiar la sintaxis del lenguaje

1. En [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk): la [lectura](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/desarrollo.md#lectura), el significado, la generación y la
   máquina virtual, el depurador, y el árbol que recibe la extensión (`clrs/src/tree.rs`).
2. También ahí, las ayudas del editor y el formato, en `servicio-lenguaje`.
3. En la extensión: los tipos de nodo (`src/ast/core/`), a qué se refiere cada nombre (`SemanticBinder`), el costo y el diagrama.
4. La gramática de colores, los fragmentos y `src/language/ReservedWords.js`.
5. `copilot/clrs.instructions.md`, el README y los programas de ejemplo.

### Añadir una función a una biblioteca

1. En [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk): su firma y su ayuda, en `catalogo`, y lo que hace, en `clrs-vm/src/library/`.
2. Su nombre en `src/standard-library/LibraryNames.js` y sus parámetros en `LibraryFunctions.js`, para el formulario de llamadas del
   diagrama. Uno que se puede omitir acaba en `?`.
3. Qué devuelve y cuánto cuesta, en el catálogo de su biblioteca, en `src/standard-library/`.
4. La gramática de colores, los fragmentos, `copilot/clrs.instructions.md` y las tablas del README.

`test/library.functions.test.js` compara todo eso con lo que dice el SDK, y `test/library.*.test.js` y `test/editor.library.names.test.js`
comprueban que nada quede incompleto. Los ejemplos de código del README, de las plantillas y de Copilot deben incluir las bibliotecas
que usan: lo mira `test/library.documentation.test.js`.

### Usar un cambio del SDK

1. Hacerlo y subirlo en [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk), con sus pruebas. Con las dos carpetas una junto a otra, las pruebas de aquí
   usan lo que haya compilado allí.
2. Poner ese commit en `CLRS_SDK_REF`, en `.github/workflows/integral-corpus.yml`, en el mismo commit que lo que lo use.
3. Si un SDK anterior ya no sirve, subir también `MINIMUM_SDK_VERSION`: [qué versiones sirven](../extension/sdk.md#qué-versiones-sirven).

### Cambiar la biblioteca de memoria

[Cómo está hecha](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/desarrollo.md#la-memoria) lo dice el SDK. Además:

1. Una función nueva necesita también su costo (`MemoryCallContracts.js`) y quién puede ser dueño de lo que da (`OwnerFlow.js`, y
   `owners.rs` en el SDK).
2. Las pruebas comparan programas al azar con su ejecución. Una construcción nueva se añade a sus generadores, en `test/support/`: lo
   que nunca generan, nunca lo prueban.
3. `node scripts/complexity/differential-random-programs.mjs --family memoria` prueba otras semillas del análisis de complejidad.

### Añadir una capacidad del editor

Si trata del lenguaje, va en [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/editores.md#cómo-está-hecho), para que valga en cualquier editor:

1. Implementarla en `servicio-lenguaje` y contestarla en `clrs/src/editor/`.
2. Pedirla en `extension/language/LanguageFeatures.js` y dar forma a la respuesta en `LanguageShapes.js`.
3. Probarla allí en `clrs/tests/editor.rs` y aquí en `test/language.server.test.js`.

Si es de la extensión, como el costo o los requisitos:

1. Implementar la lógica, independiente de VS Code, en el dominio correspondiente de `src/`.
2. Crear un adaptador en `extension/providers/` y registrarlo. Un comando va en `extension/commands/` y en `contributes.commands`; el de un botón recibe su documento con `targetUri`.
3. Componerlo en la [capacidad](../architecture/extension-composition.md) que le corresponde.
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

---

