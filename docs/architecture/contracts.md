# Contratos públicos y mediciones

Qué no debe cambiar sin querer y cuánto tarda cada parte.

## Contratos públicos

[`4.0.0.contracts.json`](baselines/4.0.0.contracts.json) registra lo que ven los usuarios y otros programas:

| Superficie | Qué se registra |
| --- | --- |
| Extensión | Identificador, comandos, menús, activación, fragmentos, lenguaje, ajustes, depurador e inicio guiado |
| CLRS SDK | La versión más antigua que sirve |
| Bibliotecas | Las funciones de cada una y los tipos de `clrs.lib.mem` |
| Pruebas | Cómo se llaman sus archivos y sus funciones |
| Requisitos | Las etiquetas y dónde se usa cada una |
| Diagrama | Las operaciones de edición y los campos de cada figura |

`npm run check:release-contracts` compara el código con ese archivo y verifica que la versión sea la misma en el manifiesto, el
lockfile y el CHANGELOG. Si un contrato cambia a propósito, el cambio se anota en el CHANGELOG y se registra con
`npm run write:release-contracts`, en el mismo commit.

Lo que es del lenguaje, como sus palabras y sus mensajes, lo comprueba el SDK con los
[programas de referencia](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/development/reference-programs.md).

## Mediciones

`node scripts/architecture/collect-baseline.mjs metrics` mide cada parte con un mismo programa de 100 algoritmos clásicos
(923 líneas), sin red, navegador ni ventanas. Necesita los builds ya hechos y un SDK, y tarda medio minuto. Los valores dependen del
equipo: sirven para comparar un antes y un después, no como límite.

Windows x64, Intel Core Ultra 7 155H, Node 24.16.0. Es la mediana, en milisegundos. Lo que da el SDK incluye pedírselo:

| Parte | Qué se mide | Tiempo |
| --- | --- | ---: |
| Lenguaje | Leer un programa y sus errores | 17,7 |
| Lenguaje | A qué se refiere cada nombre | 2,1 |
| Editor | Autocompletar, después de escribir una letra | 6,9 |
| Editor | Ayuda al señalar, igual | 3,5 |
| Editor | Colores semánticos, igual | 5,3 |
| Editor | Cambiar un nombre, igual | 3,6 |
| Editor | Formato, igual | 4,7 |
| Ejecución | Programa mínimo, de principio a fin | 45,4 |
| Pruebas | Archivo con 100 pruebas | 55,2 |
| Complejidad | Costos de 20 funciones | 178,1 |
| Informe | Construir el de 20 funciones | 5,8 |
| Informe | Cabeceras de costo del editor | 12,9 |
| Diagramador | Construir el modelo | 8,4 |
| Diagramador | Preparar el envío a la vista | 7,8 |
| Requisitos | Reunir un proyecto de tres archivos | 0,7 |
| Requisitos | Escribir el Markdown | 0,2 |
