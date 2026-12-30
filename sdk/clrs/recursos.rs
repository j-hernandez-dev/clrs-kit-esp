// Los recursos de un ejecutable de Windows: su icono, su manifiesto y lo que se lee en sus propiedades. Lo usa el `build.rs` de cada
// programa.

/// Las clases de recurso de Windows que se usan.
const ICON: u16 = 3;
const ICON_GROUP: u16 = 14;
const VERSION: u16 = 16;
const MANIFEST: u16 = 24;

/// El icono y el manifiesto, como los entiende el enlazador de Microsoft: así no hace falta su compilador de recursos.
fn icon_and_manifest(icon: &[u8], manifest: &[u8]) -> Vec<u8> {
    let number = |at: usize| u16::from_le_bytes([icon[at], icon[at + 1]]);
    let long = |at: usize| {
        u32::from_le_bytes([icon[at], icon[at + 1], icon[at + 2], icon[at + 3]]) as usize
    };
    // Un `.res` empieza con un recurso vacío.
    let mut file = Vec::new();
    let mut group = icon[..6].to_vec();

    add(&mut file, 0, 0, &[]);
    for image in 0..number(4) {
        // Cada dibujo del icono es un recurso, y el grupo dice cuáles son.
        let entry = 6 + 16 * usize::from(image);
        let (size, start) = (long(entry + 8), long(entry + 12));

        add(&mut file, ICON, image + 1, &icon[start..start + size]);
        group.extend_from_slice(&icon[entry..entry + 12]);
        group.extend_from_slice(&(image + 1).to_le_bytes());
    }
    add(&mut file, ICON_GROUP, 1, &group);
    add(&mut file, MANIFEST, 1, manifest);
    file
}

/// Lo que se lee en las propiedades de un programa: qué es, de qué producto y su versión.
fn description(name: &str, version: &str) -> Vec<u8> {
    // Lo que va detrás de un guion, como `beta.1`, no cabe en números.
    let mut numbers = version
        .split('-')
        .next()
        .unwrap_or_default()
        .split('.')
        .map(|number| number.parse::<u16>().unwrap_or(0));
    let mut next = || numbers.next().unwrap_or(0);
    let (major, minor, patch) = (next(), next(), next());
    let mut fixed = Vec::new();

    for number in [
        0xFEEF_04BD_u32,
        0x0001_0000,
        u32::from(major) << 16 | u32::from(minor),
        u32::from(patch) << 16,
        u32::from(major) << 16 | u32::from(minor),
        u32::from(patch) << 16,
        0x3F,
        0,
        // Un programa para Windows.
        0x0004_0004,
        1,
        0,
        0,
        0,
    ] {
        fixed.extend_from_slice(&number.to_le_bytes());
    }

    let texts: Vec<_> = [
        ("CompanyName", "j-hernandez-dev"),
        ("FileDescription", name),
        ("FileVersion", version),
        ("LegalCopyright", "© 2026 j-hernandez-dev. Licencia MIT"),
        ("ProductName", "CLRS SDK"),
        ("ProductVersion", version),
    ]
    .into_iter()
    .map(|(key, text)| node(key, &wide(text), true, &[]))
    .collect();
    // Español, en Unicode.
    let table = node("0C0A04B0", &[], true, &texts);
    let language = node("Translation", &[0x0A, 0x0C, 0xB0, 0x04], false, &[]);
    let content = node(
        "VS_VERSION_INFO",
        &fixed,
        false,
        &[
            node("StringFileInfo", &[], true, &[table]),
            node("VarFileInfo", &[], true, &[language]),
        ],
    );
    let mut file = Vec::new();

    add(&mut file, 0, 0, &[]);
    add(&mut file, VERSION, 1, &content);
    file
}

/// Una pieza de esa descripción, con las que contiene. Cada una empieza en un múltiplo de cuatro.
fn node(key: &str, value: &[u8], is_text: bool, inside: &[Vec<u8>]) -> Vec<u8> {
    let size = if is_text { value.len() / 2 } else { value.len() };
    let mut bytes = vec![0; 2];

    bytes.extend_from_slice(&(size as u16).to_le_bytes());
    bytes.extend_from_slice(&u16::from(is_text).to_le_bytes());
    bytes.extend(wide(key));
    for part in std::iter::once(value).chain(inside.iter().map(Vec::as_slice)) {
        if !part.is_empty() {
            bytes.resize(bytes.len().next_multiple_of(4), 0);
            bytes.extend_from_slice(part);
        }
    }

    let length = (bytes.len() as u16).to_le_bytes();

    bytes[..2].copy_from_slice(&length);
    bytes
}

/// Un texto como lo escribe Windows, con su cero al final.
fn wide(text: &str) -> Vec<u8> {
    text.encode_utf16()
        .chain([0])
        .flat_map(u16::to_le_bytes)
        .collect()
}

fn add(file: &mut Vec<u8>, kind: u16, name: u16, content: &[u8]) {
    const HEADER: u32 = 32;

    for number in [content.len() as u32, HEADER] {
        file.extend_from_slice(&number.to_le_bytes());
    }
    for number in [0xFFFF, kind, 0xFFFF, name] {
        file.extend_from_slice(&number.to_le_bytes());
    }
    // Su versión, sus características y su idioma: no importan.
    file.extend_from_slice(&[0; 16]);
    file.extend_from_slice(content);
    file.resize(file.len().next_multiple_of(4), 0);
}
