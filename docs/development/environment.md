# Entorno y dependencias

## Requisitos

- Visual Studio Code compatible con `^1.125.0`.
- Node.js 22 o posterior, con npm, para compilar y probar la extensión. Quien la usa no lo necesita.
- [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk), que usan casi todas las pruebas, en una carpeta junto a ésta y [compilado](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/development.md#compilar-y-probar) con Rust.

```powershell
npm ci
npm --prefix frontend ci
git clone https://github.com/j-hernandez-dev/clrs-sdk ../clrs-sdk
cargo build --manifest-path ../clrs-sdk/Cargo.toml --package clrs --package testkit
```

## Ejecutar la extensión en desarrollo

1. Abre la raíz del repositorio en VS Code.
2. Compila la extensión y las vistas con `npm run build`.
3. Pulsa `F5` para abrir una ventana **Extension Development Host**.
4. Abre en ella un archivo `.clrs`.

La compilación no inicia ningún servidor: escribe `extension-dist/extension.js` y los archivos
de `frontend/dist/`. Las ayudas del editor, ejecutar y depurar necesitan además
[CLRS SDK](../extension/sdk.md), instalado o [compilado](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/development.md#compilar-y-probar).

## Dependencias

| Tipo | Paquete | Propósito |
|---|---|---|
| Producción | `sax` | Lector XML estricto que valida el SVG antes de guardarlo. |
| Desarrollo | `@vscode/test-cli`, `@vscode/test-electron` | Pruebas dentro de VS Code. |
| Desarrollo | `@vscode/vsce` | Empaquetado del VSIX. |
| Desarrollo | `esbuild` | Compilación de la extensión. |
| Desarrollo | `typescript` | Comprobación de los tipos declarados en JSDoc. |
| Desarrollo | `eslint`, `@eslint/js`, `globals` | Estilo. |
| Tipos | `@types/vscode`, `@types/node`, `@types/mocha` | Las API que se usan desde JavaScript. |

El frontend tiene su propio `package.json` y su lock. Sus dependencias sólo pasan a la raíz si
también las usa la extensión.

---

El comportamiento esperado se comprueba con las [pruebas del repositorio](testing.md).
