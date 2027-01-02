# Build, VSIX y publicación

Esto es para la extensión. CLRS SDK se publica aparte: [cómo se crea y se publica](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/development/releases.md#publicar-una-versión).

## Compilar

```powershell
npm run build
```

esbuild escribe `extension-dist/extension.js` y Vite, la carpeta `frontend/dist/`. Los
nombres de los archivos del frontend llevan un resumen de su contenido, así que cambian con él.

## Qué se publica

Sólo lo que enumera `files` en `package.json`, además del propio manifiesto, el README, el
historial y la licencia. Un archivo nuevo queda fuera mientras no se agregue ahí. Para ver la
lista:

```powershell
npm run package:list
```

`test/platform.regression.test.js` comprueba que esté todo lo que usa el manifiesto, incluidas
las ilustraciones del inicio guiado, y nada más. La documentación de `docs/`, las pruebas y
CLRS SDK no se publican.

## Comprobar antes de publicar

```powershell
npm run release:check
```

Compara los [contratos públicos](../architecture/contracts.md#contratos-públicos) y las
versiones, y ejecuta `npm run test:all`: arquitectura, estilo, pruebas unitarias, builds y
pruebas dentro de VS Code. La [integración continua](testing.md#integración-continua) hace lo
mismo en cada sistema.

## Generar el VSIX

```powershell
npm run package:vsix
```

1. Antes de empaquetar se ejecuta `release:check`.
2. `scripts/package-vsix.mjs` crea `dist/clrs-kit-esp-<version>.vsix` con la copia local de `vsce`.
3. Después se instala en un perfil desechable. Se comprueban su manifiesto y sus archivos, y
   se abren un documento y su diagrama en VS Code.

El tercer paso se puede repetir solo, sobre un VSIX que ya existe:

```powershell
npm run release:verify-vsix
```

El perfil habitual no se toca. `VSCODE_EXECUTABLE_PATH` elige otro VS Code. Sin ella se usa el
instalado en Windows o la descarga de `@vscode/test-electron`.

## Publicar una versión

1. Actualiza la versión en `package.json` y `package-lock.json`, y «Estado actual» en el README, que
   dice cuál es y de dónde se descarga. `test/project.automation.test.js` lo exige.
2. En `CHANGELOG.md`, convierte `Unreleased` en la versión, con su fecha.
3. Si cambió un contrato público a propósito, regístralo con `npm run write:release-contracts`.
4. Ejecuta `npm run package:vsix`.
5. Haz el commit, etiquétalo y adjunta el VSIX al GitHub Release, fuera del historial del código.
6. Cuando sea público, pon su versión, su tamaño y su suma en
   [clrs-website](https://github.com/j-hernandez-dev/clrs-website/blob/main/docs/site.md#la-descarga), y sube el sitio.

Subirlo al Marketplace es un paso aparte, que da quien mantiene el proyecto. No admite números como
`4.0.0-beta.1`: una beta sólo se publica en GitHub, marcada como previa. Sólo se declara
comprobada una plataforma en la que de verdad se ejecutaron los ensayos.
