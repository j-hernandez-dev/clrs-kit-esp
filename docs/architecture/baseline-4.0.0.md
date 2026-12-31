# Contratos públicos y mediciones de la 4.0.0

Qué no debe cambiar sin querer y cuánto tarda cada parte. La página anterior, con la revisión por módulos de la 3.0.0, está en su
[etiqueta](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v3.0.0/docs/architecture/baseline-3.0.0.md).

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
lockfile, el README y el CHANGELOG. Si un contrato cambia a propósito, el cambio se anota en el CHANGELOG y se registra con
`npm run write:release-contracts`, en el mismo commit.

Lo que es del lenguaje, como sus palabras y sus mensajes, lo comprueba el SDK con los
[programas de referencia](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/programas-de-referencia.md).

Frente a la 3.0.0 desaparecen `CLRS.generateCode`, `EstablecerModoTema` y `ObtenerModoTema`. Entran el ajuste
`clrs.sdk.carpeta`, los [comandos del SDK](../extension/sdk.md#qué-se-dice-cuando-no-se-puede-usar) y
[cuatro componentes](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/componentes-nuevos.md).

## Mediciones

`node scripts/architecture/collect-baseline.mjs metrics` mide cada parte con un mismo programa de 100 algoritmos clásicos
(923 líneas), sin red, navegador ni ventanas. Necesita los builds ya hechos y un SDK, y tarda medio minuto. Los valores dependen del
equipo: sirven para comparar un antes y un después, no como límite.

Windows x64, Intel Core Ultra 7 155H, Node 24.16.0. Es la mediana, en milisegundos. Lo que da el SDK incluye pedírselo:

| Parte | Qué se mide | 3.0.0 | 4.0.0 |
| --- | --- | ---: | ---: |
| Lenguaje | Leer un programa y sus errores | 13,3 | 17,7 |
| Lenguaje | A qué se refiere cada nombre | 2,8 | 2,1 |
| Editor | Autocompletar, después de escribir una letra | 15,4 | 6,9 |
| Editor | Ayuda al señalar, igual | 14,5 | 3,5 |
| Editor | Colores semánticos, igual | 15,3 | 5,3 |
| Editor | Cambiar un nombre, igual | 14,7 | 3,6 |
| Editor | Formato, igual | 16,1 | 4,7 |
| Ejecución | Programa mínimo, de principio a fin | 237,0 | 45,4 |
| Pruebas | Archivo con 100 pruebas | 285,4 | 55,2 |
| Complejidad | Costos de 20 funciones | 165,9 | 178,1 |
| Informe | Construir el de 20 funciones | 5,0 | 5,8 |
| Informe | Cabeceras de costo del editor | 11,2 | 12,9 |
| Diagramador | Construir el modelo | 7,5 | 8,4 |
| Diagramador | Preparar el envío a la vista | 6,9 | 7,8 |
| Requisitos | Reunir un proyecto de tres archivos | 1,0 | 0,7 |
| Requisitos | Escribir el Markdown | 0,2 | 0,2 |

Las ayudas del editor de la 3.0.0 se midieron con el programa ya leído. Aquí se les suma leerlo, que es lo que esperaba quien escribe.
La complejidad, el informe y el diagrama no han cambiado: sus diferencias son las de un día a otro en el mismo equipo.
