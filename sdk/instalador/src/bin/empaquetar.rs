//! Prepara lo que lleva dentro el instalador: `empaquetar <carpeta> <archivo>`.

use std::process::ExitCode;

#[cfg(windows)]
fn main() -> ExitCode {
    use std::path::Path;

    use instalador::archive::{collect, join};
    use instalador::compression::compress;

    let arguments: Vec<_> = std::env::args_os().skip(1).collect();
    let [folder, output] = arguments.as_slice() else {
        eprintln!("Uso: empaquetar <carpeta> <archivo>");
        return ExitCode::from(2);
    };
    let result = collect(Path::new(folder))
        .map_err(|error| error.to_string())
        .and_then(|files| {
            let packed = compress(&join(&files)).map_err(|error| error.to_string())?;

            std::fs::write(output, &packed).map_err(|error| error.to_string())?;
            Ok((files.len(), packed.len()))
        });

    match result {
        Ok((count, size)) => {
            println!("{count} archivos, {size} bytes.");
            ExitCode::SUCCESS
        }
        Err(problem) => {
            eprintln!("No se pudo empaquetar {}: {problem}", folder.display());
            ExitCode::FAILURE
        }
    }
}

#[cfg(not(windows))]
fn main() -> ExitCode {
    eprintln!("{}", instalador::ONLY_WINDOWS);
    ExitCode::FAILURE
}
