# CLRS SDK desde la extensión

**Ejecutar código CLRS** usa el [CLRS SDK](../sdk/plan-4.0.md) que cada persona instala aparte. El VSIX no lo incluye, ni la
extensión lo descarga. Depurar, el panel **Pruebas** y los análisis siguen usando el compilador en JavaScript hasta sus
[bloques](../sdk/plan-4.0.md#etapa-4-la-extensión).

## Dónde lo busca

`SdkLocator` mira en este orden, y se queda con el primero que encuentra:

1. La carpeta del ajuste `clrs.sdk.carpeta`. Vale la del SDK, su `bin` o el propio `clrs`. Si no está ahí, lo dice: no usa otro
   sin avisar.
2. Donde lo dejan los [instaladores](../sdk/descarga.md#dónde-queda).
3. Las carpetas del `PATH`. Otro programa que se llame igual no cuenta.

Mira cada vez que se ejecuta un programa, así que reconoce el que se acaba de instalar, actualizar o quitar. Sólo le pregunta la
versión la primera vez y cuando su archivo cambia.

VS Code no se entera de los cambios del `PATH` hasta que se reinicia. Sólo afecta a quien lo instaló en otra carpeta y no la
indicó en el ajuste.

El ajuste es del equipo (`"scope": "machine"`): un proyecto no puede decir qué programa se ejecuta. En
[modo restringido](../platform/workspace-trust.md) no se busca ni se abre ninguno.

## Qué versiones sirven

Desde `MINIMUM_SDK_VERSION`, en [`SdkVersion.js`](../../extension/sdk/SdkVersion.js), hasta el final de su serie: con la
`4.0.0-beta.1` sirven todas las 4.x posteriores. VS Code actualiza la extensión sola, y el SDK lo actualiza cada persona. Por eso
sólo se sube cuando la extensión necesita algo que las anteriores no tienen.

| Qué ocurre | Código | Qué se ofrece |
| --- | --- | --- |
| No hay ninguno | `CLRS_SDK_NOT_FOUND` | Descargarlo o indicar su carpeta |
| La carpeta del ajuste no lo tiene | `CLRS_SDK_WRONG_FOLDER` | Lo mismo |
| Es anterior | `CLRS_SDK_OLD` | Lo mismo |
| No se puede abrir | `CLRS_SDK_BROKEN` | Lo mismo, con el motivo que da el sistema |
| Es de una serie posterior | `CLRS_SDK_NEW` | Actualizar la extensión, o indicar otra carpeta |

**Descargar CLRS SDK** abre `sdkDownloadUrl`, en
[`ExtensionConfiguration.js`](../../extension/config/ExtensionConfiguration.js). Esa página tiene que existir antes de publicar
la extensión 4.0.0.

## Cómo ejecuta un programa

```text
VS Code ── clrs dap ── terminal: clrs dap --conectar …
```

Se le pide a [`clrs dap`](../sdk/depurador.md), sin depurar. La terminal muestra lo mismo que `clrs programa.clrs`, y además
llegan los pasos y el resultado de cada prueba, que son los que usan el diagrama y el panel.

- **La terminal es una normal.** Sigue abierta al terminar, con lo que escribió el programa. La siguiente ejecución la sustituye.
- **`clrs` se añade al `PATH` de las terminales de VS Code**, delante de lo demás. La orden que se escribe es siempre `clrs`, sin
  rutas ni comillas, y vale igual en PowerShell, `cmd` o Bash. También se puede usar a mano.
- **Los archivos que use el programa** parten de la carpeta abierta en VS Code o, si no hay ninguna, de la del programa.
- **Detenerlo** cancela su traza en el momento y cierra la terminal un segundo después.
- **Los pasos de los eventos de una ventana** todavía no se distinguen de los del programa: es del
  [bloque 19](../sdk/plan-4.0.md#etapa-4-la-extensión).

| Archivo | Qué hace |
| --- | --- |
| `extension/sdk/SdkLocator.js`, `SdkVersion.js` | Encuentran el SDK y deciden si sirve |
| `extension/sdk/SdkConnection.js` | Los mensajes con `clrs dap` |
| `extension/sdk/SdkProgramRun.js`, `SdkTrace.js` | La conversación para ejecutar un programa, y sus pasos como los entiende el diagrama |
| `extension/adapters/VSCodeSdkHost.js` | El ajuste, los avisos y el `PATH` de las terminales |
| `extension/adapters/VSCodeProgramRunner.js` | La terminal, y el programa en marcha |

## Comprobarlo

[`sdk.connection.test.js`](../../test/sdk.connection.test.js) no necesita el SDK: imita sus respuestas. Dentro de VS Code sí se
usa uno de verdad, el compilado en `sdk/target` o el de la carpeta que diga `CLRS_SDK`. Sin ninguno, esas pruebas se saltan:

```powershell
cd sdk
cargo build --package clrs
cd ..
npm run test:extension
```
