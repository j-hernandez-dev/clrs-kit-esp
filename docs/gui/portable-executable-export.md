# Exportación de programas gráficos

Lo que tiene de particular el proyecto exportado de un programa con interfaz, qué pieza decide
cada cosa y cómo se comprueba. El recorrido de quien exporta, los manifiestos y el transporte
común están en la [guía de la exportación](javascript-export.md); el otro perfil, en
[Exportación de programas de consola](../language/cli-executable-export.md).

## Por qué lleva dos archivos más

Un programa gráfico exportado se ejecuta de dos maneras. Con `npm start` es un módulo ESM normal.
Dentro de un ejecutable de `pkg` está en una copia de sólo lectura, y ahí no funciona nada de lo
que hace para cargar GTK:

- `import.meta.resolve` no encuentra `node-gtk`;
- comprobar el entorno en otro proceso arrancaría de nuevo la aplicación, porque
  `process.execPath` es el propio ejecutable;
- `import()` no está disponible;
- el sistema operativo no puede cargar una biblioteca nativa que no está en el disco.

`prepare-packable.cjs` escribe, al construir, una variante del programa sin esos pasos, y
`bootstrap.cjs` pone GTK en el disco antes de iniciarla. El `<programa>.js` nunca se modifica.

## La región que cambia

El generador delimita con líneas exactas las dos partes que dependen del modo de ejecución: las
importaciones y la carga de GTK. El protocolo es `GUI_BINDING_LOAD_PROTOCOL`, de
[`GuiBindingLoadSource.js`](../../src/compiler/gui/GuiBindingLoadSource.js), y la misma función que
adapta el programa, `transformPackableGuiJavaScript`, se copia dentro de `prepare-packable.cjs`: no
hay dos versiones que puedan separarse.

En `<programa>.packable.js`, las importaciones pasan a `require` y la carga, a pedir GTK a
`globalThis.__CLRS_PACKAGED_NODE_GTK_LOADER__`. Sin el arranque que registra esa función, la
variante termina con `CLRS_GUI_PACKAGED_LOADER_MISSING`. Se rechaza un archivo sin las dos
regiones, con alguna repetida o ya adaptado. Un texto del programa que imite las marcas no cuenta,
porque sólo valen como línea completa.

## El arranque del ejecutable

`bootstrap.cjs`:

1. comprueba la plataforma, la arquitectura y el ABI de Node, y la versión de `node-gtk`;
2. copia el addon y los recursos de GTK a `bin/node-v<ABI>-<plataforma>-<arquitectura>/`, junto al
   ejecutable, primero en una carpeta provisional;
3. reutiliza esa carpeta la siguiente vez si están el addon, los typelibs que hagan falta y la
   marca `.<programa>-runtime`, que nombra el proyecto, la versión y el binding. Si está
   incompleta, la reemplaza sin borrar antes la anterior;
4. apunta las variables de entorno de GTK a esas rutas y quita las que llevan a la copia interna;
5. desvía `process.dlopen` sólo para `node_gtk.node`;
6. registra la carga de GTK y ejecuta la variante.

En Windows los typelibs van con el addon y son obligatorios. En Linux y macOS, si el paquete no los
trae, se usan los del sistema.

## Quién decide cada cosa

| Responsabilidad | Pieza |
|---|---|
| Perfil del programa | `semanticModel.gui.usage.requiresGui`, en `src/compiler/export/JavaScriptExportProfile.js` |
| Archivos y validación | `src/compiler/export/GuiJavaScriptProjectExporter.js` y `PortableProjectStage.js` |
| Nombres, rutas y manifiesto | `src/compiler/export/JavaScriptProjectDescriptor.js` |
| Versiones de Node y de `pkg`, plataformas y recursos | `src/compiler/export/PortablePackagingContract.js` |
| `prepare-packable.cjs` | `src/compiler/export/PackablePreparationScriptBuilder.js` |
| `bootstrap.cjs` | `src/compiler/export/BootstrapScriptBuilder.js` |
| Versión de `node-gtk` | `NODE_GTK_RUNTIME_DEPENDENCY`, en `src/standard-library/gui/GuiContract.js` |
| Escritura, publicación y copia anterior | [`JavaScriptProjectTransaction.js`](javascript-export.md#10-transacción-cancelación-y-seguridad) |

Ejecutar, depurar o probar desde VS Code no pasa por aquí: usa el GTK privado que describe el
[pipeline GUI](runtime-pipeline.md).

## Cómo se comprueba

Sin red ni GTK, con un doble de `node-gtk` y procesos de Node reales:

| Prueba | Qué comprueba |
|---|---|
| `gui.packable.runtime.test.js` | El programa normal y su variante se ejecutan; la variante no resuelve `node-gtk` y se rechazan las regiones inválidas. |
| `prepare.packable.generator.test.js` | El preparador, desde otra carpeta: repetible, sin tocar el programa y sin dejar archivos a medias. |
| `bootstrap.generator.test.js` | Extraer, reutilizar y reparar GTK, las rutas, las variables y el desvío del addon. |
| `portable.manifest.lock.test.js` | El manifiesto y el lock, con nombres difíciles y cambios que deben rechazarse. |
| `portable.export.corpus.test.js` | Programas completos hasta los cinco archivos, y que un fallo no cambie la exportación anterior. |

Los ensayos reales descargan de npm, así que sólo se ejecutan si se piden:

| Comando | Qué comprueba |
|---|---|
| `npm run test:gui:portable-lock:native` | El lock que da el registro de npm, sin instalar nada. |
| `npm run test:gui:portable-install:native` | Traslada el proyecto, borra el original y ejecuta `npm ci` y `npm start` con GTK. |
| `npm run test:gui:portable-build:native` | Construye el ejecutable, lo copia solo, y lo arranca dos veces: la primera extrae GTK y la segunda lo reutiliza sin cambiar un byte. |

En GitHub, la entrada manual `portable_build_native` los ejecuta en Windows, Linux y macOS. La
evidencia guardada es de Windows x64 con Node 24:
[instalación](../../test/fixtures/gui/export.win32-x64.node24.json) y
[ejecutable](../../test/fixtures/gui/portable-build.win32-x64.node24.json). No certifica otros
sistemas, la firma ni la construcción para otra plataforma.
