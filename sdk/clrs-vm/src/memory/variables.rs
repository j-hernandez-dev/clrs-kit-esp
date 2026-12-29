//! Las variables que son dueñas de un bloque, o que lo tienen prestado: cuándo se libera o termina el préstamo, y qué usos
//! lo copiarían sin querer.
//!
//! Lo que da una función no tiene dueño todavía: lo será quien lo guarde. El compilador sabe qué expresiones pueden dar un
//! bloque con propiedad, y sólo en ésas usa lo que hay aquí.

use bytecode::Line;
use catalogo::memory::{CLONE, LEND, LEND_MUTABLE, SHARE, TRANSFER, WEAKEN};

use super::errors::{MANUAL_HOLDER, explain_stored_loan};
use super::loans::LoanRef;
use super::names::Name;
use super::pointers::{Cause, Detail, Holder, Pointer};
use super::{Checked, Memory};
use crate::heap::Heap;
use crate::value::Value;

const ARRAY_HOLDER: &str = "Un arreglo no puede ser dueño de un bloque, porque no tiene un final donde liberarlo. \
     Guárdalo en una variable, o en un campo o una posición de un bloque con propiedad.";

/// Dónde se quiere guardar lo que hay en otro sitio.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Destination {
    Variable,
    /// En una posición o en un campo de lo que tiene una variable, o de algo que no se sabe.
    Place(Value),
}

/// Lo que termina a la vez: el nombre de su variable, si es de una, y su valor.
pub(crate) type Holding<'a> = (Option<&'a str>, Value);

impl Memory {
    /// Un dueño o un préstamo. Lo demás se copia sin más.
    #[inline]
    fn view_owned(&self, value: Value) -> Option<Pointer> {
        self.view(value)
            .filter(|pointer| self.is_owner(pointer) || self.is_borrowed(pointer))
    }

    /// Qué sigue prestado de lo que tiene un dueño, y si es algo que posee.
    fn pending_loan(&self, pointer: &Pointer) -> Option<(LoanRef, bool)> {
        if !self.is_owner(pointer) || self.loans.are_none() || self.ending_of(pointer).is_some() {
            return None;
        }
        self.ending_loan(pointer.block)
            .map(|loan| (loan, self.loans.get(loan).block != pointer.block))
    }

    /// `event` es qué le pasa al dueño y `subject`, cómo se llama a su bloque.
    fn explain_lent(&self, event: &str, subject: &str, (loan, is_part): (LoanRef, bool)) -> String {
        let loan = self.loans.get(loan);
        let line = self.describe_line(loan.line);
        let subject = if is_part { "algo que posee" } else { subject };
        let start = if subject.is_empty() {
            event.to_owned()
        } else {
            format!("{event} {subject}")
        };

        if loan.is_method {
            format!(
                "{start} tiene en marcha el método que se llamó en {line}. \
                 Un método no puede durar más que el dueño."
            )
        } else {
            format!(
                "{start} sigue prestado desde {line}. Un préstamo no puede durar más que el dueño."
            )
        }
    }

    /// Un valor que nadie guarda ya. Si dejó de ser dueño, o el préstamo ya terminó, no hace nada.
    pub fn end_value(&mut self, value: Value) {
        let Some(pointer) = self.view(value) else {
            return;
        };

        if self.is_owner(&pointer) {
            self.drop_owner(&pointer);
        } else if self.is_borrowed(&pointer) {
            self.end_loan(&pointer);
        }
    }

    /// Una variable cambia de valor: si tenía otro bloque, se libera, y si era un préstamo, termina. Da el valor como queda
    /// en ella.
    pub fn set_variable(&mut self, previous: Value, value: Value, name: &str) -> Checked<Value> {
        if let Some(pointer) = self.view(previous)
            && let Some(loan) = self.pending_loan(&pointer)
        {
            let event = format!("«{name}» recibe otro valor, y");

            return Err(self.explain_lent(&event, "su bloque", loan));
        }

        let value = self.hold_variable(value)?;

        self.end_value(previous);
        Ok(value)
    }

