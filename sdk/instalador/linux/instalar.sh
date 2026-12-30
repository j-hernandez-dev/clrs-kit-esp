#!/bin/sh
# Instala CLRS SDK sólo para quien lo ejecuta, sin permisos de administrador:
#   - los programas, en ~/.local/share/clrs-sdk;
#   - la orden clrs, como un enlace en ~/.local/bin.
# No cambia ningún archivo de configuración. Para quitarlo: sh ~/.local/share/clrs-sdk/desinstalar.sh
#
# La variable CLRS_SDK indica otra carpeta para los programas.
set -eu

# Lo que se instala. Es la misma lista que en desinstalar.sh.
archivos="bin/clrs-consola bin/clrs-ventanas bin/clrs LICENCIAS.txt LEEME.txt desinstalar.sh"

fallar() {
    printf '%s\n' "$1" >&2
    exit 1
}

principal() {
    # Puede estar escrita con una barra al final.
    HOME=${HOME%/}
    origen=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
    destino=${CLRS_SDK:-${XDG_DATA_HOME:-$HOME/.local/share}/clrs-sdk}
    ordenes=$HOME/.local/bin

    [ "$(uname -s) $(uname -m)" = "Linux x86_64" ] ||
        fallar "CLRS SDK es para Linux de 64 bits (x86-64), y este equipo es $(uname -s) $(uname -m)."
    case $destino in
        /*) ;;
        *) fallar "CLRS_SDK tiene que ser una ruta completa." ;;
    esac
    version=$("$origen/bin/clrs" --version 2>/dev/null) ||
        fallar "CLRS SDK no se puede abrir en este sistema. Necesita Ubuntu 22.04, Debian 12, Fedora 36 o uno posterior."

    # Sólo se instala sobre una versión anterior: lo demás no es suyo.
    if [ -e "$destino" ] && [ ! -f "$destino/desinstalar.sh" ] && [ -n "$(ls -A -- "$destino")" ]; then
        fallar "La carpeta $destino ya tiene otras cosas. Indica otra con la variable CLRS_SDK."
    fi

    # Se copia todo con otro nombre y se cambia al final: si no cabe, la versión anterior sigue como estaba.
    mkdir -p -- "$destino/bin" || fallar "No se pudo crear la carpeta $destino."
    for archivo in $archivos; do
        cp -- "$origen/$archivo" "$destino/$archivo.nuevo" || {
            for nuevo in $archivos; do rm -f -- "$destino/$nuevo.nuevo"; done
            rmdir -- "$destino/bin" "$destino" 2>/dev/null || true
            fallar "No se pudo escribir en $destino."
        }
    done
    for archivo in $archivos; do
        mv -f -- "$destino/$archivo.nuevo" "$destino/$archivo"
    done

    mkdir -p -- "$ordenes"
    if [ -e "$ordenes/clrs" ] && [ ! -L "$ordenes/clrs" ]; then
        printf '%s\n' "Ya hay otro programa en $ordenes/clrs, y no se ha tocado." "El de CLRS SDK es $destino/bin/clrs."
        exit 0
    fi
    ln -sfn -- "$destino/bin/clrs" "$ordenes/clrs"

    printf '%s\n' "Se instaló $version en $destino." ""
    explicar_terminal
    printf '%s\n' "" "Para quitarlo:" "  sh \"$destino/desinstalar.sh\""
}

# Dice cómo usar la orden desde una terminal.
explicar_terminal() {
    case ":$PATH:" in
        *":$ordenes:"*)
            printf '%s\n' "Ya se puede usar:" "  clrs --version"
            return
            ;;
    esac
    # Muchos sistemas añaden esa carpeta al entrar, si ya existe.
    if grep -qs '\.local/bin' "$HOME/.profile" "$HOME/.bash_profile" "$HOME/.zprofile" /etc/profile; then
        printf '%s\n' "Cierra la sesión y vuelve a entrar para usar la orden clrs."
    else
        # shellcheck disable=SC2016 # La persona copia la línea tal cual.
        printf '%s\n' "Tu terminal no busca programas en ~/.local/bin. Añade esta línea al final de ~/.profile y vuelve a entrar:" \
            '  export PATH="$HOME/.local/bin:$PATH"'
    fi
    # shellcheck disable=SC2016
    printf '%s\n' "" "Para usarla ya, sólo en esta terminal:" '  export PATH="$HOME/.local/bin:$PATH"'
}

principal
