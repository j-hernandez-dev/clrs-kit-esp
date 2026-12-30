//! Cómo se explica cada nombre, los del programa y los de las bibliotecas.

use std::fmt::Write;

use catalogo::memory::{Layout, Type};
use catalogo::{Cost, Help, Library, help_for};
use clrsc::Token;

use crate::reading::{Name, NameId, NameKind, Reading};

/// Las palabras de CLRS y qué hace cada una.
pub const WORDS: [(&str, &str); 17] = [
    ("si", "Inicia una estructura condicional."),
    ("sino", "Inicia una rama alternativa."),
    ("mientras", "Inicia un ciclo condicional."),
    ("para", "Inicia un ciclo controlado por una variable."),
    (
        "hasta",
        "Indica el límite ascendente de un ciclo para; avanza de 1 en 1 salvo que se indique un paso.",
    ),
    (
        "bajahasta",
        "Indica el límite descendente de un ciclo para; retrocede de 1 en 1 salvo que se indique un paso.",
    ),
    (
        "paso",
        "Indica de cuánto en cuánto avanza un ciclo para: un número mayor que cero. La dirección la dan hasta o \
         bajahasta.",
    ),
    (
        "incluir",
        "Incluye en la cabecera otro archivo .clrs o una biblioteca, como «clrs.lib.std»: sus nombres quedan \
         disponibles en este archivo.",
    ),
    ("retornar", "Devuelve un valor desde una función."),
    ("leer", "Lee un valor desde la entrada estándar."),
    ("escribir", "Escribe valores en la salida estándar."),
    ("y", "Operador lógico de conjunción."),
    ("o", "Operador lógico de disyunción."),
    ("no", "Operador lógico de negación."),
    ("VERDAD", "Valor lógico verdadero."),
    ("FALSO", "Valor lógico falso."),
    ("NULO", "Representa la ausencia de un valor."),
];

/// `Nombre(a, b[])`.
pub fn signature_of(name: &Name) -> String {
    signature(&name.text, &name.parameters)
}

fn signature(name: &str, parameters: &[String]) -> String {
    format!("{name}({})", parameters.join(", "))
}

/// Dónde se declara algo.
pub fn describe_place(name: &Name) -> String {
    let file = name
        .file
        .as_ref()
        .map_or_else(String::new, |file| format!("{file}, "));

    format!(
        "Definición: {file}línea {}.",
        name.token.location.start_line
    )
}

/// Qué es un nombre.
pub fn describe_name(reading: &Reading, name: &Name) -> String {
    let owner = &name.owner;

    match name.kind {
        NameKind::Structure => {
            let file = name
                .file
                .as_ref()
                .map_or_else(String::new, |file| format!(" declarada en {file}"));
            let size = measure(reading, name).map_or_else(String::new, |bytes| {
                let unit = if bytes == 1 { "byte" } else { "bytes" };

                format!(" Cada una ocupa {bytes} {unit}.")
            });

            format!("Estructura{file}.{size}")
        }
        NameKind::Function => name.file.as_ref().map_or_else(
            || "Función declarada en este documento.".to_owned(),
            |file| format!("Función declarada en {file}."),
        ),
        NameKind::Method => {
            let file = name
                .file
                .as_ref()
                .map_or_else(String::new, |file| format!(", declarado en {file}"));

            format!("Método de {owner}{file}.")
        }
        NameKind::Parameter if name.is_receiver => {
            format!("La estructura con la que se llamó a este método de {owner}.")
        }
        NameKind::Parameter => format!("Parámetro de {owner}."),
        NameKind::Variable | NameKind::Field => {
            "Variable declarada mediante su primera asignación; existe hasta el final de su bloque."
                .to_owned()
        }
    }
}

/// Los bytes que ocupa una estructura. Nada, si algún campo no tiene todavía un tipo.
fn measure(reading: &Reading, structure: &Name) -> Option<u32> {
    let types: Vec<_> = structure
        .fields
        .iter()
        .map(|&field| Type::from_name(&reading.name(field).value_type))
        .collect::<Option<_>>()?;

    (!types.is_empty()).then(|| Layout::of(types).size)
}

/// La estructura entera, como se declara, sin sus métodos.
pub fn describe_structure(reading: &Reading, structure: &Name) -> String {
    let mut text = structure.text.clone();

    for &field in &structure.fields {
        write!(text, "\n    {}", describe_field(reading.name(field)))
            .expect("un texto siempre admite más");
    }
    text
}

fn describe_field(field: &Name) -> String {
    if field.value_type.is_empty() {
        field.text.clone()
    } else {
        format!("{}: {}", field.text, field.value_type)
    }
}

