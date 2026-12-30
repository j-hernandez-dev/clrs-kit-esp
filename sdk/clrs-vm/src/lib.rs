//! CLRS VM, la máquina virtual de CLRS: ejecuta bytecode.
//!
//! No lee código CLRS ni conoce el compilador. [`run`] ejecuta un programa, y [`Environment`] es lo que usa de fuera: la
//! [`Console`] por la que lee y escribe, y la carpeta de sus archivos.
//!
//! - `machine` es el ciclo que ejecuta las instrucciones.
//! - `value` y `heap` son los valores y dónde se guardan los que ocupan más que un número.
//! - `library` son las funciones de las bibliotecas. Las de `clrs.lib.std` tienen sus cálculos en `math` y su orden
//!   alfabético en `collation`.
//! - `following` sirve para seguir un programa: anota sus pasos y, con un [`DebugControl`], lo detiene.
//! - `testing` es la de `clrs.lib.tst`. [`run_tests`] ejecuta las pruebas de un programa y da el resultado de cada una.
//! - `memory` es la de `clrs.lib.mem`: los bloques, sus punteros y quién es su dueño.
//! - `convert`, `power` y `show` dicen qué hacen las operaciones y cómo se escribe cada valor.

mod array;
mod collation;
mod console;
mod convert;
mod error;
mod following;
pub mod gui;
mod heap;
mod library;
mod machine;
mod math;
mod memory;
mod pool;
mod power;
mod show;
mod testing;
mod text;
mod value;

pub use console::{Console, Line, Waker};
pub use error::{ErrorKind, Limit, RuntimeError};
pub use following::{
    Breakpoint, CallStep, DebugControl, DebugOrder, Following, PROGRAM_STEPS, ShownContent,
    ShownFrame, ShownMemory, ShownState, ShownVariable, StepKind, Stop, StopReason, TEST_STEPS,
    TraceEvent, TraceStep,
};
pub use machine::{Environment, run};
pub use testing::{
    PointCount, SelectedTest, TestCase, TestEvent, TestResult, TestRun, TestSettings, TestStatus,
    TestSteps, run_tests,
};
