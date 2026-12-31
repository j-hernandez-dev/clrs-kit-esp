# CLRS Kit Español — documentación técnica

Esta carpeta reúne la referencia para mantenimiento, desarrollo y validación
interna. El manual orientado a usuarios permanece en
[`../README.md`](../README.md) y el historial de versiones en
[`../CHANGELOG.md`](../CHANGELOG.md).

| Dato | Valor actual |
|---|---|
| Paquete | `clrs-kit-esp` |
| Versión | **3.0.0** |
| Lenguaje de VS Code | `clrs-es` |
| Entrada publicada | `extension-dist/extension.js` |
| Frontend compartido | React + Vite, en `frontend/` |

## Mapa de documentación

| Ámbito | Documento |
|---|---|
| Arquitectura, repositorio, activación y composición | [architecture/overview.md](architecture/overview.md) |
| Contratos públicos y mediciones de la 4.0.0 | [architecture/baseline-4.0.0.md](architecture/baseline-4.0.0.md) |
| APIs internas y límites entre módulos | [architecture/module-boundaries.md](architecture/module-boundaries.md) |
| Composición y ciclo de vida de las capacidades | [architecture/extension-composition.md](architecture/extension-composition.md) |
| Reglas del lenguaje y qué hace la extensión con un árbol | [language/frontend.md](language/frontend.md) |
| Códigos, fases y presentación de diagnósticos | [language/diagnostics.md](language/diagnostics.md) |
| Requisitos en comentarios: sintaxis, proyecto, ayuda del editor, ventana, exportaciones y avisos | [language/requirements.md](language/requirements.md) |
| Quién da cada ayuda del editor, y la sesión documental | [editor/services.md](editor/services.md) |
| Contexto de lenguaje para Copilot Chat y Copilot CLI | [editor/copilot.md](editor/copilot.md) |
| Modelo de costos y análisis asintótico | [analysis/complexity.md](analysis/complexity.md) |
| Precisión del análisis: qué se demuestra y cómo se comprueba | [analysis/precision-contract.md](analysis/precision-contract.md) |
| Biblioteca gráfica `clrs.lib.gui`: componentes, propiedades, acciones y eventos | [gui/README.md](gui/README.md) |
| Costo de las funciones gráficas | [analysis/gui-cost-model.md](analysis/gui-cost-model.md) |
| Diagramas de flujo y sincronización con el editor | [visualization/flow-diagrams.md](visualization/flow-diagrams.md) |
| Motor del diagrama: distribución, dibujo SVG, límites y criterios de aceptación | [visualization/diagram-engine.md](visualization/diagram-engine.md) |
| Rendimiento del diagrama y cómo medirlo | [visualization/diagram-performance.md](visualization/diagram-performance.md) |
| Sesiones de depuración DAP | [tooling/debugger.md](tooling/debugger.md) |
| Biblioteca de memoria `clrs.lib.mem`: diseño, funciones y cómo funciona por dentro | [memory/library-3.0.md](memory/library-3.0.md) |
| Biblioteca de pruebas `clrs.lib.tst`: decisiones, ejecución, panel, depuración y cobertura | [testing/library-3.0.md](testing/library-3.0.md) |
| Plan de la versión 4.0.0, del SDK y de la extensión: piezas, decisiones y bloques | [plan-4.0.md](plan-4.0.md) |
| CLRS SDK desde la extensión: dónde lo busca, qué versiones sirven y cómo ejecuta | [extension/sdk.md](extension/sdk.md) |
| Integración técnica del inicio guiado y contextual | [extension/getting-started.md](extension/getting-started.md) |
| Frontend React, Webviews y bridge | [webviews/frontend.md](webviews/frontend.md) |
| Persistencia de datos | [platform/persistence.md](platform/persistence.md) |
| CSP, protocolo, secretos y logs | [platform/security.md](platform/security.md) |
| Confianza de VS Code y capacidades de ejecución | [platform/workspace-trust.md](platform/workspace-trust.md) |
| Dependencias y entorno de desarrollo | [development/environment.md](development/environment.md) |
| Estrategia y comandos de pruebas | [development/testing.md](development/testing.md) |
| Build, release y VSIX | [development/release.md](development/release.md) |
| Guías para cambios frecuentes | [development/change-guides.md](development/change-guides.md) |
| Convenciones e invariantes | [development/conventions.md](development/conventions.md) |
| Diagnóstico operativo | [development/troubleshooting.md](development/troubleshooting.md) |
| Licencia y contribución | [community/license-and-contributing.md](community/license-and-contributing.md) |

El lenguaje, el comando `clrs`, los servidores para los editores y las ventanas son de [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk), que tiene
[su propia documentación](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/README.md).

## Criterio editorial

Cada cambio debe actualizar el documento responsable de su contrato, ruta,
esquema o proceso. No se crean resúmenes paralelos cuando una fuente canónica
ya existe; se enlaza la autoridad correspondiente.
