# Convenciones e invariantes

## Nombres

- **En inglés, lo que es desarrollo:** carpetas, archivos, clases, funciones, variables, comandos internos y guiones.
- **En español, lo que lee o escribe quien usa CLRS:** mensajes, títulos, ajustes, el propio lenguaje y los programas CLRS de ejemplo,
  con sus carpetas. También los comentarios, los documentos, los commits y lo que se cuenta en GitHub.

## Código

- JavaScript ESM con `import` y `export`, y JSDoc donde ayuda a describir una frontera.
- Objetos de dominio congelados con `Object.freeze`.
- Errores con códigos estables y mensajes públicos en español. Los detalles para desarrollo pueden
  ir en inglés.
- Sólo se exporta lo que usa otro archivo, también en los `index.js` y en las entradas de `src/api/`.
- Una pieza se puede sustituir desde fuera sólo si alguna prueba lo necesita.

## Arquitectura

- No importar `vscode` desde `src/`. En la extensión, sólo `extension/extension.js` lo importa.
- No acceder a archivos, red o procesos desde un Webview.
- No leer un programa por otro camino que CLRS SDK, ni analizar dos veces un documento.
- No guardar un estado que se puede volver a calcular.
- No presentar una cota asintótica como `Θ` sin una demostración suficiente.
- No acoplar el diagrama al ciclo de vida DAP.
- No guardar texto ni resultados en los `TestItem`: el archivo se lee de nuevo al ejecutar.
- Un comando pregunta a `VSCodeClrsDocumentResolver` cuál es el programa en uso, y nunca a
  `activeTextEditor`: ahí puede estar el panel Salida o no haber nada.
- No reintroducir `<-`: la asignación es `=` y la igualdad, `==`.

## Pruebas

- Un error se reproduce con una prueba antes de corregirlo.
- Un doble de VS Code sólo imita lo que se comprobó en el editor real. Uno que supone de más da por
  bueno lo que no funciona.
- Una regla que debe cumplirse siempre se comprueba con entradas al azar contra otra fuente: CLRS SDK,
  un modelo aparte o la ejecución del programa. La semilla permite repetirlas.
- No se comprueban frases de documentos ni la forma del código.
