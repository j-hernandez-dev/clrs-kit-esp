# Archivos de las pruebas de la biblioteca gráfica

Qué se comprueba, cómo repetirlo y en qué plataformas se ha hecho está en
[aceptación GUI](../../../docs/gui/acceptance.md). Los contratos están en
[docs/gui](../../../docs/gui/README.md).

| Archivo | Contenido |
| --- | --- |
| `acceptance-corpus.v1.json` | Áreas, pruebas que las respaldan y programas de `scenarios/` con su salida. |
| `minimum-matrix.v1.json` | Un programa por caso, con el error o la salida que debe dar. |
| `ScenarioRunner.js` | Compila y ejecuta ambos; lo comparten la suite y los ensayos nativos. |
| `ScenarioPerson.mjs` | Pulsa, escribe y elige en los programas que esperan a una persona. |
| `contract-traceability.v1.json` | Cada requisito de los documentos, con el módulo y la prueba que lo cumplen. |
| `portable-export-corpus.v1.json` | Programas que se exportan, con sus nombres y archivos esperados. |
| `library-3.0.win32-x64.node24.json` | Ensayos de la 3.0.0 con GTK real. |
| `*.win32-x64.node24.json` | Ensayos con GTK real de las versiones 1.9 y 2.0. |

Los ensayos nativos escriben su informe donde se les pide. Aquí sólo se guarda el que respalda lo
que dice la documentación.
