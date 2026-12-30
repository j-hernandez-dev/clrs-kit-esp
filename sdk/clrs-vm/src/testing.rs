//! `clrs.lib.tst`: lo que un programa afirma, lo que recibe y lo que escribe.
//!
//! - `functions` son sus funciones. `AfirmarError` no está: es una función del programa, que escribe el compilador, con las
//!   instrucciones que atrapan un error.
//! - `values` compara dos valores, los muestra y explica en qué se distinguen. `accents` le dice si es sólo en los acentos.
//! - `session` ejecuta las pruebas de un archivo.

mod accents;
mod functions;
mod session;
mod values;
mod watch;

use std::collections::VecDeque;

use catalogo::testing::{GET_OUTPUT, SET_INPUT};

use crate::error::{ErrorKind, Limit};
use crate::heap::Heap;
use crate::text::{TextBuilder, Units};
use crate::value::TextRef;
pub(crate) use functions::FUNCTIONS;
pub use session::{
    PointCount, SelectedTest, TestCase, TestEvent, TestResult, TestRun, TestSettings, TestStatus,
    TestSteps, run_tests,
};
pub(crate) use values::Values;

/// Cuánto puede escribir una prueba, en unidades de UTF-16.
const OUTPUT_LIMIT: usize = 1_000_000;

/// Lo que la biblioteca sabe del programa mientras se ejecuta.
pub(crate) struct Testing {
    /// Si se ejecuta para probarlo: lo que escribe no se muestra, y `leer` nunca espera.
    pub is_test: bool,
    /// Si hay que guardar lo que escribe.
    records: bool,
    /// Las líneas que ha escrito. Están en el almacén: cuentan como memoria del programa, y dárselas no las copia.
    pub output: Vec<TextRef>,
    /// Cuánto ha escrito.
    written: usize,
    /// Lo que recibirá `leer`. Nada, si se le pregunta a la consola.
    input: Option<Input>,
    /// Qué clase de error es el que se acaba de dar.
    pub kind: ErrorKind,
    /// Si quien depura la prueba ve lo que escribe en cuanto lo hace.
    pub echoes: bool,
}

struct Input {
    lines: VecDeque<Units>,
    /// Cuántas se prepararon.
    count: usize,
}

impl Testing {
    /// `library` son las funciones que usa el programa.
    pub fn new(is_test: bool, library: &[String]) -> Self {
        Self {
            is_test,
            records: is_test || library.iter().any(|name| name == GET_OUTPUT),
            output: Vec::new(),
            written: 0,
            input: is_test.then(|| Input {
                lines: VecDeque::new(),
                count: 0,
            }),
            kind: ErrorKind::Error,
            echoes: false,
        }
    }

    /// Empieza una prueba: lo que escribió el código de fuera de las funciones no es suyo.
    pub fn start(&mut self) {
        self.output.clear();
        self.written = 0;
    }

    /// Si hay que darle a [`Self::record`] lo que se escribe.
    pub const fn records(&self) -> bool {
        self.records
    }

    /// Guarda lo que muestra un `escribir`, por líneas.
    pub fn record(&mut self, text: &Units, heap: &mut Heap) -> Result<(), String> {
        const RETURN: u16 = b'\r' as u16;
        const NEW_LINE: u16 = b'\n' as u16;

        self.written += text.len() + 1;
        if self.is_test && self.written > OUTPUT_LIMIT {
            self.kind = ErrorKind::Exhausted(Limit::Output);
            return Err(
                "La prueba escribió más de un millón de caracteres. Revisa si hay un ciclo que no termina."
                    .to_owned(),
            );
        }

        let mut start = 0;

        for (index, unit) in text.iter().enumerate() {
            if unit == NEW_LINE {
                let has_return = index > start && text.at(index - 1) == Some(RETURN);

                self.output
                    .push(heap.add_text(text.slice(start..index - usize::from(has_return))));
                start = index + 1;
            }
        }
        self.output
            .push(heap.add_text(text.slice(start..text.len())));
        Ok(())
    }

    /// Todo lo escrito, con un salto entre dos líneas y como mucho con esas unidades.
    fn output_text(&self, limit: usize, heap: &mut Heap) -> String {
        let mut text = TextBuilder::default();

        for (index, &line) in self.output.iter().enumerate() {
            let line = heap.units(line);

            if index > 0 {
                text.push_str("\n");
            }
            text.push_units(line, 0..line.len());
        }

        let text = text.finish();
        let mut content = String::new();

        text.slice(0..text.len().min(limit)).push_to(&mut content);
        if text.len() > limit {
            content.push('…');
        }
        content
    }

    /// Las líneas nuevas sustituyen a las que quedaran.
    fn prepare(&mut self, lines: VecDeque<Units>) {
        self.input = Some(Input {
            count: lines.len(),
            lines,
        });
    }

    /// La línea que recibe `leer`. Nada, si hay que pedirla a la consola.
    pub fn next_line(&mut self) -> Result<Option<Units>, String> {
        let Some(input) = &mut self.input else {
            return Ok(None);
        };

        match (input.lines.pop_front(), input.count) {
            (Some(line), _) => Ok(Some(line)),
            (None, 0) => Err(format!(
                "El programa pidió un dato con «leer», pero {SET_INPUT} no preparó ninguno."
            )),
            (None, count) => Err(format!(
                "El programa pidió otro dato con «leer», pero {SET_INPUT} sólo preparó {count}."
            )),
        }
    }
}
