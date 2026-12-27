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
3. Implementación en `StandardFunctionsSource.js`, con las funciones que usa (`uses`) y sus importaciones, o en el runtime GUI.
4. Costo en el analizador de complejidad.
5. TextMate, snippets, `copilot/clrs.instructions.md` y las tablas del README.
6. Pruebas `test/library.*.test.js`, que comprueban que ningún catálogo quede incompleto.

Los ejemplos de código del README, de las plantillas y de Copilot deben incluir las bibliotecas que usan: `test/library.documentation.test.js` lo comprueba.

### Añadir una capacidad del editor

1. Implementar lógica independiente de VS Code en `src/language/` o el dominio correspondiente.
2. Reutilizar `DocumentAnalysisService`.
3. Crear un adaptador en `extension/providers/`.
4. Registrarlo en `extension/commands/` y, si es un comando, en `contributes.commands`. Un comando de un botón recibe su documento con `targetUri`.
5. Componerlo en la [capacidad](../architecture/extension-composition.md) que le corresponde.
6. Agregar pruebas unitarias y de Extension Host.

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

