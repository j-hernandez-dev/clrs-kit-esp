//! La ayuda del comando.

/// Cómo se usa, en pocas líneas.
pub const USAGE: &str = "Uso: clrs <archivo>
     clrs <orden> <archivo>

Para ver las órdenes: clrs --ayuda";

/// Los avisos de licencia de lo que lleva dentro.
pub const NOTICES: [&str; 2] = [
    include_str!("../avisos/base.txt"),
    include_str!("../avisos/ventanas.txt"),
];

const ORDERS: &str = "Uso: clrs <archivo>
     clrs <orden> <archivo> [opciones]

Órdenes:
  ejecutar   Ejecuta un programa o, si es un archivo .prueba.clrs, sus pruebas.
             Es lo que se hace si no se indica ninguna orden.
  probar     Ejecuta las pruebas de un archivo .prueba.clrs.
  compilar   Crea un archivo .clrsb, que se ejecuta igual y no necesita el código.
  exportar   Crea un ejecutable, que funciona en un equipo sin CLRS SDK.
  bytecode   Muestra las instrucciones en las que se compila un programa.
  lsp        Atiende a un editor. La ejecuta él, y no lleva archivo.
  dap        Depura los programas que pide un editor. También la ejecuta él.

Opciones:
  -o, --salida <ruta>   Dónde se crea el archivo, al compilar o exportar.
                        Si no se indica, junto al programa.
  -h, --ayuda           Muestra esta ayuda.
  -V, --version         Muestra la versión.
      --licencias       Muestra las licencias de lo que incluye.

Ejemplos:
  clrs programa.clrs
  clrs exportar programa.clrs --salida entrega/programa";

/// Toda la ayuda.
pub fn all() -> String {
    format!("CLRS SDK {}\n\n{ORDERS}", env!("CARGO_PKG_VERSION"))
}
