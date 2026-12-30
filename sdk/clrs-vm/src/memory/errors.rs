//! Los errores de la memoria: qué salió mal con un puntero, y qué se puede hacer.
//!
//! Lo que empieza por `require` comprueba algo antes de quejarse. Lo que empieza por `explain` sólo da el texto.

use bytecode::Line;
use catalogo::memory::{
    CLONE, COPY, END_LOAN, IS_ALIVE, LEND_MUTABLE, RESERVE_ZEROED, RESIZE, TRANSFER,
};
use catalogo::values::Kind;
use catalogo::{grouped_text, number_text};

use super::loans::{End, LoanRef};
use super::names::Name;
use super::pointers::{Cause, Detail, Ending, Pointer};
use super::space::LIMIT;
use super::{Checked, Memory};

/// «1 elemento: el 0» o «5 elementos: del 0 al 4».
pub(super) fn count_elements(count: i64) -> String {
    if count == 1 {
        "1 elemento: el 0".to_owned()
    } else {
        format!("{count} elementos: del 0 al {}", count - 1)
    }
}

/// «El puntero» o «nombre».
fn subject(name: Name<'_>) -> String {
    if name.is_known() {
        format!("«{name}»")
    } else {
        "El puntero".to_owned()
    }
}

/// Qué hacer con lo que copiaría la propiedad de un bloque.
pub(super) fn choose_how() -> String {
    format!("«{TRANSFER}» pasa la propiedad y «{CLONE}» crea otro bloque igual.")
}

pub(super) fn explain_stored_loan() -> String {
    format!(
        "Un préstamo sólo se guarda en una variable: en otro sitio podría durar más que el dueño del bloque. {}",
        choose_how()
    )
}

pub(super) const MANUAL_HOLDER: &str = "Un bloque de la memoria manual no puede ser dueño de otro, porque sólo termina \
     si el programa lo libera. Guárdalo en una variable, o en un campo o una posición de un bloque con propiedad.";

pub(super) const FULL_BLOCK: &str =
    "Este bloque quedaría dentro de sí mismo, y nada podría liberarlo.";

/// Un número si lo es; si no, qué clase de valor es.
pub(super) fn describe_count(count: Option<f64>, kind: Kind) -> String {
    count.map_or_else(|| kind.describe().to_owned(), number_text)
}

impl Memory {
    /// «la línea 4», o «la línea 4 de util.clrs» si no es del archivo principal.
    pub fn describe_line(&self, line: Option<Line>) -> String {
        let Some(Line { file, line }) = line else {
            return "otra parte del programa".to_owned();
        };

        match self.files.get(file as usize) {
            Some(name) if file > 0 => format!("la línea {line} de {name}"),
            _ => format!("la línea {line}"),
        }
    }

    /// Cómo se liberó un bloque: lo pidió el programa o se quedó sin dueño.
    pub(super) fn describe_release(&self, is_shared: bool, ending: Ending) -> String {
        if ending.cause == Cause::Ended {
            let owner = if is_shared {
                "último dueño"
            } else {
                "dueño"
            };

            format!("solo, cuando su {owner} terminó o recibió otro valor")
        } else {
            format!("en {}", self.describe_line(ending.line))
        }
    }

    /// Cuándo dejó un puntero de ser dueño de un bloque compartido, que puede seguir existiendo.
    pub(super) fn describe_leaving(&self, ending: Ending) -> String {
        match ending.line {
            None => "cuando terminó o recibió otro valor".to_owned(),
            line => format!("en {}", self.describe_line(line)),
        }
    }

    fn advise_weak(pointer: &Pointer) -> String {
        if pointer.is_weak {
            format!(" «{IS_ALIVE}» lo dice antes de usar una referencia débil.")
        } else {
            String::new()
        }
    }

    /// Por qué un puntero ya no sirve.
    fn explain_released(&self, pointer: &Pointer, ending: Ending, name: Name<'_>) -> String {
        let origin = self.blocks.origin_of(pointer.block);
        let subject = subject(name);
        let line = self.describe_line(ending.line);

        match ending.cause {
            Cause::Resized => format!(
                "{subject} apunta al bloque de antes de «{RESIZE}», en {line}. \
                 Usa el puntero que devolvió esa llamada."
            ),
            Cause::Moved => {
                format!("{subject} ya no tiene su bloque: se transfirió en {line}.")
            }
            Cause::Left => format!(
                "{subject} dejó de ser dueño de su bloque {}.",
                self.describe_leaving(ending)
            ),
            Cause::Released | Cause::Ended => format!(
                "{subject} apunta a un bloque que se liberó {}. Se había reservado en {}.",
                self.describe_release(origin.is_shared, ending),
                self.describe_line(origin.line)
            ),
        }
    }

