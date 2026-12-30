//! Bytecode de CLRS: el código intermedio que genera clrsc y ejecuta CLRS VM.
//!
//! Es lo único que comparten las dos piezas, junto con el catálogo de las bibliotecas. Un programa
//! compilado se guarda en un archivo `.clrsb` con [`Program::to_bytes`] y se lee con
//! [`Program::from_bytes`]. [`Program::listing`] lo muestra como texto.

mod expression;
mod file;
mod instruction;
mod listing;
mod program;

pub use expression::{Comparison, Expression, HitCondition, Operator, Segment, Watch};
pub use file::ReadError;
pub use instruction::{
    Capture, CaptureId, ConstantId, Count, FunctionId, Instruction, Label, LibraryId, MemberId,
    NoteId, Operand, OwnersId, PointId, Register, ScopeId, Slot, StepId, TextId, TypeId,
};
pub use program::{
    Constant, Function, Held, Line, Mark, Note, Outline, Place, Point, PointKind, Program, Scope,
    Span, Step, Structure, Test, Variable, VariablePlace,
};

/// Versión del formato. Cambia cuando CLRS VM ya no puede ejecutar un archivo compilado antes.
pub const FORMAT_VERSION: u16 = 1;
