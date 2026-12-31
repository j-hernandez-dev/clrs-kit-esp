//! `clrs.lib.std`: lo que hace cada una de sus funciones al llamarla.
//!
//! Sus nombres, y cuántos datos recibe cada una, están en el catálogo. Aquí se comprueba además de qué clase es el primero,
//! que es de lo que depende lo que hacen casi todas.

mod arrays;
mod files;
pub(crate) mod gui;
mod memory;
mod numbers;
mod order;
mod random;
pub(crate) mod texts;

use std::path::PathBuf;

use bytecode::{Line, Program};
use catalogo::values::{Kind, explain_argument_kind};

use crate::convert::{TOO_LONG, add, plain_text, to_number};
use crate::heap::Heap;
use crate::show::value_text;
use crate::testing::{self, Testing};
use crate::text::Units;
use crate::value::{ArrayRef, Packed, TextRef, Value};
use gui::Gui;
use random::Random;

/// Lo que devuelve una función, o por qué se detiene el programa.
pub(crate) type Answer = Result<Value, String>;

/// Una función de biblioteca.
pub(crate) struct Native {
    pub name: &'static str,
    /// Las clases que admite su primer argumento. Vacío, si admite cualquiera.
    accepts: &'static [Kind],
    quick: Option<Quick>,
    run: fn(&mut Context<'_, '_>, &[Packed]) -> Answer,
}

/// El resultado con los argumentos más comunes, si no hace falta comprobar nada, ocupar memoria ni explicar un error. En un
/// ciclo, una llamada así cuesta poco más que una operación.
type Quick = fn(&mut Heap, &[Packed]) -> Option<Packed>;

/// Lo que puede usar una función mientras se ejecuta.
pub(crate) struct Context<'a, 'g> {
    /// Cómo se llama.
    pub function: &'static str,
    pub heap: &'a mut Heap,
    pub program: &'a Program,
    pub outside: &'a mut Outside,
    pub testing: &'a mut Testing,
    /// La línea desde donde se la llama, si la necesita.
    pub line: Option<Line>,
    /// Sus ventanas, si las usa.
    pub gui: Option<&'a mut Gui<'g>>,
}

/// Lo que un programa usa de fuera, además de la consola.
pub(crate) struct Outside {
    /// La carpeta donde están sus archivos. Nada, si es la del proceso.
    folder: Option<PathBuf>,
    random: Random,
}

impl Outside {
    pub fn new(folder: Option<PathBuf>, seed: Option<u32>) -> Self {
        Self {
            folder,
            random: Random::new(seed),
        }
    }
}

const NOT_AN_ARRAY: &str = " Un bloque no es un arreglo: se recorre con sus índices, y cuántos elementos tiene se guarda \
     en una variable.";

const TEXT: &[Kind] = &[Kind::Text];
const LIST: &[Kind] = &[Kind::Array];
const SEQUENCE: &[Kind] = &[Kind::Text, Kind::Array];

/// Una función que calcula un número a partir de otro.
macro_rules! math {
    ($name:literal, $run:expr) => {
        Native {
            name: $name,
            accepts: &[],
            quick: Some(|_, arguments| Some(Packed::number($run(arguments[0].as_number()?)))),
            run: |context, arguments| Ok(Value::Number($run(context.number(arguments[0])?))),
        }
    };
}

pub(crate) const fn native(
    name: &'static str,
    accepts: &'static [Kind],
    run: fn(&mut Context<'_, '_>, &[Packed]) -> Answer,
) -> Native {
    Native {
        name,
        accepts,
        quick: None,
        run,
    }
}