    /// Lo mismo, para la función que recibió el puntero.
    fn explain_received(&self, pointer: &Pointer, ending: Ending) -> String {
        let origin = self.blocks.origin_of(pointer.block);
        let line = self.describe_line(ending.line);

        match ending.cause {
            Cause::Resized => format!(
                "Este bloque es el de antes de «{RESIZE}», en {line}. \
                 Usa el puntero que devolvió esa llamada."
            ),
            Cause::Moved => {
                format!("Este bloque se transfirió en {line} y ahora tiene otro dueño.")
            }
            Cause::Left => format!(
                "Este puntero dejó de ser dueño de su bloque {}.",
                self.describe_leaving(ending)
            ),
            Cause::Released | Cause::Ended => format!(
                "Este bloque ya se liberó {}. Se había reservado en {}.",
                self.describe_release(origin.is_shared, ending),
                self.describe_line(origin.line)
            ),
        }
    }

    pub(super) fn explain_full(&self, size: f64, name: &str) -> String {
        format!(
            "No hay memoria para los {} bytes que pide «{name}»: el programa ya usa {}, y puede llegar a {}.",
            grouped_text(size),
            grouped_text(f64::from(self.in_use)),
            grouped_text(f64::from(LIMIT))
        )
    }

    /// Un bloque con propiedad se libera solo, y un puntero suelto a un elemento se quedaría apuntando a él. `instead` es
    /// lo que se puede escribir en su lugar.
    pub fn explain_loose(
        &self,
        pointer: &Pointer,
        name: Name<'_>,
        instead: Option<String>,
    ) -> String {
        let subject = if name.is_known() {
            let what = if self.is_borrowed(pointer) {
                "es un préstamo"
            } else if pointer.is_weak {
                "es una referencia débil"
            } else {
                "tiene la propiedad de su bloque"
            };

            format!("«{name}» {what}, y")
        } else {
            "Un bloque con propiedad".to_owned()
        };
        let instead = instead.unwrap_or_else(|| {
            let name = if name.is_known() {
                name.to_string()
            } else {
                "datos".to_owned()
            };

            format!("Usa sus índices, como en «{name}[1]»")
        });

        format!(
            "{subject} no da punteros a sus elementos, que podrían usarse después de liberarlo. {instead}."
        )
    }

    pub fn explain_null(name: Name<'_>) -> String {
        format!(
            "«{name}» vale NULO y no apunta a nada. \
             Antes hay que reservar un bloque, o crear un arreglo con «[]»."
        )
    }

    /// El préstamo de un puntero, si tiene, no ha terminado.
    pub fn require_active(&self, pointer: &Pointer, name: Name<'_>) -> Checked<()> {
        let Some(End::At(line)) = pointer.loan.map(|loan| self.loans.get(loan).end) else {
            return Ok(());
        };
        let subject = if name.is_known() {
            name.quoted()
        } else {
            "El puntero".to_owned()
        };

        Err(format!(
            "{subject} es un préstamo que terminó en {}.",
            self.describe_line(line)
        ))
    }

    /// Un puntero a algo que no se ha liberado.
    pub fn require_target(&self, pointer: &Pointer, name: Name<'_>) -> Checked<()> {
        self.require_active(pointer, name)?;
        match self.ending_of(pointer) {
            None => Ok(()),
            Some(ending) => {
                Err(self.explain_released(pointer, ending, name) + &Self::advise_weak(pointer))
            }
        }
    }

    /// Un puntero al comienzo de un bloque sin liberar.
    pub(super) fn require_block(&self, pointer: &Pointer, name: &str) -> Checked<()> {
        self.require_active(pointer, Name::Unknown)?;
        if let Some(ending) = self.ending_of(pointer) {
            return Err(self.explain_received(pointer, ending) + &Self::advise_weak(pointer));
        }
        if let Some(field) = pointer.field() {
            return Err(format!(
                "«{name}» necesita el comienzo del bloque, y recibió un puntero a su campo «{}».",
                self.part_name(pointer, field)
            ));
        }
        if pointer.index != 0 {
            return Err(format!(
                "«{name}» necesita el comienzo del bloque, y recibió un puntero a su elemento {}.",
                pointer.index
            ));
        }
        Ok(())
    }

    /// Un puntero que no está en ningún elemento de su bloque.
    pub(super) fn explain_outside(&self, pointer: &Pointer, name: Name<'_>, label: &str) -> String {
        let count = self.length_of(pointer);

        if let Some(field) = pointer.field() {
            return format!(
                "«{label}» está fuera del campo «{}». «{name}» apunta justo después de él.",
                self.part_name(pointer, field)
            );
        }

        let place = if pointer.index == count {
            "justo después del último".to_owned()
        } else {
            format!("a su elemento {}", pointer.index)
        };

        format!(
            "«{label}» está fuera del bloque, que tiene {}. «{name}» apunta {place}.",
            count_elements(count)
        )
    }

    /// Un elemento de un bloque de estructuras no es un valor que quepa en una variable.
    pub(super) fn explain_whole(&self, pointer: &Pointer, label: &str) -> String {
        let kind = self.kind_of(pointer);
        // El campo de `*p` es `p.campo`, y el de `**q`, `(*q).campo`.
        let owner = match label.strip_prefix('*') {
            Some(rest) if rest.starts_with('*') => format!("({rest})"),
            Some(rest) => rest.to_owned(),
            None => label.to_owned(),
        };

        format!(
            "«{label}» es una estructura «{}» entera. Se usa campo a campo, como en «{owner}.{}», \
             y se copia con «{COPY}».",
            kind.name,
            self.types.member(kind.parts[0].name)
        )
    }

