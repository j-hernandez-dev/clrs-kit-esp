//! Un programa dentro de un ejecutable.
//!
//! Va al final, detrás de todo lo demás, y el sistema no lo mira: el ejecutable se abre igual. Después del bytecode están su
//! longitud y una marca, que es lo primero que se busca al abrirlo.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};

use bytecode::Program;

/// Lo último de un ejecutable que lleva un programa.
const MARK: &[u8; 16] = b"CLRS-PROGRAMA-01";
/// Lo que ocupan la longitud y la marca.
const TAIL: usize = 8 + MARK.len();

/// Añade un programa a un ejecutable.
pub fn attach(executable: &mut Vec<u8>, program: &Program) {
    let bytes = program.to_bytes();

    executable.extend_from_slice(&bytes);
    executable.extend_from_slice(&(bytes.len() as u64).to_le_bytes());
    executable.extend_from_slice(MARK);
}

/// El programa que lleva este ejecutable. Nada, si no lleva ninguno.
pub fn own_program() -> Result<Option<Program>, String> {
    let bytes = std::env::current_exe()
        .and_then(File::open)
        .and_then(read_attached)
        .map_err(|error| format!("No se pudo leer el programa de este ejecutable: {error}"))?;

    bytes
        .map(|bytes| Program::from_bytes(&bytes).map_err(|error| error.to_string()))
        .transpose()
}

fn read_attached(mut executable: impl Read + Seek) -> io::Result<Option<Vec<u8>>> {
    let end = executable.seek(SeekFrom::End(0))?;
    let Some(tail_start) = end.checked_sub(TAIL as u64) else {
        return Ok(None);
    };
    let mut length = [0; 8];
    let mut mark = [0; MARK.len()];

    executable.seek(SeekFrom::Start(tail_start))?;
    executable.read_exact(&mut length)?;
    executable.read_exact(&mut mark)?;
    if &mark != MARK {
        return Ok(None);
    }

    let length = u64::from_le_bytes(length);
    let start = tail_start
        .checked_sub(length)
        .ok_or(io::ErrorKind::InvalidData)?;
    let mut bytes = vec![0; usize::try_from(length).map_err(|_| io::ErrorKind::InvalidData)?];

    executable.seek(SeekFrom::Start(start))?;
    executable.read_exact(&mut bytes)?;
    Ok(Some(bytes))
}

/// Hace que Windows abra una consola con un ejecutable que normalmente no la tiene. Dice si era uno de ésos.
///
/// Hace falta si el programa pide datos: sin consola no habría dónde escribirlos.
pub fn show_console(executable: &mut [u8]) -> bool {
    const WINDOWS: [u8; 2] = 2_u16.to_le_bytes();
    const CONSOLE: [u8; 2] = 3_u16.to_le_bytes();
    /// Dónde dice el archivo en qué lugar está su cabecera.
    const HEADER_PLACE: usize = 0x3C;
    /// Dónde está, en ella, la clase de programa que es.
    const SUBSYSTEM: usize = 4 + 20 + 68;

    let place = |executable: &[u8]| {
        let start = executable.get(HEADER_PLACE..HEADER_PLACE + 4)?;
        let start = u32::from_le_bytes(start.try_into().ok()?) as usize;
        let is_header = executable.get(start..start + 4)? == b"PE\0\0";
        let place = start + SUBSYSTEM;

        (is_header && executable.get(place..place + 2)? == WINDOWS).then_some(place)
    };

    place(executable).is_some_and(|place| {
        executable[place..place + 2].copy_from_slice(&CONSOLE);
        true
    })
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use super::*;

    #[test]
    fn a_program_is_found_at_the_end() {
        let program = Program {
            files: vec!["programa.clrs".to_owned()],
            ..Program::default()
        };
        let mut executable = b"todo lo demas".to_vec();

        assert_eq!(read_attached(Cursor::new(&executable)).unwrap(), None);
        attach(&mut executable, &program);
        assert_eq!(
            read_attached(Cursor::new(&executable)).unwrap(),
            Some(program.to_bytes())
        );
        // A medio descargar, no está.
        executable.pop();
        assert_eq!(read_attached(Cursor::new(&executable)).unwrap(), None);
        assert_eq!(read_attached(Cursor::new(b"")).unwrap(), None);
    }

    #[test]
    fn a_wrong_length_is_an_error() {
        let mut executable = vec![0; 4];

        executable.extend_from_slice(&u64::MAX.to_le_bytes());
        executable.extend_from_slice(MARK);
        assert!(read_attached(Cursor::new(&executable)).is_err());
    }

    #[test]
    fn only_a_windows_program_changes_its_kind() {
        let mut executable = vec![0; 0x3C];

        executable.extend_from_slice(&0x40_u32.to_le_bytes());
        executable.extend_from_slice(b"PE\0\0");
        executable.resize(0x40 + 4 + 20 + 68, 0);
        executable.extend_from_slice(&[2, 0]);
        assert!(show_console(&mut executable));
        assert_eq!(executable.last_chunk(), Some(&[3, 0]));
        // Ya la tiene.
        assert!(!show_console(&mut executable));
        assert!(!show_console(&mut b"\x7fELF".repeat(40)));
        assert!(!show_console(&mut []));
    }
}
