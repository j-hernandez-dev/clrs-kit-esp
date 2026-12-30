//! El instalador de CLRS SDK para Windows. Instala sólo para quien lo ejecuta, sin permisos de administrador, y no cambia nada sin
//! decirlo antes.
//!
//! Son tres programas: `instalar`, que lleva dentro el SDK; `desinstalar`, que queda instalado con él, y `empaquetar`, que prepara lo
//! que lleva el primero. En Linux basta un guion: ver `linux/`.
//!
//! - `arguments` lee lo que se pide y `installation` lo hace.
//! - `archive` son los archivos que se instalan, y `folder` los pone y los quita.
//! - `search_path` añade una carpeta al `PATH` y la quita.
//! - `registry`, `dialog` y `compression` son lo que se pide a Windows.

pub mod archive;
pub mod arguments;
#[cfg(windows)]
pub mod compression;
#[cfg(windows)]
pub mod dialog;
pub mod folder;
#[cfg(windows)]
pub mod installation;
#[cfg(windows)]
pub mod registry;
pub mod search_path;

/// La versión que se instala.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// Lo que se dice si se ejecuta en otro sistema.
#[cfg(not(windows))]
pub const ONLY_WINDOWS: &str =
    "Este instalador es para Windows. En Linux se instala con «sh instalar.sh».";