    /// Una variable guarda un valor. Si es un dueño, desde ahora se distingue de cualquier otro puntero al mismo bloque: así
    /// se sabe cuál pasó la propiedad.
    pub fn hold_variable(&mut self, value: Value) -> Checked<Value> {
        let Some(pointer) = self.view(value).filter(|pointer| self.is_owner(pointer)) else {
            return Ok(value);
        };

        self.hold(&pointer, Holder::Variable)?;
        Ok(if pointer.own.is_some() {
            value
        } else {
            Value::Tracked(self.track(pointer))
        })
    }

    /// Termina varios valores a la vez. Un préstamo no impide que termine su dueño si lo hacen juntos.
    pub fn finish<'a>(
        &mut self,
        holdings: impl Iterator<Item = Holding<'a>> + Clone,
    ) -> Checked<()> {
        for (_, value) in holdings.clone() {
            if self
                .view(value)
                .is_some_and(|pointer| self.is_borrowed(&pointer))
            {
                self.end_value(value);
            }
        }

        let mut problem = None;

        for (name, value) in holdings {
            let Some(pointer) = self.view(value) else {
                continue;
            };

            if matches!(pointer.detail, Detail::Left(_)) {
                continue;
            }
            if problem.is_none()
                && let Some(loan) = self.pending_loan(&pointer)
            {
                problem = Some(match name {
                    Some(name) => {
                        self.explain_lent(&format!("«{name}» termina aquí, y"), "su bloque", loan)
                    }
                    None => self.explain_lent(
                        "Este bloque termina con la instrucción, porque nadie lo guarda, y",
                        "",
                        loan,
                    ),
                });
            }
            self.end_value(value);
        }

        // Después de liberarlo todo: el programa no sigue.
        problem.map_or(Ok(()), Err)
    }

    /// Una variable que ya transfirió su bloque, o terminó su préstamo, no se puede usar, tampoco para compararla.
    pub fn require_present(&self, value: Value, name: &str) -> Checked<()> {
        let Some(pointer) = self.view_owned(value) else {
            return Ok(());
        };
        let is_moved = self
            .left_ending(&pointer)
            .is_some_and(|ending| ending.cause == Cause::Moved);

        if is_moved || self.is_borrowed(&pointer) {
            self.require_target(&pointer, Name::Text(name))?;
        }
        Ok(())
    }

    /// Lo que se copia de un sitio a otro, como en `b = a`.
    pub fn copy_value(
        &mut self,
        value: Value,
        name: &str,
        destination: Destination,
    ) -> Checked<Value> {
        let Some(pointer) = self.view_owned(value) else {
            return Ok(value);
        };
        let is_variable = matches!(destination, Destination::Variable);

        if let Destination::Place(holder) = destination {
            if matches!(holder, Value::Array(_)) {
                return Err(self.explain_element(&pointer));
            }
            if self
                .view(holder)
                .is_some_and(|holder| !self.is_owned(&holder))
            {
                return Err(MANUAL_HOLDER.to_owned());
            }
        }
        self.require_target(&pointer, Name::Text(name))?;

        let Some(loan) = pointer.loan.filter(|_| self.keeps_loan(&pointer)) else {
            return Err(self.explain_copy(&pointer, name, is_variable));
        };
        let known = *self.loans.get(loan);

        if known.is_method {
            return Err(self.explain_receiver(&pointer, name, is_variable));
        }
        if !is_variable {
            return Err(explain_stored_loan());
        }
        if known.is_mutable {
            return Err(format!(
                "«{name}» es un préstamo de escritura, y sólo puede haber uno. \
                 «{LEND_MUTABLE}({name})» lo presta a su vez, y mientras tanto «{name}» espera."
            ));
        }
        self.lend(&pointer, false, known.line)
    }

    /// Qué hacer en lugar de copiar un dueño, o algo a lo que se llega con un préstamo.
    fn explain_copy(&self, pointer: &Pointer, name: &str, is_variable: bool) -> String {
        let lend = if is_variable {
            format!(", «{LEND}({name})» deja usarlo")
        } else {
            String::new()
        };

        if !self.is_borrowed(pointer) && self.is_shared(pointer) {
            format!(
                "«{name}» es dueño de un bloque compartido, y así no se copia. \
                 «{SHARE}({name})» añade otro dueño{lend} y «{TRANSFER}({name})» pasa el suyo."
            )
        } else {
            format!(
                "«{name}» tiene la propiedad de su bloque, y un bloque sólo tiene un dueño. \
                 «{TRANSFER}({name})» pasa la propiedad{lend} y «{CLONE}({name})» crea otro bloque igual."
            )
        }
    }

    /// `este` termina con su método: en su lugar se guarda otra cosa.
    fn explain_receiver(&self, pointer: &Pointer, name: &str, is_variable: bool) -> String {
        let mut ways = Vec::new();

        if self.is_shared(pointer) {
            ways.push(format!("«{SHARE}({name})» añade otro dueño"));
            ways.push(format!("«{WEAKEN}({name})» apunta a él sin serlo"));
        }
        if is_variable {
            ways.push(format!(
                "«{LEND}({name})» y «{LEND_MUTABLE}({name})» lo prestan"
            ));
        }

        let last = format!("«{CLONE}({name})» crea otro bloque igual");
        let ways = if ways.is_empty() {
            last
        } else {
            format!("{} y {last}", ways.join(", "))
        };

        format!("«{name}» sólo se usa mientras dura el método, y así no se copia: {ways}.")
    }

    /// Un argumento de una función del programa. Un préstamo se presta a su vez, y termina con la función.
    pub fn pass_argument(&mut self, value: Value, name: &str) -> Checked<Value> {
        let lent = self
            .view(value)
            .filter(|pointer| self.keeps_loan(pointer))
            .and_then(|pointer| Some((pointer, *self.loans.get(pointer.loan?))));
        let Some((pointer, loan)) = lent else {
            return self.copy_value(value, name, Destination::Variable);
        };

        self.require_present(value, name)?;
        if loan.is_method {
            self.receive(value, Name::Text(name), loan.line)
        } else {
            self.lend(&pointer, loan.is_mutable, loan.line)
        }
    }

    /// `retornar variable`: pasa a quien llamó lo que tenga. Los préstamos de su bloque son de variables que terminan también
    /// ahí, así que no lo impiden.
    pub fn hand_over(&mut self, value: Value, name: &str, line: Option<Line>) -> Checked<Value> {
        let Some(pointer) = self.view_owned(value) else {
            return Ok(value);
        };

        self.require_target(&pointer, Name::Text(name))?;
        match pointer.loan {
            // `este` se devuelve prestado: puede cambiar el bloque quien podía hacerlo al llamar.
            Some(loan) if self.loans.get(loan).is_method => {
                let can_write = self.can_lend(&pointer);

                self.lend(&pointer, can_write, line)
            }
            Some(loan) => Ok(self.pass_loan(&pointer, loan)),
            None => {
                let moved = self.move_out(&pointer, line);

                Ok(self.pointer_value(moved))
            }
        }
    }

    fn explain_element(&self, pointer: &Pointer) -> String {
        if self.is_borrowed(pointer) {
            explain_stored_loan()
        } else {
            ARRAY_HOLDER.to_owned()
        }
    }

    /// Lo que se guarda en un arreglo normal, que no puede ser dueño de nada.
    pub fn require_element(&self, value: Value) -> Checked<()> {
        match self.view_owned(value) {
            Some(pointer) => Err(self.explain_element(&pointer)),
            None => Ok(()),
        }
    }

    /// Un puntero que avanza, como el de un `para`, es de la memoria manual.
    pub fn require_movable(&self, value: Value, name: &str) -> Checked<()> {
        match self.view_owned(value) {
            Some(pointer) => Err(self.explain_loose(&pointer, Name::Text(name), None)),
            None => Ok(()),
        }
    }
}

impl Heap {
    /// Lo que devuelve una llamada que es toda la instrucción.
    pub fn discard(&mut self, value: Value) -> Checked<()> {
        self.memory.finish(std::iter::once((None, value)))
    }
}
