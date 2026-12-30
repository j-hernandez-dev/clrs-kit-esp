//! El `PATH`: las carpetas donde una terminal busca las órdenes, separadas por `;`.

/// Añade una carpeta al final. Nada, si ya está.
pub fn add(path: &str, folder: &str) -> Option<String> {
    if find(path, folder).is_some() {
        return None;
    }
    // Si terminaba en `;` se deja así: al quitarla vuelve a quedar como estaba.
    Some(if path.is_empty() {
        folder.to_owned()
    } else if path.ends_with(';') {
        format!("{path}{folder};")
    } else {
        format!("{path};{folder}")
    })
}

/// Quita una carpeta, las veces que esté. Nada, si no está.
pub fn remove(path: &str, folder: &str) -> Option<String> {
    let mut rest = path.to_owned();

    while let Some((start, end)) = find(&rest, folder) {
        // Con uno de los `;` que la separan de las demás.
        let (start, end) = if end < rest.len() {
            (start, end + 1)
        } else {
            (start.saturating_sub(1), end)
        };

        rest.replace_range(start..end, "");
    }
    (rest != path).then_some(rest)
}

/// Dónde está una carpeta. Windows no distingue las mayúsculas, ni si termina en `\`.
fn find(path: &str, folder: &str) -> Option<(usize, usize)> {
    let simple = |folder: &str| {
        folder
            .trim()
            .trim_matches('"')
            .trim_end_matches('\\')
            .to_lowercase()
    };
    let wanted = simple(folder);
    let mut start = 0;

    path.split(';').find_map(|entry| {
        let own = (start, start + entry.len());

        start = own.1 + 1;
        (simple(entry) == wanted).then_some(own)
    })
}

#[cfg(test)]
mod tests {
    use super::{add, remove};

    const FOLDER: &str = r"C:\Users\ana\CLRS SDK\bin";

    #[test]
    fn a_folder_is_added_once_and_leaves_no_trace() {
        for path in [
            "",
            r"C:\Windows",
            r"C:\Windows;",
            r"%USERPROFILE%\bin;C:\Windows;;D:\x",
        ] {
            let with = add(path, FOLDER).unwrap();

            assert!(with.contains(FOLDER) && with.starts_with(path), "{with}");
            assert_eq!(add(&with, FOLDER), None);
            assert_eq!(remove(&with, FOLDER).as_deref(), Some(path));
        }
    }

    #[test]
    fn a_folder_is_recognized_however_it_is_written() {
        for own in [
            r"c:\users\ANA\clrs sdk\BIN",
            r"C:\Users\ana\CLRS SDK\bin\",
            "\"C:\\Users\\ana\\CLRS SDK\\bin\"",
        ] {
            let path = format!(r"C:\a;{own};D:\b");

            assert_eq!(add(&path, FOLDER), None, "{own}");
            assert_eq!(remove(&path, FOLDER).as_deref(), Some(r"C:\a;D:\b"));
        }
    }

    #[test]
    fn only_that_folder_is_removed() {
        let path = r"C:\Users\ana\CLRS SDK\bin2;C:\Users\ana\CLRS SDK";

        assert_eq!(remove(path, FOLDER), None);

        let twice = format!("{FOLDER};{path};{FOLDER}");

        assert_eq!(remove(&twice, FOLDER).as_deref(), Some(path));
    }
}
