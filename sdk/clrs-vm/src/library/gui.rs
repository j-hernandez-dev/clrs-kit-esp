//! `clrs.lib.gui`: lleva cada llamada a los componentes del programa.

use std::sync::{Arc, LazyLock};

use bytecode::{Place, Program};
use catalogo::gui::CONNECT;
use catalogo::{Accepts, Library, find_function};

use super::{Answer, Context, Native, native};
use crate::gui::{
    Callback, Datum, Model, Notice, Outcome, Problem, Request, Screen, Shared, argument_problem,
    check_arguments,
};
use crate::heap::Heap;
use crate::text::Units;
use crate::value::{Packed, Value};

/// Hasta qué profundidad se lee un arreglo. Ningún componente admite tantos niveles.
const MAXIMUM_DEPTH: usize = 16;

/// Sus funciones, en el orden del catálogo.
pub(super) static FUNCTIONS: LazyLock<Vec<Native>> = LazyLock::new(|| {
    Library::Gui
        .functions()
        .iter()
        .map(|function| native(function.name, &[], call))
        .collect()
});

/// Lo que un programa con ventanas usa mientras se ejecuta.
pub(crate) struct Gui<'a> {
    pub shared: Arc<Shared>,
    screen: Option<&'a dyn Screen>,
    /// Las funciones que atienden eventos.
    pub callbacks: Vec<Value>,
    /// Dónde se conectó cada una.
    pub places: Vec<Option<Place>>,
    /// Si, en vez de dejar paso, espera a que se termine de atender todo lo que provocó. Es lo que hace una prueba: lo que sigue
    /// ya ve sus efectos.
    pub settles: bool,
    /// Por qué se detuvo la función que se acaba de llamar.
    pub pause: Option<Pause>,
    /// Lo que provocó el programa y falta atender.
    pub provoked: Vec<Notice>,
}

/// Por qué una función queda a medias.
pub(crate) enum Pause {
    /// Espera a que se cierre un diálogo.
    Dialog(u64),
    /// Antes de seguir, el programa tiene que decidir algo.
    Request(Request),
    /// Deja paso a lo que provocó.
    Turn,
    /// Espera a que se escriba una línea.
    Line,
}

impl<'a> Gui<'a> {
    /// Prepara los componentes de un programa que usa la biblioteca. Falla si no se pueden mostrar.
    pub fn open(
        model: Model,
        screen: Option<&'a dyn Screen>,
        settles: bool,
    ) -> Result<Self, String> {
        let shared = Arc::new(Shared::new(model));

        if let Some(screen) = screen {
            screen.open(&shared).map_err(|reason| no_screen(&reason))?;
        }
        Ok(Self {
            shared,
            screen,
            callbacks: Vec::new(),
            places: Vec::new(),
            settles,
            pause: None,
            provoked: Vec::new(),
        })
    }

    pub const fn has_screen(&self) -> bool {
        self.screen.is_some()
    }

    /// Si un programa usa la biblioteca.
    pub fn is_used(program: &Program) -> bool {
        program
            .library
            .iter()
            .any(|name| Library::of(name) == Some(Library::Gui))
    }

    /// Avisa a quien muestra las ventanas de que puede haber algo distinto.
    pub fn refresh(&self) {
        if let Some(screen) = self.screen {
            screen.refresh();
        }
    }
}

impl Drop for Gui<'_> {
    fn drop(&mut self) {
        if let Some(screen) = self.screen {
            screen.close();
        }
    }
}

/// Llama a una función de la biblioteca.
fn call(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let name = context.function;

    match perform(context, name, arguments) {
        Ok(value) => Ok(value),
        Err(Stop::Problem(problem)) => Err(explain(problem)),
        // No es un error: quien ejecuta el programa ve por qué se detuvo.
        Err(Stop::Pause(pause)) => {
            if let Some(gui) = &mut context.gui {
                gui.pause = Some(pause);
            }
            Err(String::new())
        }
    }
}

/// Lo que se dice de un problema, con su código, que sirve para buscarlo.
pub(crate) fn explain(problem: Problem) -> String {
    with_code(problem, problem.text())
}

/// Lo mismo, si se explica de otra forma.
pub(crate) fn with_code(problem: Problem, text: &str) -> String {
    format!("[{}] {text}", problem.code())
}

