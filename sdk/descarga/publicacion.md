**CLRS SDK** es el compilador y la máquina virtual de CLRS: ejecuta, prueba, compila y exporta programas desde la terminal, sin Node.js ni GTK.

Es una versión beta. La extensión de VS Code publicada, CLRS Kit 3.0, no la necesita ni la usa todavía.

| Sistema | Archivo | Tamaño |
| --- | --- | ---: |
| Windows 10 u 11, de 64 bits | `{{windows.nombre}}` | {{windows.tamaño}} |
| Linux de 64 bits, con glibc 2.35 o posterior (Ubuntu 22.04, Debian 12…) | `{{linux.nombre}}` | {{linux.tamaño}} |

**En Windows**, abre el archivo. El instalador no lleva todavía firma digital: si aparece «Windows protegió su PC», comprueba antes la suma del archivo, y después pulsa **Más información** y **Ejecutar de todas formas**.

**En Linux:**

```sh
tar xf {{linux.nombre}}
sh {{linux.carpeta}}/instalar.sh
```

Se instala sólo para tu usuario, sin permisos de administrador. Después, en una terminal nueva, `clrs --ayuda` explica lo que sabe hacer.

**Para quitarlo:** en Windows, desde las aplicaciones instaladas; en Linux, con `sh ~/.local/share/clrs-sdk/desinstalar.sh`.

Sumas SHA-256, que están también en `SHA256SUMS`:

```text
{{windows.suma}}  {{windows.nombre}}
{{linux.suma}}  {{linux.nombre}}
```
