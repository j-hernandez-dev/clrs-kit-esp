#!/bin/sh
# Quita CLRS SDK: sus programas y la orden clrs. Los programas que hayas escrito o exportado no se tocan.
set -eu

# Lo que se instaló. Lo que haya puesto la persona en su carpeta se queda.
archivos="bin/clrs-consola bin/clrs-ventanas bin/clrs LICENCIAS.txt LEEME.txt desinstalar.sh"

# Todo va en una función: así ya se leyó entero cuando se borra.
principal() {
    carpeta=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
    enlace=${HOME%/}/.local/bin/clrs

    if [ ! -x "$carpeta/bin/clrs" ] || [ -e "$carpeta/instalar.sh" ]; then
        printf '%s\n' "En $carpeta no hay ninguna instalación de CLRS SDK." >&2
        exit 1
    fi
    # Se mira a qué archivo lleva, y no cómo está escrito: puede llegar por otro camino.
    if [ -L "$enlace" ] && [ "$enlace" -ef "$carpeta/bin/clrs" ]; then
        rm -f -- "$enlace"
    fi
    cd /
    for archivo in $archivos; do
        rm -f -- "$carpeta/$archivo"
    done
    rmdir -- "$carpeta/bin" "$carpeta" 2>/dev/null || true

    if [ -e "$carpeta" ]; then
        printf '%s\n' "CLRS SDK ya no está instalado. En $carpeta quedan archivos que no eran suyos."
    else
        printf '%s\n' "CLRS SDK ya no está instalado."
    fi
}

principal
exit
