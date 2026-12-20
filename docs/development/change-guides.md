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

### Añadir una capacidad del editor

1. Implementar lógica independiente de VS Code en `src/language/` o el dominio correspondiente.
2. Reutilizar `DocumentAnalysisService`.
3. Crear un adaptador en `extension/providers/`.
4. Registrar en `extension/commands/`.
5. Componer en `createExtensionApplication`.
6. Agregar pruebas unitarias y de Extension Host.

### Cambiar un Webview

1. Modificar `frontend/src/`.
2. Mantener el bridge tipado y la autoridad en el Host.
3. Verificar accesibilidad, narrow layouts, reduced motion y forced colors.
4. Ejecutar pruebas relevantes.
5. Ejecutar `npm run build:webview`.

---