/// Las funciones de `clrs.lib.std`, en el orden del catálogo.
static STANDARD: [Native; 59] = [
    native("LeerArchivo", TEXT, files::read),
    native("ExisteArchivo", TEXT, files::exists),
    native("PesoArchivo", TEXT, files::size),
    native("CrearArchivo", TEXT, files::create),
    native("EscribirArchivo", TEXT, files::append),
    native("EliminarArchivo", TEXT, files::delete),
    math!("Absoluto", f64::abs),
    native("Minimo", &[], numbers::minimum).with_quick(|_, arguments| {
        numbers::both(arguments).map(|(left, right)| numbers::least(left, right).into())
    }),
    native("Maximo", &[], numbers::maximum).with_quick(|_, arguments| {
        numbers::both(arguments).map(|(left, right)| numbers::greatest(left, right).into())
    }),
    math!("Redondear", numbers::round),
    math!("Piso", f64::floor),
    math!("RaizCuadrada", f64::sqrt),
    math!("RaizCubica", crate::math::cube_root),
    math!("Exponencial", crate::math::exponential),
    math!("LogaritmoN", crate::math::logarithm),
    math!("Logaritmo10", crate::math::logarithm_10),
    math!("Logaritmo2", crate::math::logarithm_2),
    math!("Seno", crate::math::sine),
    math!("Coseno", crate::math::cosine),
    math!("Tangente", crate::math::tangent),
    math!("Arcoseno", crate::math::arcsine),
    math!("Arcocoseno", crate::math::arccosine),
    math!("ARadianes", numbers::to_radians),
    math!("AGrados", numbers::to_degrees),
    native("PI", &[], |_, _| Ok(Value::Number(std::f64::consts::PI))),
    native("E", &[], |_, _| Ok(Value::Number(std::f64::consts::E))),
    native("Aleatorio", &[], numbers::random),
    native("Promedio", LIST, numbers::mean),
    native("Suma", LIST, numbers::sum),
    native("Mediana", LIST, numbers::median),
    native("Varianza", LIST, numbers::variance),
    native("Longitud", SEQUENCE, |context, arguments| {
        Ok(length(context.heap, arguments[0].value()))
    })
    .with_quick(|heap, arguments| {
        arguments[0]
            .as_array()
            .map(|array| length(heap, Value::Array(array)).into())
    }),
    native("CaracterEn", TEXT, texts::character_at).with_quick(texts::known_character_at),
    native("Subcadena", SEQUENCE, texts::part),
    native("AMayusculas", TEXT, texts::to_uppercase),
    native("AMinusculas", TEXT, texts::to_lowercase),
    native("Recortar", TEXT, texts::trim),
    native("Reemplazar", TEXT, texts::replace),
    native("Dividir", TEXT, texts::split),
    native("EsCadenaNumerica", &[], texts::is_numeric),
    native("EsVacia", SEQUENCE, |context, arguments| {
        let length = length(context.heap, arguments[0].value());

        Ok(Value::Boolean(length == Value::Number(0.0)))
    }),
    native("EmpiezaCon", TEXT, texts::starts_with),
    native("TerminaCon", TEXT, texts::ends_with),
    native("Agregar", LIST, arrays::append),
    native("Eliminar", LIST, arrays::remove),
    native("Insertar", LIST, arrays::insert),
    native("IndiceDe", SEQUENCE, arrays::index_of),
    native("Contiene", SEQUENCE, arrays::contains),
    native("Ordenar", LIST, arrays::sort),
    native("Invertir", LIST, arrays::reverse),
    native("Copiar", SEQUENCE, arrays::copy),
    native("Unir", LIST, arrays::join),
    native("EsNumero", &[], |_, arguments| {
        is_kind(arguments, Kind::Number)
    }),
    native("EsCadena", &[], |_, arguments| {
        is_kind(arguments, Kind::Text)
    }),
    native("EsLogico", &[], |_, arguments| {
        is_kind(arguments, Kind::Boolean)
    }),
    native("ANumero", &[], |context, arguments| {
        Ok(Value::Number(context.number(arguments[0])?))
    }),
    native("ACadena", &[], |context, arguments| {
        Ok(Value::Text(context.text_of(arguments[0])))
    }),
    native("ALogico", &[], |context, arguments| {
        Ok(Value::Boolean(crate::convert::is_true(
            context.heap,
            arguments[0].value(),
        )))
    }),
    native("LanzarError", &[], |context, arguments| {
        Err(match arguments[0].value() {
            Value::Null | Value::Unset => {
                "El programa se detuvo con «LanzarError», sin un mensaje.".to_owned()
            }
            _ => {
                let text = context.text_of(arguments[0]);

                context.written(text)
            }
        })
    }),
];

/// Las de `clrs.lib.mem`. Sus números van después.
static MEMORY: [Native; 27] = memory::FUNCTIONS;

/// Las de `clrs.lib.tst`, después de ésas.
static TESTING: [Native; 10] = testing::FUNCTIONS;

/// Dónde empiezan las de `clrs.lib.gui`, que van al final.
const GUI: usize = STANDARD.len() + MEMORY.len() + TESTING.len();

/// Una función de las tablas, por su número.
#[inline]
pub(crate) fn native_at(index: u32) -> &'static Native {
    let index = index as usize;

    STANDARD
        .get(index)
        .or_else(|| MEMORY.get(index - STANDARD.len()))
        .or_else(|| TESTING.get(index - STANDARD.len() - MEMORY.len()))
        .unwrap_or_else(|| &gui::FUNCTIONS[index - GUI])
}

/// Si una función es de `clrs.lib.mem`. Todas necesitan saber desde qué línea se las llama: para decir después dónde se
/// reservó un bloque, o dónde se liberó.
pub(crate) const fn is_memory(index: u32) -> bool {
    let index = index as usize;

    index >= STANDARD.len() && index < STANDARD.len() + MEMORY.len()
}

/// El número de una función en las tablas.
pub(crate) fn find_function_index(name: &str) -> Option<u32> {
    (0..)
        .zip(
            STANDARD
                .iter()
                .chain(&MEMORY)
                .chain(&TESTING)
                .chain(gui::FUNCTIONS.iter()),
        )
        .find(|(_, function)| function.name == name)
        .map(|(index, _)| index)
}

/// Las funciones que usa un programa, por el número que tienen en la tabla. Falla si nombra alguna que no existe.
pub(crate) fn find_used(program: &Program) -> Result<Vec<u32>, String> {
    program
        .library
        .iter()
        .map(|name| {
            find_function_index(name).ok_or_else(|| {
                format!("El programa usa «{name}», que no existe en esta versión de CLRS.")
            })
        })
        .collect()
}

