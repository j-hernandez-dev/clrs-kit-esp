# Exportación de programas de consola

Lo que publica **Generar código JavaScript** para un programa sin interfaz gráfica, qué pieza
decide cada cosa y cómo se comprueba. El recorrido de quien exporta, el transporte
común y el perfil gráfico están en la
[guía de la exportación](../gui/javascript-export.md).

## Qué se publica

```text
app/<programa>/
├── <programa>.js
├── package.json
└── package-lock.json
```

El mismo `<programa>.js` es la entrada de Node, de `npm start` y de `pkg`. No hay `node-gtk`,
`bootstrap.cjs`, `prepare-packable.cjs`, variantes `*.packable.js` ni rutas de la extensión.

El perfil sale de `semanticModel.gui.usage.requiresGui`, que es verdadero si el programa
incluye `clrs.lib.gui`, directamente o a través de otro archivo. Nunca se buscan nombres en el
texto: un programa que escribe «Ventana node-gtk», o que se llama así, sigue siendo de consola.

Un archivo `.prueba.clrs` no se exporta: como programa no ejecutaría ninguna prueba y
terminaría bien aunque todas fallaran.

## Quién decide cada cosa

| Responsabilidad | Pieza |
|---|---|
| Acción de VS Code | `extension/controllers/CodeCommandController.js` |
| Petición | `src/application/usecases/GenerateJavaScriptUseCase.js` |
| Compilación y perfil | `src/compiler/services/ProgramCompilationService.js`, `src/compiler/export/JavaScriptExportProfile.js` |
| Reparto entre perfiles | `src/compiler/export/JavaScriptProjectExportRouter.js` |
| Exportador de consola | `src/compiler/export/CliJavaScriptProjectExporter.js` |
| Nombres, rutas y manifiestos | `src/compiler/export/JavaScriptProjectDescriptor.js` |
| Versiones de Node y de `pkg` | `src/compiler/export/PortablePackagingContract.js` |
| Generación del lock | `src/compiler/export/NpmPackageLockAdapter.js` |
| Comprobación del lock | `src/compiler/export/CliJavaScriptProjectValidator.js` |
| Escritura, publicación y copia anterior | [`JavaScriptProjectTransaction.js`](../gui/javascript-export.md#10-transacción-cancelación-y-seguridad) |
| Texto del canal **Salida** | `extension/presentation/JavaScriptProjectOutput.js` |

Ejecutar, depurar o probar no pasa por aquí: usa archivos temporales y
[`NodeProgramRunner`](compilation.md). Un artefacto temporal no puede declarar un perfil, aunque
la petición lo pida.

## Qué se exige al lock

Lo genera npm, sin instalar nada. Antes de publicar se comprueba que:

- es un `package-lock.json` v3 y coincide con `name`, `version`, `bin`, `engines` y
  `devDependencies` del manifiesto;
- cada paquete tiene una versión concreta, un origen HTTPS sin credenciales ni parámetros, una
  integridad SRI completa y la marca `dev: true`;
- todo lo que hay se alcanza desde `@yao-pkg/pkg`, y no falta nada obligatorio;
- ningún paquete es de la biblioteca gráfica.

El JavaScript y el manifiesto se comparan además byte a byte con lo generado. Cualquier
diferencia, o un archivo de más, impide publicar.

## Cómo se comprueba

`node --test "test/cli.*.test.js" test/javascript.export.presentation.test.js` no usa la red ni
construye ejecutables. El [corpus](../../test/fixtures/cli/export-corpus.v1.json) exporta cinco
programas en dos carpetas y exige los mismos bytes.

Al construir el ejecutable, `pkg` convierte el programa de módulo en función, y una función sólo es
estricta si lo dice ella. En las demás, el número que recibe `Reservar.call(5, …)` llega como un
objeto distinto en cada llamada, y cada reserva gastaría memoria aparte. Por eso un programa que usa
`clrs.lib.mem` empieza con `"use strict"`. `memory.library.test.js` y `gui.packable.runtime.test.js`
ejecutan así los programas, sin construir nada.

Los ensayos reales descargan de npm, así que sólo se ejecutan si se piden:

| Comando | Qué comprueba |
|---|---|
| `npm run test:cli:lock:native` | El lock que da el registro de npm, sin crear `node_modules`. |
| `npm run test:cli:install:native` | Copia el proyecto a otra carpeta, borra el original y ejecuta `npm ci`, `npm start` y el programa desde otro directorio, sin que cambie ningún archivo. |
| `npm run test:cli:build:native` | Construye el ejecutable del sistema, lo copia solo y lo ejecuta con `PATH` vacío: entrada, salida, errores, argumentos y código de salida. |

En GitHub se activan a mano con `cli_native` y `cli_build_native`, en Windows, Linux y macOS. La
evidencia guardada es de Windows x64 con Node 24:
[instalación](../../test/fixtures/cli/install.win32-x64.node24.json) y
[ejecutable](../../test/fixtures/cli/build.win32-x64.node24.json). No certifica otros sistemas,
la firma ni la construcción para otra plataforma.
