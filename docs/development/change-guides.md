# Guías de modificación

## Guías de modificación

### Cambiar la sintaxis del lenguaje

Revisar, como mínimo:

1. `src/lexer/tokens/`;
2. reglas de `src/parser/`;
3. nodos y builders del AST;
4. semántica;
5. visitantes JavaScript, costo y diagrama;
6. TextMate, configuración y snippets;
7. runtime y DAP si la construcción es ejecutable;
8. catálogos curriculares y fixtures CLRS;
9. pruebas de caracterización e integración.

### Añadir una función a una biblioteca

1. Nombre en `src/standard-library/LibraryNames.js`, que también decide su biblioteca.
2. Contrato y ayuda en los catálogos de `src/standard-library/`.
3. Si un parámetro se puede omitir, `isOptional` en su contrato: una llamada que no lo diga necesita todos.
4. Implementación en `StandardFunctionsSource.js`, con las funciones que usa (`uses`) y sus importaciones, en el runtime GUI o en `src/runtime/memory/`.
5. Costo en el analizador de complejidad.
6. TextMate, snippets, `copilot/clrs.instructions.md` y las tablas del README.
7. Pruebas `test/library.*.test.js`, que comprueban que ningún catálogo quede incompleto.

Los ejemplos de código del README, de las plantillas y de Copilot deben incluir las bibliotecas que usan: `test/library.documentation.test.js` lo comprueba.

### Cambiar la biblioteca de memoria

[Dónde está cada parte](../memory/library-3.0.md#dónde-está-cada-parte) lo dice su documento. Además:

1. Los archivos de `src/runtime/memory/` y `StructureType.js` se copian como texto en el programa generado: no pueden usar nada de fuera que no reciban.
2. Una función nueva necesita también su costo (`MemoryCallContracts.js`), lo que sabe de ella el editor (`MemoryFlow.js`) y quién puede ser dueño de lo que da (`OwnerFlow.js`). Si no cambia nada, va en `PURE_MEMORY_FUNCTIONS` para las condiciones del depurador.
3. Las pruebas comparan programas al azar con un modelo o con su ejecución. Una construcción nueva se añade a sus generadores, en `test/support/`: lo que nunca generan, nunca lo prueban.
4. `CLRS_MEMORY_SEED` y `CLRS_MEMORY_COUNT` eligen otras semillas, y `node scripts/complexity/differential-random-programs.mjs --family memoria`, otras del análisis de complejidad.
5. `node scripts/memory/compare-memory-use.mjs` mide si el programa sigue ocupando lo que dice el README.

### Añadir una capacidad del editor

Si trata del lenguaje, va en [CLRS SDK](../sdk/editores.md#cómo-está-hecho), para que valga en cualquier editor:

1. Implementarla en `servicio-lenguaje` y contestarla en `clrs/src/editor/`.
2. Pedirla en `extension/language/LanguageFeatures.js` y dar forma a la respuesta en `LanguageShapes.js`.
3. Probarla en `sdk/clrs/tests/editor.rs` y en `test/language.server.test.js`.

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

