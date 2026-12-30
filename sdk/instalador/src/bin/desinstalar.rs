//! El desinstalador de CLRS SDK. Se instala con él.
#![windows_subsystem = "windows"]

use std::process::ExitCode;

#[cfg(windows)]
fn main() -> ExitCode {
    instalador::installation::uninstall(std::env::args_os().skip(1))
}

#[cfg(not(windows))]
fn main() -> ExitCode {
    eprintln!("{}", instalador::ONLY_WINDOWS);
    ExitCode::FAILURE
}
