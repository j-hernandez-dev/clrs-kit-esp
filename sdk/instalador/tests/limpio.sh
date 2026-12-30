#!/bin/sh
# Instala CLRS SDK en un Linux recién instalado, lo usa y lo quita. Se ejecuta dentro de un contenedor, como una persona sin permisos:
#   limpio.sh <carpeta con el paquete ya extraído>
set -eu

paquete=$1
HOME=$(mktemp -d)
export HOME
cd "$HOME"

comprobar() {
    descripcion=$1
    shift
    "$@" || {
        echo "Falla: $descripcion" >&2
        exit 1
    }
    echo "✓ $descripcion"
}

sh "$paquete/instalar.sh"
PATH="$HOME/.local/bin:$PATH"
comprobar "la terminal encuentra clrs" clrs --version
printf 'x = 0\nleer x\nescribir "Doble:", x * 2\n' > doble.clrs
comprobar "ejecuta un programa" sh -c 'echo 21 | clrs doble.clrs | grep -q "Doble: 42"'
clrs exportar doble.clrs > /dev/null
comprobar "exporta un ejecutable, que funciona" test "$(echo 21 | ./doble)" = "> Doble: 42"
sh "$paquete/instalar.sh" > /dev/null
comprobar "se vuelve a instalar" clrs --version
sh "$HOME/.local/share/clrs-sdk/desinstalar.sh"
comprobar "no queda su carpeta" test ! -e "$HOME/.local/share/clrs-sdk"
comprobar "no queda la orden" test ! -L "$HOME/.local/bin/clrs"
comprobar "lo exportado sigue funcionando sin él" test "$(echo 21 | ./doble)" = "> Doble: 42"
