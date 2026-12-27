# Diagnóstico de problemas

## Diagnóstico de problemas

| Síntoma | Revisión recomendada |
|---|---|
| El cambio visual no aparece en el VSIX | Ejecutar `npm run build:webview` y comprobar que `frontend/dist` cambió. |
| Un Webview queda en blanco | Revisar consola del Webview, CSP, hashes de assets y `loadWebviewHtml`. |
| La extensión no activa | Ejecutar `npm run build:extension` y `npm run test:extension`; revisar la fuente `extension/extension.js` y la entrada publicada `extension-dist/extension.js`. |
| Un comando no aparece | Verificar que `package.json` lo contribuya y que se registre: `test/application.composition.test.js` compara las dos listas. |
| Diagnósticos duplicados o lentos | Confirmar que el consumidor usa `DocumentAnalysisService`. |
| Un error de runtime señala JavaScript | Revisar instrumentación de ubicación y generación del artefacto. |
| Un análisis termina en `O(?)` | Consultar razón, condiciones, proveniencia y corpus antes de ampliar el clasificador. |
| La prueba DAP no inicia | Verificar VS Code estable, `VSCODE_EXECUTABLE_PATH` y configuración `clrs`. |
| Una prueba no aparece en el panel Pruebas | Verificar el sufijo `.prueba.clrs`, el prefijo `Probar` y el error que el panel muestra junto al archivo. |

---

