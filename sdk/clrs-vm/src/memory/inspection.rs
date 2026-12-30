//! Un puntero como lo enseñan las pruebas: a qué apunta, o por qué ya no lleva a ningún sitio.

use catalogo::memory::{COMPARE, RESIZE};

use super::Memory;
use super::loans::End;
use super::pointers::{Cause, Pointer};

impl Memory {
    /// `0x1010 → Nodo (dueño)`, o `0x1010 (liberado en la línea 4)`.
    pub fn describe_pointer(&self, pointer: &Pointer) -> String {
        let address = self.address_text(pointer);

        if let Some(end) = self.describe_end(pointer) {
            return format!("{address} ({end})");
        }

        let (index, count) = (pointer.index, self.length_of(pointer));
        let shape = self.describe_shape(pointer, count);

        if index < 0 || index >= count {
            let place = if index == count {
                "justo después de"
            } else {
                "fuera de"
            };

            return format!("{address} ({place} {shape})");
        }

        let element = if index == 0 {
            String::new()
        } else {
            format!(", elemento {index}")
        };

        format!(
            "{address} → {shape}{element}{}",
            self.describe_role(pointer)
        )
    }

    /// `Nodo[3], reservado en la línea 4, con dueño`. El puntero es a su comienzo.
    pub(super) fn describe_block(&self, pointer: &Pointer) -> String {
        let origin = self.origin_of(pointer);
        let shape = self.describe_shape(pointer, self.length_of(pointer));
        let mut text = format!("{shape}, reservado en {}", self.describe_line(origin.line));

        if origin.is_shared {
            text.push_str(&match self.blocks.owners(pointer.block) {
                1 => ", con un dueño".to_owned(),
                owners => format!(", con {owners} dueños"),
            });
        } else if origin.is_owned {
            text.push_str(", con dueño");
        }
        if let Some((_, usage)) = self.blocks.usage_of(pointer.block) {
            if usage.writer.is_some() {
                text.push_str(", prestado para escribir");
            } else if usage.readers > 0 {
                text.push_str(", prestado para leer");
            }
        }
        text
    }

    /// `Nodo`, `Entero32[5]` o `campo «clave»`.
    fn describe_shape(&self, pointer: &Pointer, count: i64) -> String {
        if let Some(field) = pointer.field() {
            return format!("campo «{}»", self.part_name(pointer, field));
        }

        let name = &self.kind_of(pointer).name;

        if count == 1 {
            name.clone()
        } else {
            format!("{name}[{count}]")
        }
    }

    /// Qué puede hacer un puntero con su bloque. En la memoria manual no hay nada que decir.
    fn describe_role(&self, pointer: &Pointer) -> String {
        if pointer.is_weak {
            return " (referencia débil)".to_owned();
        }
        if let Some(loan) = pointer.loan {
            let loan = self.loans.get(loan);

            return format!(
                " ({}, para {})",
                if loan.is_method {
                    "en uso por el método"
                } else {
                    "préstamo"
                },
                if loan.is_mutable { "escribir" } else { "leer" }
            );
        }

        let origin = self.origin_of(pointer);

        if !origin.is_owned {
            return String::new();
        }
        match self.blocks.owners(pointer.block) {
            owners if origin.is_shared && owners > 1 => format!(" (uno de sus {owners} dueños)"),
            _ => " (dueño)".to_owned(),
        }
    }

    /// Por qué un puntero ya no sirve, en pocas palabras.
    pub(super) fn describe_end(&self, pointer: &Pointer) -> Option<String> {
        if let Some(End::At(line)) = pointer.loan.map(|loan| self.loans.get(loan).end) {
            return Some(match line {
                None => "préstamo terminado".to_owned(),
                line => format!("préstamo terminado en {}", self.describe_line(line)),
            });
        }

        let ending = self.ending_of(pointer)?;
        let line = self.describe_line(ending.line);

        Some(match ending.cause {
            Cause::Resized => format!("bloque anterior a «{RESIZE}», en {line}"),
            Cause::Moved => format!("transferido en {line}"),
            Cause::Left => format!("dejó de ser dueño {}", self.describe_leaving(ending)),
            Cause::Released | Cause::Ended => format!(
                "liberado {}",
                self.describe_release(self.is_shared(pointer), ending)
            ),
        })
    }

    /// Qué distingue a dos punteros que no son iguales.
    pub fn explain_different(&self, expected: &Pointer, actual: &Pointer) -> String {
        let places = if self.are_together(expected, actual) {
            "Son dos sitios distintos del mismo bloque.".to_owned()
        } else {
            let line = |pointer| self.describe_line(self.origin_of(pointer).line);

            format!(
                "El esperado se reservó en {} y el obtenido, en {}.",
                line(expected),
                line(actual)
            )
        };

        format!(
            "{places} Dos punteros son iguales si apuntan al mismo sitio: «{COMPARE}» compara lo que contienen."
        )
    }
}
