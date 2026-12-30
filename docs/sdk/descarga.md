# Descargar, instalar y publicar CLRS SDK

El SDK se descarga aparte de la extensión. Hay un paquete para cada sistema:

| Sistema | Archivo | Qué es |
| --- | --- | --- |
| Windows 10 u 11, de 64 bits | `clrs-sdk-<versión>-windows-x64.exe` | Un instalador, con todo dentro. 8 MB |
| Linux de 64 bits, con glibc 2.35 o posterior | `clrs-sdk-<versión>-linux-x64.tar.gz` | Los programas, `instalar.sh` y `desinstalar.sh` |

Los dos instalan sólo para quien los ejecuta y no piden permisos de administrador. Dejan `clrs`, `clrs-consola` y `clrs-ventanas`,
las licencias de todo lo que incluyen y con qué quitarlo.

## Dónde queda

| | Windows | Linux |
| --- | --- | --- |
| La carpeta | `%LOCALAPPDATA%\Programs\CLRS SDK` | `~/.local/share/clrs-sdk` |
| La orden | `bin\clrs.exe`, y `bin` se añade al `PATH` de la persona | `bin/clrs`, con un enlace en `~/.local/bin` |
| Cómo se quita | Aplicaciones instaladas, o `desinstalar.exe` | `sh ~/.local/share/clrs-sdk/desinstalar.sh` |
| En otra carpeta | `--carpeta <ruta>` | La variable `CLRS_SDK` |

En Windows, dónde está y qué versión es se pueden leer en
`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\CLRS SDK`: `InstallLocation` y `DisplayVersion`.

- **Antes de cambiar algo, lo dice.** El instalador de Windows enseña la carpeta, el `PATH` y la lista de aplicaciones, y el `PATH`
  se puede desmarcar. El de Linux no toca ningún archivo de configuración: si `~/.local/bin` no está en el `PATH`, explica qué
  línea añadir.
- **Actualizar es instalar encima**, aunque un editor esté usando `clrs`. Si algo falla antes de terminar de copiar, la versión
  anterior sigue como estaba.
- **Sólo se toca lo que se instaló.** Lo que alguien haya puesto en la carpeta se queda, y no se instala en una que tenga otras cosas.
  Al quitarlo, el `PATH` queda como estaba.
- **Sin preguntar.** En Windows, `--silencioso` sirve para instalar en muchos equipos, y `--sin-path` no cambia el `PATH`. El código
  de salida es 0 si todo fue bien, 1 si falló, 2 si no se entiende la orden y 3 si la persona lo cancela.

Todavía no lleva firma digital, así que Windows puede avisar al abrirlo. La página de descarga explica cómo comprobar antes su
suma SHA-256.

## Cómo está hecho

El de Windows es un programa propio, la pieza `instalador`. Usa los diálogos del sistema y la compresión que trae Windows: no necesita
ninguna herramienta ni biblioteca de fuera. El de Linux son dos guiones.

| Archivo de `sdk/instalador` | Qué hace |
| --- | --- |
| `src/installation.rs` | Instalar y quitar, con preguntas o sin ellas |
| `src/folder.rs` | Pone y quita los archivos. `instalado.txt` es la lista de los que son suyos |
| `src/search_path.rs`, `src/registry.rs` | El `PATH` y la lista de aplicaciones |
| `src/dialog.rs`, `src/compression.rs`, `src/archive.rs` | Los diálogos, y los archivos que lleva dentro |
| `src/bin/` | `instalar`, `desinstalar` y `empaquetar`, que prepara lo que lleva el primero |
| `linux/` | `instalar.sh` y `desinstalar.sh` |
| `tests/` | Los ensayos completos, que cambian el equipo: `windows.ps1` y `limpio.sh` |

Un programa abierto no se puede borrar en Windows, pero sí mover. Por eso se puede actualizar con `clrs` en uso y el desinstalador se
quita a sí mismo: lo que estaba abierto pasa a la carpeta de temporales, que limpia el sistema.

El instalador se abre desde la carpeta de descargas, así que sólo carga bibliotecas de la carpeta de Windows.

## Crearlo

```powershell
node scripts/sdk/package-sdk.mjs
```

Deja en `dist/sdk` el paquete del sistema en el que se ejecuta y su suma. Sirve para probarlo. Los que se publican los crea GitHub.

## Comprobarlo

En cada cambio del SDK, [`sdk.yml`](../../.github/workflows/sdk.yml) crea los dos paquetes, los instala, usa `clrs`, vuelve a instalar
con `clrs` abierto y lo quita. En Linux lo hace en Ubuntu 22.04, Debian 12 y Fedora recién instalados, y comprueba que en Ubuntu 20.04,
que es anterior, se explique por qué no funciona. Los paquetes quedan guardados en esa ejecución.

## Publicar una versión

1. Pon la versión en [`sdk/Cargo.toml`](../../sdk/Cargo.toml) y haz el commit.
2. Crea y sube la etiqueta `sdk-v<versión>`, como `sdk-v4.0.0-beta.1`. Las de la extensión empiezan por `v`.
3. GitHub crea los paquetes, los prueba en los dos sistemas y prepara un **borrador** de la publicación, marcado como beta, con los
   paquetes, `SHA256SUMS` y el texto de [`publicacion.md`](../../sdk/descarga/publicacion.md).
4. Revisa el borrador y publícalo.
5. Actualiza la página de descarga con los datos de esa versión.

La página no está en el repositorio. A partir de su plantilla y de los dos paquetes con sus `.sha256`, este guion la rellena con la versión,
los tamaños y las sumas:

```powershell
node scripts/sdk/prepare-release.mjs <carpeta con los paquetes> --page <plantilla.html>
```
