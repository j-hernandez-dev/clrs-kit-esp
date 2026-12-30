//! El servidor para editores: `clrs lsp`. Habla LSP, el protocolo con el que un editor pide ayuda sobre un lenguaje, por la
//! entrada y la salida del comando.
//!
//! - `transport` separa los mensajes.
//! - `files` son los documentos abiertos y los archivos del disco, y `uris`, cómo se nombran en los mensajes.
//! - `server` guarda el estado y decide quién contesta a cada mensaje.
//! - `answers` pregunta a `servicio-lenguaje` y `shapes` escribe lo que contesta como lo espera un editor.
//! - `own` es lo que no está en LSP: el árbol del programa y el catálogo de las bibliotecas.

mod answers;
mod files;
mod own;
mod server;
mod shapes;
mod transport;
mod uris;

pub use server::serve;
