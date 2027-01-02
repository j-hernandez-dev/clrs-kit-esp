# CLRS SDK desde la extensión

La extensión usa el [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk) que cada persona instala aparte. El VSIX no lo incluye, ni la extensión lo
descarga. De él salen casi todas las funciones que tratan con el lenguaje:

| Qué | De dónde sale |
| --- | --- |
| Errores y avisos, sugerencias, explicaciones, navegación, cambios de nombre, formato, correcciones y colores | [`clrs lsp`](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/editors.md) |
| Ejecutar un programa | [`clrs dap`](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/debugger.md), sin depurar |
| Depurar | `clrs dap`, con quien habla el propio VS Code |
| El panel **Pruebas**: cuáles hay, ejecutarlas, depurarlas y su cobertura | `clrs lsp` y `clrs dap` |
| Costo, informe de complejidad, diagramas y requisitos | La extensión, con [lo que lee `clrs lsp`](#los-diagramas-los-informes-y-los-requisitos) |

Sin el SDK quedan los colores básicos, los fragmentos y los requisitos, que no dicen de qué función es cada enlace.

## Dónde lo busca

`SdkLocator` mira en este orden, y se queda con el primero que encuentra:

1. La carpeta del ajuste `clrs.sdk.carpeta`. Vale la del SDK, su `bin` o el propio `clrs`. Si no está ahí, lo dice: no usa otro
   sin avisar.
2. Donde lo dejan los [instaladores](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/installation.md#dónde-queda).
3. Las carpetas del `PATH`. Otro programa que se llame igual no cuenta.

Mira al abrir VS Code, al volver a su ventana, al cambiar el ajuste, al ejecutar, depurar o probar y, si se dijo que falta, cada poco. Así reconoce el que se acaba de
instalar, actualizar o quitar, y cambia de servidor si hace falta. Sólo le pregunta la versión la primera vez y cuando su archivo
cambia.

VS Code no se entera de los cambios del `PATH` hasta que se reinicia. Sólo afecta a quien lo instaló en otra carpeta y no la
indicó en el ajuste.

El ajuste es del equipo (`"scope": "machine"`): un proyecto no puede decir qué programa se ejecuta. Por eso las ayudas funcionan
también en [modo restringido](security.md): `clrs lsp` lee los programas, pero no los ejecuta. Los servidores se
abren desde la carpeta del SDK y no desde la del proyecto.

## Qué versiones sirven

Desde `MINIMUM_SDK_VERSION`, en [`SdkVersion.js`](../../extension/sdk/SdkVersion.js), hasta el final de su serie: con la
`4.0.0-beta.1` sirven todas las 4.x posteriores. VS Code actualiza la extensión sola, y el SDK lo actualiza cada persona. Por eso
sólo se sube cuando la extensión necesita algo que las anteriores no tienen.

## Qué se dice cuando no se puede usar

| Qué ocurre | Código | Qué se ofrece |
| --- | --- | --- |
| No hay ninguno | `CLRS_SDK_NOT_FOUND` | Descargarlo o indicar su carpeta |
| La carpeta del ajuste no lo tiene | `CLRS_SDK_WRONG_FOLDER` | Indicar otra, abrir el ajuste o descargarlo |
| Es anterior | `CLRS_SDK_OLD` | Descargar el nuevo, que se instala encima, o indicar otra carpeta |
| No se puede abrir | `CLRS_SDK_BROKEN` | Lo mismo, con el motivo que da el sistema |
| Es de una serie posterior | `CLRS_SDK_NEW` | Actualizar la extensión, o indicar otra carpeta |
| No existe para este equipo: macOS, o Linux para ARM | `CLRS_SDK_UNSUPPORTED` | Indicar su carpeta, para quien lo compiló por su cuenta |

`SdkRemedies` dice qué se ofrece en cada caso. Son órdenes de VS Code, así que valen igual en estos cuatro sitios:

- **Un aviso.** Si falta al abrir un programa se dice una vez. Después, sólo cuando se pide algo que lo necesita. El diagrama y el
  informe se abren igualmente, dicen qué falta y se hacen solos en cuanto lo hay.
- **La barra de estado**, en el `{ }` que hay junto a «CLRS Español». Ahí sigue cuando el aviso se cierra. Si hay un SDK, dice su
  versión.
- **El [inicio guiado](../tools/getting-started.md)**, cuyo primer paso es instalarlo.
- **El inicio contextual**, que lo pone lo primero de su lista.

Después de decir que falta, `InstalledSdk` mira cada tres segundos si ya está, durante veinte minutos como mucho, y entonces avisa. Así
se nota también si se instala desde una terminal de VS Code o con la guía a la vista. No lo hace si el que hay no se puede abrir, porque
tendría que intentar abrirlo cada vez.

**Descargar CLRS SDK** (`CLRS.downloadSdk`) abre la página de descarga de [clrs-lang.org](https://clrs-lang.org/descargar/), que está en
[`ExtensionConfiguration.js`](../../extension/config/ExtensionConfiguration.js). **Indicar la carpeta de CLRS SDK** (`CLRS.chooseSdkFolder`) la pregunta, y sólo la guarda en el ajuste si ahí hay
uno que sirva.

Con WSL, SSH o un contenedor, los programas se ejecutan en el otro equipo: el aviso dice que hay que instalarlo allí.

## Cómo ejecuta un programa

```text
VS Code ── clrs dap ── terminal: clrs dap --conectar …
```

Se le pide a [`clrs dap`](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/debugger.md), sin depurar. La terminal muestra lo mismo que `clrs programa.clrs`, y además
llegan los pasos y el resultado de cada prueba, que son los que usan el diagrama y el panel.

- **La terminal es una normal.** Sigue abierta al terminar, con lo que escribió el programa. La siguiente ejecución la sustituye.
- **`clrs` se añade al `PATH` de las terminales de VS Code**, delante de lo demás. La orden que se escribe es siempre `clrs`, sin
  rutas ni comillas, y vale igual en PowerShell, `cmd` o Bash. También se puede usar a mano.
- **Los archivos que use el programa** parten de la carpeta abierta en VS Code o, si no hay ninguna, de la del programa.
- **Detenerlo** cancela su traza en el momento y cierra la terminal un segundo después.
- **Cada respuesta a un evento de una ventana** sigue su propio camino en el diagrama, y se ve cuál espera a la persona. Lo dicen
  [los pasos](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/debugger.md#lo-que-no-está-en-dap), que `SdkTrace` traduce.

| Archivo | Qué hace |
| --- | --- |
| `extension/sdk/SdkLocator.js`, `SdkVersion.js` | Encuentran el SDK y deciden si sirve |
| `extension/sdk/SdkProgramRun.js`, `SdkTrace.js` | La conversación para ejecutar un programa, y sus pasos como los entiende el diagrama |
| `extension/sdk/SdkRemedies.js`, `extension/commands/SdkCommands.js` | Qué se ofrece cuando no se puede usar, y sus órdenes |
| `extension/adapters/VSCodeSdkHost.js` | El ajuste, los avisos, la barra de estado y el `PATH` de las terminales |
| `extension/adapters/VSCodeProgramRunner.js` | La terminal, y el programa en marcha |

## Generar archivos

**Generar archivo compilado** (`CLRS.compileCode`) y **Generar archivo ejecutable** (`CLRS.exportCode`) piden a `clrs` sus
[órdenes](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/command.md) `compilar` y `exportar`:

- **El archivo queda junto al programa**, con su nombre: `programa.clrsb`, y `programa.exe` o, en Linux, `programa`. Sustituye al anterior.
- **Antes se guarda el programa**, como al ejecutarlo. Lo comparten los dos en
  [`ProgramPreparation.js`](../../extension/controllers/ProgramPreparation.js).
- **`SdkGeneration`** ejecuta la orden directamente, sin una terminal: así da igual qué caracteres tenga la ruta. Un error del programa
  llega en el aviso, con su línea.
- **Al terminar** se dice qué se creó y cuánto ocupa, y un botón lo enseña en su carpeta.
- Exige confianza en el espacio de trabajo, porque escribe un archivo.

## Las ayudas del editor

Hay un `clrs lsp` por ventana, y habla con él la propia extensión, sin la biblioteca de Microsoft para eso: sólo hacen falta los
mensajes que se usan.

- **`LanguageServer`** lo abre, le cuenta qué documentos hay y qué cambia en ellos, y vigila los archivos que él pide. Si se cierra
  solo, lo abre otra vez; si pasa más de cuatro veces en tres minutos, lo dice y no insiste.
- **`LanguageFeatures`** registra las ayudas en VS Code al conectarse y las retira al perder la conexión. Por eso, al instalar el SDK,
  VS Code las pide de nuevo para los programas que ya estaban abiertos.
- **`LanguageShapes`** da a cada respuesta la forma que espera VS Code. Añade lo que LSP no puede decir: que al aceptar una función se
  muestre la ayuda de sus parámetros, o que tras una carpeta se sigan sugiriendo sus archivos.
- **Los avisos de un texto que ya cambió no se publican**: enseguida llegan otros.
- **Los comentarios de requisitos** siguen siendo de la extensión. VS Code sólo pide los colores a uno, así que se unen a los del SDK.

## Los diagramas, los informes y los requisitos

`clrs` lee el programa, y la extensión dibuja y calcula con lo que recibe:

```text
documento ── clrs/program ── árboles, errores y qué ve cada archivo ── a qué se refiere cada nombre ── costo, informe y diagrama
```

- **`SdkProgramReader`** hace las [peticiones propias](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/editors.md#lo-que-no-está-en-lsp). Cada una lleva su texto, así que la
  respuesta es siempre de lo que se ve, y espera si el servidor se está abriendo. Guarda los árboles de los archivos incluidos para no
  volver a recibirlos con cada letra.
- **`ProgramAnalysis`** da a la respuesta la forma que usan los demás. A qué se refiere cada nombre se calcula aquí, y sólo si hace
  falta: el análisis de costos lo necesita también de los programas que él mismo transforma, y el SDK no los conoce.
- **`DocumentAnalysisService`** comparte ese análisis entre el diagrama, el costo y el informe. Deja de valer cuando el SDK avisa de que
  cambió un archivo incluido, o cuando se abre otro servidor.
- **Una edición del diagrama** se prepara y se comprueba sin esperar: `DiagramSourceEditService` dice qué textos hay que leer, y sólo
  si `clrs` puede leerlos se cambia el documento. Lo mismo hace `DiagramDocumentProjection` con lo que se dibuja.
- **Los requisitos** los lee la extensión, porque son comentarios. A `clrs` sólo le preguntan de qué función es el código de cada
  enlace; si no hay SDK, no se dice.
- **El PDF de un informe** pide también los colores del código de la función.

## Depurar

`CLRSDebugConfigurationProvider` completa la configuración y `CLRSDebugAdapterFactory` dice a VS Code qué ejecutar. Lo demás es entre
VS Code y [`clrs dap`](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/debugger.md), que le pide una terminal para el programa.

## El panel de pruebas

- **Cuáles hay** lo dice la petición `clrs/tests`, a partir del texto: no hace falta que el archivo esté abierto.
- **Ejecutarlas** es pedir a `clrs dap` ese archivo sin depurar, con sus resultados y sus pasos. La cobertura se pide aparte.
- **Depurarlas** es una sesión de VS Code con los mismos datos. Lo que cuenta de cada prueba llega en avisos propios, que
  `TestDebugger` recibe de esa sesión.
- **Vale lo que se ve**: se envía lo que hay sin guardar en cualquier archivo `.clrs`.

| Archivo | Qué hace |
| --- | --- |
| `extension/sdk/InstalledSdk.js` | El SDK que comparten todos, y el aviso de que cambió |
| `extension/sdk/SdkProcess.js` | Un servidor de `clrs` y sus mensajes. Encima van `DebugConnection.js` (DAP) y `LanguageConnection.js` (LSP) |
| `extension/language/` | Las ayudas del editor, y `SdkProgramReader.js`, que lee los programas |
| `src/language/analysis/ProgramAnalysis.js` | Lo que dice el SDK de un programa, para los diagramas y la complejidad |
| `extension/debug/` | Cómo empieza una sesión de depuración |
| `extension/testing/SdkTestRun.js`, `TestDebugger.js` | Ejecutar y depurar las pruebas de un archivo |

## Comprobarlo

Casi todas las pruebas usan un SDK de verdad: el de la carpeta que diga `CLRS_SDK` o, si no, el compilado en `clrs-sdk`,
una carpeta que está junto a la de la extensión. Sin ninguno fallan, y dicen cómo compilarlo. Lo que no depende de él, como qué se hace si falta o se
cierra, está en [`sdk.connection.test.js`](../../test/sdk.connection.test.js) y en
[`language.server.test.js`](../../test/language.server.test.js), que imitan sus respuestas:

```powershell
cargo build --manifest-path ../clrs-sdk/Cargo.toml --package clrs --package testkit
npm run test:extension
```
