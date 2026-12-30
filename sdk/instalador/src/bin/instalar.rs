//! El instalador de CLRS SDK.
#![windows_subsystem = "windows"]

use std::process::ExitCode;

#[cfg(windows)]
fn main() -> ExitCode {
    /// Lo que se instala. Lo prepara `empaquetar`.
    const PACKAGE: &[u8] = include_bytes!(env!("CLRS_SDK_PAQUETE"));

    instalador::installation::install(PACKAGE, std::env::args_os().skip(1))
}

#[cfg(not(windows))]
fn main() -> ExitCode {
    eprintln!("{}", instalador::ONLY_WINDOWS);
    ExitCode::FAILURE
}
