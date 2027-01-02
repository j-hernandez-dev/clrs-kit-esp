# Documentación de CLRS Kit Español

Para quien desarrolla la extensión. Quien la usa tiene su presentación en el [README](../README.md).

El lenguaje, sus bibliotecas, el comando `clrs` y las ventanas son de [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk), que tiene
[su propia documentación](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/README.md).

## Las herramientas

| Documento | Qué dice |
| --- | --- |
| [Diagramas de flujo](tools/diagrams.md) | De qué sale un diagrama, cómo se edita el código desde él y cómo se recorre una ejecución |
| ↳ [Las estructuras en el diagrama](tools/diagram-structures.md) | Su figura, su formulario y cómo se enlazan los métodos |
| ↳ [Motor del diagrama](tools/diagram-engine.md) | Cómo se distribuye y se dibuja, sus límites y sus criterios de aceptación |
| ↳ [Rendimiento del diagrama](tools/diagram-performance.md) | Cuánto tarda y cómo medirlo |
| [Análisis de complejidad](tools/complexity.md) | Cómo se calcula lo que cuesta cada función, y el informe |
| ↳ [Qué sabe demostrar](tools/complexity-proofs.md) | Las reglas de cada razonamiento y sus límites |
| ↳ [Validación](tools/complexity-validation.md) | Qué significa cada conclusión y cómo se comprueba |
| ↳ [Costo de las funciones gráficas](tools/complexity-gui.md) | Qué se cuenta en un programa con ventanas |
| [Requisitos en comentarios](tools/requirements.md) | Su sintaxis, el proyecto, la ventana, las exportaciones y los avisos |
| [Pruebas](tools/tests.md) | El panel, la cobertura y el recorrido de una prueba en el diagrama |
| [Depurador](tools/debugger.md) | Cómo se configura y dónde se detiene un programa |
| [Inicio guiado y contextual](tools/getting-started.md) | La guía que se abre al instalar, las plantillas y los proyectos |
| [GitHub Copilot](tools/copilot.md) | Las instrucciones del lenguaje que recibe |

## Cómo está hecha

| Documento | Qué dice |
| --- | --- |
| [Arquitectura](architecture/overview.md) | Las partes, el mapa del repositorio, la activación y los comandos |
| [CLRS SDK desde la extensión](architecture/sdk.md) | Dónde lo busca, qué versiones sirven y cómo habla con él |
| [Composición y ciclo de vida](architecture/composition.md) | Cómo se conectan las capacidades y cómo se cierran |
| [Límites entre módulos](architecture/boundaries.md) | Qué puede usar cada parte, y cómo se comprueba |
| [El editor y los errores](architecture/editor.md) | Quién da cada ayuda y qué se guarda de cada documento |
| [El árbol de un programa](architecture/trees.md) | Qué forma tiene y qué hace la extensión con él |
| [Las vistas](architecture/webviews.md) | React, el protocolo con la extensión y los PDF |
| [Seguridad](architecture/security.md) | Espacios restringidos, vistas aisladas y qué se guarda |
| [Contratos públicos y mediciones](architecture/contracts.md) | Qué no debe cambiar sin querer, y cuánto tarda cada parte |

## Cómo se trabaja en ella

| Documento | Qué dice |
| --- | --- |
| [Guía de desarrollo](development/guide.md) | Preparar el equipo, cambios frecuentes, convenciones y problemas habituales |
| [Pruebas del repositorio](development/testing.md) | Qué ejecutar, los programas de ejemplo y los ensayos opcionales |
| [Compilar y publicar](development/release.md) | El VSIX, qué se publica y los pasos de una versión |
| [Plan de la 4.0.0](plan-4.0.md) | El plan del SDK y de la extensión, con sus decisiones |

Cada cosa se explica en un solo documento, y los demás lo enlazan. Al cambiar algo, se actualiza el suyo en el mismo commit.
