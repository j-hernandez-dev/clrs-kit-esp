# Entorno y dependencias

## Requisitos

- Visual Studio Code compatible con `^1.125.0`.
- Node.js 22, 24 o 26, con npm. Los tipos del proyecto siguen a Node 22.
- Para los ensayos con interfaz gráfica real, lo que indica
  [aceptación GUI](../gui/acceptance.md).

```powershell
npm ci
npm --prefix frontend ci
```

## Ejecutar la extensión en desarrollo

1. Abre la raíz del repositorio en VS Code.
2. Compila la extensión y las vistas con `npm run build`.
3. Pulsa `F5` para abrir una ventana **Extension Development Host**.
4. Abre en ella un archivo `.clrs`.

La compilación no inicia ningún servidor: escribe `extension-dist/extension.js` y los archivos
de `frontend/dist/`. Las ayudas del editor, ejecutar y depurar necesitan además
[CLRS SDK](../extension/sdk.md), instalado o [compilado](../sdk/desarrollo.md#compilar-y-probar).

## Dependencias

| Tipo | Paquete | Propósito |
|---|---|---|
| Producción | `chevrotain` | Lexer y parser. |
| Producción | `sax` | Lector XML estricto que valida el SVG antes de guardarlo. |
| Desarrollo | `@vscode/test-cli`, `@vscode/test-electron` | Pruebas dentro de VS Code. |
| Desarrollo | `@vscode/vsce` | Empaquetado del VSIX. |
| Desarrollo | `esbuild` | Compilación de la extensión. |
| Desarrollo | `typescript` | Comprobación de los tipos declarados en JSDoc. |
| Desarrollo | `eslint`, `@eslint/js`, `globals` | Estilo. |
| Tipos | `@types/vscode`, `@types/node`, `@types/mocha` | Las API que se usan desde JavaScript. |

El frontend tiene su propio `package.json` y su lock. Sus dependencias sólo pasan a la raíz si
también las usa la extensión.

`node-gtk` no es una dependencia del proyecto. CLRS lo instala aparte la primera vez que se ejecuta
un programa gráfico, como explica el [pipeline GUI](../gui/runtime-pipeline.md). Un proyecto exportado
declara sus [propias dependencias](../gui/javascript-export.md#6-manifests-y-lockfiles).

---

El comportamiento esperado se comprueba con las [pruebas del repositorio](testing.md).