/// Lo que recibe un programa que atrapa un error: el código es para quien lo lee en la terminal.
pub(crate) fn without_code(message: &str) -> &str {
    message
        .strip_prefix("[CLRS_GUI_")
        .and_then(|rest| rest.split_once("] "))
        .map_or(message, |(_, text)| text)
}

/// Lo que se dice si no hay dónde abrir una ventana, con lo que explicó el sistema.
pub(crate) fn no_screen(reason: &str) -> String {
    format!("{} El sistema dice: {reason}", explain(Problem::NoScreen))
}

/// Por qué no da un resultado.
enum Stop {
    Problem(Problem),
    Pause(Pause),
}

impl From<Problem> for Stop {
    fn from(problem: Problem) -> Self {
        Self::Problem(problem)
    }
}

fn perform(
    context: &mut Context<'_, '_>,
    name: &'static str,
    arguments: &[Packed],
) -> Result<Value, Stop> {
    let Context {
        heap, program, gui, ..
    } = context;
    let gui = gui.as_deref_mut().ok_or(Problem::NoScreen)?;
    let function = find_function(name).ok_or(Problem::NoAction)?;
    let mut data = Vec::with_capacity(arguments.len());

    for (parameter, argument) in function.parameters.iter().zip(arguments) {
        // Una función del programa no es un dato.
        data.push(if parameter.accepts == Accepts::Function {
            Datum::Null
        } else {
            to_datum(heap, argument.value(), 0)
                .ok_or_else(|| argument_problem(name, parameter.accepts))?
        });
    }
    if name == CONNECT {
        let target = arguments[2].value();
        let id = match target {
            Value::Function(id) => id,
            Value::Closure(closure) => heap.closure(closure).function,
            _ => return Err(Problem::InvalidCallback.into()),
        };
        let own = &program.functions[id as usize];

        check_arguments(name, &data)?;
        gui.shared.lock().connect(
            &data[0],
            &data[1],
            Callback {
                id: u32::try_from(gui.callbacks.len()).map_err(|_| Problem::Failed)?,
                parameters: usize::from(own.parameters),
                can_wait: own.can_wait,
            },
        )?;
        gui.callbacks.push(target);
        return Ok(Value::Null);
    }

    let mut model = gui.shared.lock();
    let before = model.revision();
    let outcome = model.perform(name, &data);
    let has_changed = model.revision() != before;

    gui.provoked.append(&mut model.take_provoked());

    drop(model);
    if has_changed {
        gui.refresh();
    }
    match outcome? {
        Outcome::Value(value) => Ok(to_value(heap, &value)),
        Outcome::Wait(operation) => Err(Stop::Pause(Pause::Dialog(operation))),
        Outcome::Ask(request) => Err(Stop::Pause(Pause::Request(request))),
    }
}

/// Una copia de un valor. Nada, si no se puede copiar: una función, un puntero o un arreglo que se contiene a sí mismo.
fn to_datum(heap: &mut Heap, value: Value, depth: usize) -> Option<Datum> {
    Some(match value {
        Value::Null | Value::Unset => Datum::Null,
        Value::Boolean(value) => Datum::Boolean(value),
        Value::Number(number) => Datum::Number(number),
        Value::Text(text) => {
            let mut content = String::new();

            heap.units(text).push_to(&mut content);
            Datum::Text(content)
        }
        Value::Array(array) if depth < MAXIMUM_DEPTH => {
            let items: Vec<_> = heap.array(array).iter().map(Packed::or_null).collect();

            Datum::Array(
                items
                    .into_iter()
                    .map(|item| to_datum(heap, item.value(), depth + 1))
                    .collect::<Option<_>>()?,
            )
        }
        _ => return None,
    })
}

/// Un dato como valor del programa.
pub(crate) fn to_value(heap: &mut Heap, datum: &Datum) -> Value {
    match datum {
        Datum::Null => Value::Null,
        Datum::Boolean(value) => Value::Boolean(*value),
        Datum::Number(number) => Value::Number(*number),
        Datum::Text(text) => Value::Text(heap.add_text(Units::from(text.as_str()))),
        Datum::Array(items) => {
            let items = items
                .iter()
                .map(|item| Packed::from(to_value(heap, item)))
                .collect();

            Value::Array(heap.add_array(items))
        }
    }
}
