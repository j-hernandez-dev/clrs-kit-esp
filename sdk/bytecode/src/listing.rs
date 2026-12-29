//! Un programa compilado como texto, para ver qué ejecuta CLRS VM.

use std::fmt::Write;

use crate::program::{Constant, Function, Program};

/// Cuántas letras se muestran de una cadena.
const MAXIMUM_TEXT: usize = 40;

impl Program {
    /// Las funciones del programa con sus instrucciones, una por línea, y la línea del archivo de donde sale
    /// cada grupo.
    pub fn listing(&self) -> String {
        let mut text = String::new();

        for (index, function) in self.functions.iter().enumerate() {
            if index > 0 {
                text.push('\n');
            }
            function.list(self, index, &mut text);
        }
        text
    }
}

impl Function {
    fn list(&self, program: &Program, index: usize, text: &mut String) {
        let name = program.name_of(index);
        let mut last = None;

        let parameters = match self.parameters {
            1 => "1 parámetro".to_owned(),
            count => format!("{count} parámetros"),
        };

        writeln!(text, "{name}  ({parameters})").expect("un texto siempre admite más");
        for (index, instruction) in self.code.iter().enumerate() {
            let place = self.place_of(index);
            let note = match place {
                Some(place) if Some(place) != last => {
                    let file = program
                        .files
                        .get(place.file as usize)
                        .map_or_else(String::new, |file| format!("{file}, "));

                    format!("; {file}línea {}", place.start_line)
                }
                _ => String::new(),
            };
            let line = format!(
                "{index:>5}  {:<26} {}",
                instruction.name(),
                instruction.show(self, program).join(", ")
            );

            last = place;
            writeln!(text, "{}", format!("{line:<78}{note}").trim_end())
                .expect("un texto siempre admite más");
        }
    }
}

impl Constant {
    /// Como se escribe en CLRS.
    pub(crate) fn show(self, program: &Program) -> String {
        match self {
            Self::Null => "NULO".to_owned(),
            Self::Boolean(true) => "VERDAD".to_owned(),
            Self::Boolean(false) => "FALSO".to_owned(),
            Self::Number(number) => number.to_string(),
            Self::Function(function) => program.name_of(function.0 as usize).to_owned(),
            Self::Library(id) => program.library[usize::from(id.0)].clone(),
            Self::Type(id) => program.type_name(usize::from(id.0)).to_owned(),
            Self::Text(id) => {
                let content = &program.texts[id.0 as usize];
                let start: String = content.chars().take(MAXIMUM_TEXT).collect();
                let rest = if start.len() < content.len() {
                    "…"
                } else {
                    ""
                };

                format!("{start:?}{rest}")
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::instruction::{
        ConstantId, FunctionId, Instruction, Label, Operand, Register, TextId,
    };
    use crate::program::{Constant, Function, Mark, Place, Program};

    #[test]
    fn a_listing_shows_names_and_lines() {
        let program = Program {
            texts: vec!["<programa>".into(), "hola".into()],
            functions: vec![Function {
                constants: vec![Constant::Text(TextId(1)), Constant::Number(1.5)],
                code: vec![
                    Instruction::Add {
                        target: Register(2),
                        left: Operand::constant(ConstantId(0)).unwrap(),
                        right: Operand::constant(ConstantId(1)).unwrap(),
                    },
                    Instruction::Jump { to: Label(0) },
                ],
                marks: vec![Mark {
                    start: 0,
                    place: Place {
                        start_line: 7,
                        ..Place::default()
                    },
                }],
                ..Function::default()
            }],
            ..Program::default()
        };
        let listing = program.listing();
        let lines: Vec<_> = listing.lines().collect();

        assert_eq!(FunctionId(0).0, 0);
        assert_eq!(lines[0], "<programa>  (0 parámetros)");
        assert!(lines[1].starts_with("    0  sumar") && lines[1].ends_with("; línea 7"));
        assert!(lines[1].contains("r2, \"hola\", 1.5"));
        assert!(lines[2].ends_with("saltar                     → 0"));
    }
}