impl Native {
    const fn with_quick(mut self, quick: Quick) -> Self {
        self.quick = Some(quick);
        self
    }

    /// El resultado, si se sabe sin más. Ya se comprobó que recibe los argumentos que necesita.
    #[inline]
    pub fn answer(&self, heap: &mut Heap, arguments: &[Packed]) -> Option<Packed> {
        self.quick.and_then(|quick| quick(heap, arguments))
    }

    /// Llama a la función.
    pub fn call(&self, context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
        if !self.accepts.is_empty() {
            let kind = arguments[0].value().kind();

            if !self.accepts.contains(&kind) {
                let problem = explain_argument_kind(self.name, self.accepts, kind);

                return Err(
                    if kind == Kind::Pointer && self.accepts.contains(&Kind::Array) {
                        problem + NOT_AN_ARRAY
                    } else {
                        problem
                    },
                );
            }
        }
        (self.run)(context, arguments)
    }
}

impl Context<'_, '_> {
    /// Anota lo que trabaja una función: cuántos elementos recorre, o cuántas veces compara al ordenar.
    fn count_work(&mut self, count: usize) {
        self.heap.library_work += count as u64;
    }

    fn number(&mut self, value: Packed) -> Result<f64, String> {
        match value.as_number() {
            Some(number) => Ok(number),
            None => Ok(to_number(self.heap, value.value())?),
        }
    }

    /// Un valor como lo escribe CLRS.
    fn text_of(&mut self, value: Packed) -> TextRef {
        match value.value() {
            Value::Text(text) => text,
            value => {
                let text = value_text(self.heap, self.program, value);

                self.heap.add_text(Units::from(text.as_str()))
            }
        }
    }

    /// Un separador de `Dividir` o de `Unir`: un número o un valor lógico cuentan como en una comparación con un texto.
    fn separator(&mut self, value: Packed) -> TextRef {
        plain_text(self.heap, value.value())
    }

    /// Lo que contiene un texto.
    fn written(&mut self, text: TextRef) -> String {
        let mut content = String::new();

        self.heap.units(text).push_to(&mut content);
        content
    }

    fn new_text(&mut self, units: Units) -> Answer {
        if units.len() > crate::text::MAXIMUM_LENGTH {
            return Err(TOO_LONG.to_owned());
        }
        Ok(Value::Text(self.heap.add_text(units)))
    }

    /// La suma de dos valores. Un texto o un arreglo se unen como textos.
    fn add(&mut self, left: Value, right: Value) -> Answer {
        Ok(add(self.heap, left, right)?)
    }
}

/// El primer argumento, si la función sólo admite un texto.
fn text(arguments: &[Packed]) -> TextRef {
    match arguments[0].value() {
        Value::Text(text) => text,
        _ => unreachable!("ya se comprobó que es un texto"),
    }
}

/// El primer argumento, si la función sólo admite un arreglo.
fn list(arguments: &[Packed]) -> ArrayRef {
    match arguments[0].value() {
        Value::Array(array) => array,
        _ => unreachable!("ya se comprobó que es un arreglo"),
    }
}

/// Cuántos elementos tiene un arreglo, o cuántas unidades un texto.
fn length(heap: &Heap, value: Value) -> Value {
    #[allow(clippy::cast_precision_loss, reason = "ninguno es tan largo")]
    Value::Number(match value {
        Value::Array(array) => heap.array(array).len(),
        Value::Text(text) => heap.text_length(text),
        _ => unreachable!("ya se comprobó su clase"),
    } as f64)
}

fn is_kind(arguments: &[Packed], kind: Kind) -> Answer {
    Ok(Value::Boolean(arguments[0].value().kind() == kind))
}

/// La posición que indica un número: uno negativo cuenta desde el final, y uno que se pasa se queda en el borde.
fn position(number: f64, length: usize) -> usize {
    // Lo que no es un número cuenta como cero.
    let number = if number.is_nan() { 0.0 } else { number.trunc() };

    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "ya está dentro del rango"
    )]
    let distance = number.abs().min(1e18) as usize;

    if number < 0.0 {
        length.saturating_sub(distance)
    } else {
        length.min(distance)
    }
}

#[cfg(test)]
mod tests {
    use catalogo::Library;

    use super::{STANDARD, position};

    #[test]
    fn every_function_of_the_catalogue_exists() {
        let names: Vec<_> = Library::Standard
            .functions()
            .iter()
            .map(|function| function.name)
            .collect();

        assert_eq!(STANDARD.each_ref().map(|function| function.name), *names);
    }

    #[test]
    fn a_position_never_leaves_its_place() {
        for (number, expected) in [
            (0.0, 0),
            (2.9, 2),
            (9.0, 5),
            (-1.0, 4),
            (-0.5, 0),
            (-1.9, 4),
            (-9.0, 0),
            (f64::NAN, 0),
            (f64::INFINITY, 5),
            (f64::NEG_INFINITY, 0),
        ] {
            assert_eq!(position(number, 5), expected, "{number}");
        }
    }
}