    /// Buscar o rellenar con un valor no tiene sentido si cada elemento tiene varios.
    pub(super) fn require_simple(&self, pointer: &Pointer, name: &str) -> Checked<()> {
        let kind = self.kind_of(pointer);

        if kind.simple.is_some() {
            return Ok(());
        }
        Err(format!(
            "«{name}» trabaja con un solo valor, y cada «{}» tiene {}. \
             Recorre el bloque y usa el campo que necesites.",
            kind.name,
            self.types.list_fields(kind)
        ))
    }

    /// Qué hacer con lo que no tiene valor. Con propiedad no hay una reserva que lo ponga.
    pub(super) fn advise_value(&self, pointer: &Pointer) -> String {
        if self.is_owned(pointer) {
            "Asígnale uno antes de leerlo.".to_owned()
        } else {
            format!("«{RESERVE_ZEROED}» da un bloque lleno de ceros.")
        }
    }

    pub(super) fn explain_empty(&self, pointer: &Pointer, label: &str, detail: &str) -> String {
        format!(
            "«{label}» no tiene ningún valor todavía.{detail} {}",
            self.advise_value(pointer)
        )
    }

    /// Algo que impide un préstamo. `is_part` si lo prestado es algo que posee el bloque.
    pub(super) fn explain_conflict(&self, loan: LoanRef, name: Name<'_>, is_part: bool) -> String {
        let loan = self.loans.get(loan);
        let block = if name.is_known() {
            name.quoted()
        } else if is_part {
            "este bloque".to_owned()
        } else {
            "Este bloque".to_owned()
        };
        let subject = if is_part {
            format!("Algo que posee {block}")
        } else {
            block
        };
        let line = self.describe_line(loan.line);

        if loan.is_method {
            return format!(
                "{subject} tiene en marcha el método que se llamó en {line}. \
                 Hasta que termine no se puede transferir ni liberar."
            );
        }

        let (what, limit) = if loan.is_mutable {
            ("escribir", "usar de otra forma")
        } else {
            ("leer", "cambiar, transferir ni liberar")
        };

        format!(
            "{subject} está prestado para {what} desde {line}. \
             Mientras dure ese préstamo no se puede {limit}."
        )
    }

    fn explain_read_only(&self, pointer: &Pointer, loan: LoanRef, name: Name<'_>) -> String {
        let loan = self.loans.get(loan);
        let subject = if loan.is_method {
            "El método se llamó con un préstamo".to_owned()
        } else if !name.is_known() {
            "Este préstamo es".to_owned()
        } else if loan.block == pointer.block {
            format!("{} es un préstamo", name.quoted())
        } else {
            format!("A {} se llega con un préstamo", name.quoted())
        };

        format!(
            "{subject} de lectura, que no permite cambiar el bloque. Para eso está «{LEND_MUTABLE}»."
        )
    }

    /// Comprueba que se pueda leer o cambiar un bloque con propiedad.
    pub fn guard(&self, pointer: &Pointer, is_write: bool, name: Name<'_>) -> Checked<()> {
        if let Some(loan) = pointer.loan {
            self.require_active(pointer, name)?;
            if is_write && !self.loans.get(loan).is_mutable {
                return Err(self.explain_read_only(pointer, loan, name));
            }
        }
        if self.loans.are_none_active() {
            return Ok(());
        }

        let caller = self.loans.caller(pointer.loan);
        let blocker = if is_write {
            self.loans.find_blocker(&self.blocks, pointer.block, caller)
        } else {
            self.loans.find_writer(&self.blocks, pointer.block, caller)
        };

        match blocker {
            Some(loan) => Err(self.explain_conflict(loan, name, false)),
            None => Ok(()),
        }
    }

    /// Lo que muestra `escribir`: su dirección, o por qué ya no sirve.
    pub fn pointer_text(&self, pointer: &Pointer) -> String {
        let is_ended = pointer
            .loan
            .is_some_and(|loan| self.loans.get(loan).is_ended());

        match self.left_ending(pointer).map(|ending| ending.cause) {
            Some(Cause::Moved) => "transferido".to_owned(),
            Some(_) => "ya no es dueño".to_owned(),
            None if is_ended => "préstamo terminado".to_owned(),
            None => self.address_text(pointer),
        }
    }

    pub(super) fn address_text(&self, pointer: &Pointer) -> String {
        let address = self.address_of(pointer);
        let sign = if address < 0 { "-" } else { "" };

        format!("0x{sign}{:x}", address.unsigned_abs())
    }

    /// `FinalizarPrestamo` no se aplica a lo que recibió.
    pub(super) fn explain_not_loan() -> String {
        format!(
            "«{END_LOAN}» necesita la variable que guarda el préstamo, como en «{END_LOAN}(p)»."
        )
    }

    pub(super) const fn is_field(pointer: &Pointer) -> bool {
        matches!(pointer.detail, Detail::Field(_))
    }
}