/// Un campo con su tipo, o un método con sus parámetros.
fn describe_member(member: &Name) -> String {
    if member.kind == NameKind::Method {
        signature_of(member)
    } else {
        describe_field(member)
    }
}

/// Los que tienen el mismo nombre pueden ser de varias estructuras, y distintos en cada una.
pub fn describe_member_signature(members: &[&Name]) -> String {
    let first = members[0];
    let signature = describe_member(first);

    if members
        .iter()
        .any(|member| describe_member(member) != signature)
    {
        first.text.clone()
    } else if first.kind == NameKind::Method && members.len() == 1 {
        format!("{}.{signature}", first.owner)
    } else {
        signature
    }
}

/// De qué estructuras son unos campos o unos métodos con el mismo nombre.
pub fn describe_members(members: &[&Name]) -> String {
    let kind = if members[0].kind == NameKind::Method {
        "Método"
    } else {
        "Campo"
    };
    let describe = |member: &Name| format!("{}. {}", member.owner, describe_place(member));

    if let [only] = members {
        return format!("{kind} de {}", describe(only));
    }

    let mut text = format!("{kind} de {} estructuras:\n", members.len());

    for member in members {
        write!(
            text,
            "\n- `{}` de {}",
            describe_member(member),
            describe(member)
        )
        .expect("un texto siempre admite más");
    }
    text
}

/// Los parámetros que tienen en el mismo sitio todos los métodos con un nombre: cuál es se sabe al ejecutar.
pub fn common_parameters(members: &[&Name]) -> Vec<String> {
    let [first, others @ ..] = members else {
        return Vec::new();
    };

    first
        .parameters
        .iter()
        .enumerate()
        .take_while(|(index, parameter)| {
            others
                .iter()
                .all(|other| other.parameters.get(*index) == Some(parameter))
        })
        .map(|(_, parameter)| parameter.clone())
        .collect()
}

/// Los nombres de una lectura.
pub fn names_of<'a>(reading: &'a Reading, ids: &[NameId]) -> Vec<&'a Name> {
    ids.iter().map(|&id| reading.name(id)).collect()
}

// ---- Las bibliotecas

/// Qué hace una función de biblioteca, qué devuelve y cuánto cuesta.
pub fn describe_library_function(help: &Help) -> String {
    let text = format!("{}\n\nDevuelve: **{}**.", help.documentation, help.returns);

    match help.cost {
        None => text,
        Some(Cost::Order(order)) => format!("{text} Costo declarado: **{order}**."),
        Some(Cost::Work(formula, detail)) => format!(
            "{text}\n\nCosto directo (modelo GUI): **{formula}**. {detail} No incluye espera humana, renderizado \
             nativo ni el cuerpo de callbacks."
        ),
    }
}

/// A qué biblioteca pertenece algo, y si el archivo la incluye.
pub fn describe_library(library: Library, is_included: bool) -> String {
    let rest = if is_included {
        "."
    } else {
        ", que este archivo no incluye."
    };

    format!("Biblioteca: `{}`{rest}", library.name())
}

/// La firma de la función a la que se llama.
pub struct Signature {
    pub label: String,
    pub parameters: Vec<String>,
    /// Qué es cada parámetro. Vacío, si basta con sus nombres.
    pub parameter_help: &'static [String],
    pub documentation: String,
}

/// La firma de la función que nombra una llamada: la del programa o la de una biblioteca.
pub fn find_signature(reading: &Reading, callee: &Token) -> Option<Signature> {
    let text = reading.text(callee);

    if reading.is_member_name(callee) {
        let methods = names_of(reading, &reading.members_for(callee));

        if methods.is_empty() {
            return None;
        }

        let parameters = common_parameters(&methods);

        return Some(Signature {
            label: signature(text, &parameters),
            parameters,
            parameter_help: &[],
            documentation: describe_members(&methods),
        });
    }

    if let Some(name) = reading.find(callee) {
        let name = reading.name(name);

        return (name.kind == NameKind::Function).then(|| Signature {
            label: signature_of(name),
            parameters: name.parameters.clone(),
            parameter_help: &[],
            documentation: describe_name(reading, name),
        });
    }

    let help = help_for(text)?;

    Some(Signature {
        label: help.signature.clone(),
        parameters: catalogo::find_function(text)?
            .parameters
            .iter()
            .map(|parameter| parameter.name.to_owned())
            .collect(),
        parameter_help: &help.parameters,
        documentation: describe_library_function(help),
    })
}
