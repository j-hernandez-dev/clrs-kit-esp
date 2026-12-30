//! Un programa compilado como bytes: lo que guarda un archivo `.clrsb`.
//!
//! Empieza por `CLRSB` y la versión del formato. Los números enteros ocupan los bytes que necesitan, de siete en
//! siete bits. Al leerlo se comprueba que todo lo que nombra exista, para que CLRS VM pueda ejecutarlo sin
//! desconfiar.

use std::error::Error;
use std::fmt::{self, Display};

use crate::FORMAT_VERSION;
use crate::instruction::{
    Capture, FunctionId, Instruction, LibraryId, MemberId, OwnersId, Register, Slot, TextId, TypeId,
};
use crate::program::{
    Constant, Function, Held, Line, Mark, Note, Outline, Place, Point, PointKind, Program, Scope,
    Span, Step, Structure, Test, Variable, VariablePlace,
};

const SIGNATURE: &[u8] = b"CLRSB";
/// Cuántos registros tiene una llamada.
const REGISTERS: usize = 256;

/// Por qué no se puede usar un archivo compilado.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReadError {
    /// No es bytecode de CLRS.
    NotBytecode,
    /// Es de otra versión del formato.
    Version(u16),
    /// Le falta una parte o tiene algo que no puede ser.
    Damaged,
}

impl Display for ReadError {
    fn fmt(&self, text: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotBytecode => text.write_str("El archivo no es un programa de CLRS compilado."),
            Self::Version(version) => write!(
                text,
                "El archivo se compiló con otra versión de CLRS (bytecode {version}, y esta usa el \
                 {FORMAT_VERSION}). Vuelve a compilar el programa."
            ),
            Self::Damaged => {
                text.write_str("El archivo compilado está dañado. Vuelve a compilar el programa.")
            }
        }
    }
}

impl Error for ReadError {}

#[derive(Default)]
pub(crate) struct Writer(Vec<u8>);

impl Writer {
    pub fn byte(&mut self, byte: u8) {
        self.0.push(byte);
    }

    pub fn number(&mut self, mut number: u64) {
        while number >= 0x80 {
            self.byte(number.to_le_bytes()[0] | 0x80);
            number >>= 7;
        }
        self.byte(number.to_le_bytes()[0]);
    }

    fn text(&mut self, text: &str) {
        self.number(text.len() as u64);
        self.0.extend_from_slice(text.as_bytes());
    }

    fn list<T>(&mut self, items: &[T], write: impl Fn(&T, &mut Self)) {
        self.number(items.len() as u64);
        for item in items {
            write(item, self);
        }
    }
}

pub(crate) struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn bytes(&mut self, count: usize) -> Result<&'a [u8], ReadError> {
        let (bytes, rest) = self.0.split_at_checked(count).ok_or(ReadError::Damaged)?;

        self.0 = rest;
        Ok(bytes)
    }

    pub fn byte(&mut self) -> Result<u8, ReadError> {
        self.bytes(1).map(|bytes| bytes[0])
    }

    fn number(&mut self) -> Result<u64, ReadError> {
        let mut number = 0;

        for shift in (0..64).step_by(7) {
            let byte = self.byte()?;

            number |= u64::from(byte & 0x7f) << shift;
            if byte & 0x80 == 0 {
                return Ok(number);
            }
        }
        Err(ReadError::Damaged)
    }

    /// Un número que cabe en un tipo más pequeño.
    pub fn narrow<T: TryFrom<u64>>(&mut self) -> Result<T, ReadError> {
        T::try_from(self.number()?).map_err(|_| ReadError::Damaged)
    }

    fn text(&mut self) -> Result<String, ReadError> {
        let length = self.narrow()?;

        String::from_utf8(self.bytes(length)?.to_vec()).map_err(|_| ReadError::Damaged)
    }

    fn list<T>(
        &mut self,
        read: impl Fn(&mut Self) -> Result<T, ReadError>,
    ) -> Result<Vec<T>, ReadError> {
        let count: usize = self.narrow()?;

        // Cada elemento ocupa al menos un byte: un archivo dañado no puede pedir más memoria.
        if count > self.0.len() {
            return Err(ReadError::Damaged);
        }
        (0..count).map(|_| read(self)).collect()
    }
}

impl Program {
    /// El programa como se guarda en un archivo.
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut writer = Writer(SIGNATURE.to_vec());

        writer.0.extend_from_slice(&FORMAT_VERSION.to_le_bytes());
        writer.list(&self.texts, |text, writer| writer.text(text));
        writer.list(&self.files, |file, writer| writer.text(file));
        writer.list(&self.library, |name, writer| writer.text(name));
        writer.byte(u8::from(self.uses_memory));
        writer.list(&self.members, |name, writer| {
            writer.number(u64::from(name.0));
        });
        writer.list(&self.structures, Structure::write);
        writer.list(&self.notes, |note, writer| {
            for number in [note.name.0, note.label.0, note.line.file, note.line.line] {
                writer.number(u64::from(number));
            }
        });
        writer.byte(u8::from(self.uses_testing) | u8::from(self.is_test) << 1);
        writer.list(&self.tests, Test::write);
        writer.list(&self.points, Point::write);
        writer.list(&self.steps, |step, writer| {
            writer.byte(u8::from(step.can_stop));
            step.place.write(writer);
        });
        writer.list(&self.functions, Function::write);
        writer.0
    }

    /// Lee un programa guardado y comprueba que esté completo.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, ReadError> {
        let bytes = bytes
            .strip_prefix(SIGNATURE)
            .ok_or(ReadError::NotBytecode)?;
        let mut reader = Reader(bytes);
        let version = reader.bytes(2)?;
        let version = u16::from_le_bytes([version[0], version[1]]);

        if version != FORMAT_VERSION {
            return Err(ReadError::Version(version));
        }

        let mut program = Self {
            texts: reader.list(Reader::text)?,
            files: reader.list(Reader::text)?,
            library: reader.list(Reader::text)?,
            uses_memory: reader.byte()? != 0,
            members: reader.list(|reader| reader.narrow().map(TextId))?,
            structures: reader.list(Structure::read)?,
            notes: reader.list(|reader| {
                Ok(Note {
                    name: TextId(reader.narrow()?),
                    label: TextId(reader.narrow()?),
                    line: Line {
                        file: reader.narrow()?,
                        line: reader.narrow()?,
                    },
                })
            })?,
            ..Self::default()
        };
        let testing = reader.byte()?;

        program.uses_testing = testing & 1 != 0;
        program.is_test = testing & 2 != 0;
        program.tests = reader.list(Test::read)?;
        program.points = reader.list(Point::read)?;
        program.steps = reader.list(|reader| {
            Ok(Step {
                can_stop: reader.byte()? != 0,
                place: Place::read(reader)?,
            })
        })?;
        program.functions = reader.list(Function::read)?;

        if reader.0.is_empty() && program.is_valid() {
            Ok(program)
        } else {
            Err(ReadError::Damaged)
        }
    }

    /// Si todo lo que nombran sus instrucciones existe. Lo que genera clrsc siempre lo cumple.
    pub fn is_valid(&self) -> bool {
        let is_text = |id: TextId| (id.0 as usize) < self.texts.len();

        self.functions
            .first()
            .is_some_and(|main| main.parameters == 0 && main.captures.is_empty())
            && self.functions.iter().all(|function| is_text(function.name))
            && self.members.iter().all(|&name| is_text(name))
            && self
                .notes
                .iter()
                .all(|note| is_text(note.name) && is_text(note.label))
            && self
                .tests
                .iter()
                .all(|test| is_text(test.name) && test.cases.is_none_or(is_text))
            && self
                .points
                .iter()
                .all(|point| point.name.is_none_or(is_text))
            && self
                .structures
                .iter()
                .all(|structure| is_text(structure.name) && structure.is_valid(self))
            && self
                .functions
                .iter()
                .all(|function| function.is_valid(self))
    }

    /// Si una función existe y no usa variables de otra: una así sólo existe si ésta la crea.
    fn is_free(&self, id: FunctionId) -> bool {
        self.functions
            .get(id.0 as usize)
            .is_some_and(|function| function.captures.is_empty())
    }
}

impl Test {
    fn write(&self, writer: &mut Writer) {
        writer.number(u64::from(self.name.0));
        writer.number(u64::from(self.parameters));
        write_name(self.cases, writer);
        self.place.write(writer);
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        Ok(Self {
            name: TextId(reader.narrow()?),
            parameters: reader.narrow()?,
            cases: read_name(reader)?,
            place: Place::read(reader)?,
        })
    }
}

impl Point {
    fn write(&self, writer: &mut Writer) {
        writer.byte(self.kind as u8);
        write_name(self.name, writer);
        self.place.write(writer);
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        Ok(Self {
            kind: match reader.byte()? {
                0 => PointKind::Statement,
                1 => PointKind::Branch,
                2 => PointKind::Loop,
                3 => PointKind::Function,
                _ => return Err(ReadError::Damaged),
            },
            name: read_name(reader)?,
            place: Place::read(reader)?,
        })
    }
}

/// Un nombre que puede faltar: cero, o su número más uno.
fn write_name(name: Option<TextId>, writer: &mut Writer) {
    writer.number(name.map_or(0, |name| u64::from(name.0) + 1));
}

fn read_name(reader: &mut Reader<'_>) -> Result<Option<TextId>, ReadError> {
    let number = reader.number()?;

    number
        .checked_sub(1)
        .map(|index| u32::try_from(index).map(TextId))
        .transpose()
        .map_err(|_| ReadError::Damaged)
}

impl Place {
    fn write(&self, writer: &mut Writer) {
        for number in [
            self.file,
            self.start_line,
            self.start_column,
            self.end_line,
            self.end_column,
        ] {
            writer.number(u64::from(number));
        }
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        Ok(Self {
            file: reader.narrow()?,
            start_line: reader.narrow()?,
            start_column: reader.narrow()?,
            end_line: reader.narrow()?,
            end_column: reader.narrow()?,
        })
    }
}

impl Span {
    fn write(&self, writer: &mut Writer) {
        writer.number(u64::from(self.start));
        writer.number(u64::from(self.end));
        match self.held {
            Held::Owners(owners) => {
                writer.byte(0);
                writer.number(u64::from(owners.0));
            }
            Held::Slots(first, last) => {
                writer.byte(1);
                writer.number(u64::from(first.0));
                writer.number(u64::from(last.0));
            }
        }
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        Ok(Self {
            start: reader.narrow()?,
            end: reader.narrow()?,
            held: match reader.byte()? {
                0 => Held::Owners(OwnersId(reader.narrow()?)),
                1 => Held::Slots(Slot(reader.narrow()?), Slot(reader.narrow()?)),
                _ => return Err(ReadError::Damaged),
            },
        })
    }
}

impl Structure {
    fn write(&self, writer: &mut Writer) {
        writer.number(u64::from(self.name.0));
        writer.list(&self.fields, |(name, kind), writer| {
            writer.number(u64::from(name.0));
            writer.number(u64::from(kind.0));
        });
        writer.list(&self.methods, |(name, function), writer| {
            writer.number(u64::from(name.0));
            writer.number(u64::from(function.0));
        });
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        Ok(Self {
            name: TextId(reader.narrow()?),
            fields: reader
                .list(|reader| Ok((MemberId(reader.narrow()?), TypeId(reader.narrow()?))))?,
            methods: reader
                .list(|reader| Ok((MemberId(reader.narrow()?), FunctionId(reader.narrow()?))))?,
        })
    }

    fn is_valid(&self, program: &Program) -> bool {
        let is_member = |id: MemberId| usize::from(id.0) < program.members.len();

        // Un campo es de un tipo de la biblioteca, y un método recibe al menos su estructura.
        !self.fields.is_empty()
            && self
                .fields
                .iter()
                .all(|&(name, kind)| is_member(name) && kind.0 < TypeId::LIBRARY)
            && self.methods.iter().all(|&(name, function)| {
                is_member(name)
                    && program.is_free(function)
                    && program.functions[function.0 as usize].parameters > 0
            })
    }
}

impl Function {
    fn write(&self, writer: &mut Writer) {
        writer.number(u64::from(self.name.0));
        writer.byte(self.parameters);
        writer.byte(u8::from(self.can_wait));
        writer.number(u64::from(self.far_slots));
        writer.list(&self.constants, Constant::write);
        writer.list(&self.captures, |capture, writer| match capture {
            Capture::Register(register) => writer.number(u64::from(register.0) * 3),
            Capture::Far(slot) => writer.number(u64::from(slot.0) * 3 + 1),
            Capture::Captured(capture) => writer.number(u64::from(capture.0) * 3 + 2),
        });
        writer.list(&self.owners, |variables, writer| {
            writer.list(variables, Variable::write);
        });
        writer.list(&self.spans, Span::write);
        writer.byte(u8::from(self.outline.is_some()));
        if let Some(outline) = &self.outline {
            outline.write(writer);
        }
        writer.list(&self.code, |instruction, writer| instruction.write(writer));

        let mut last = 0;

        writer.number(self.marks.len() as u64);
        for Mark { start, place } in &self.marks {
            writer.number(u64::from(start - last));
            place.write(writer);
            last = *start;
        }
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        let mut function = Self {
            name: TextId(reader.narrow()?),
            parameters: reader.byte()?,
            can_wait: reader.byte()? != 0,
            far_slots: reader.narrow()?,
            constants: reader.list(Constant::read)?,
            captures: reader.list(read_capture)?,
            owners: reader.list(|reader| reader.list(Variable::read))?,
            spans: reader.list(Span::read)?,
            outline: (reader.byte()? != 0)
                .then(|| Outline::read(reader))
                .transpose()?,
            code: reader.list(Instruction::read)?,
            marks: reader.list(|reader| {
                Ok(Mark {
                    start: reader.narrow()?,
                    place: Place::read(reader)?,
                })
            })?,
        };
        let mut last = 0_u32;

        for mark in &mut function.marks {
            last = last.checked_add(mark.start).ok_or(ReadError::Damaged)?;
            mark.start = last;
        }
        Ok(function)
    }

    fn is_valid(&self, program: &Program) -> bool {
        let constants = self.constants.iter().all(|constant| match constant {
            Constant::Text(id) => (id.0 as usize) < program.texts.len(),
            Constant::Function(id) => program.is_free(*id),
            Constant::Library(id) => usize::from(id.0) < program.library.len(),
            Constant::Type(id) => program.has_type(usize::from(id.0)),
            Constant::Null | Constant::Boolean(_) | Constant::Number(_) => true,
        });
        let code = self.code.iter().all(|instruction| {
            instruction.is_valid(self, program)
                && match instruction {
                    Instruction::Call { function, .. } => program.is_free(*function),
                    Instruction::NewClosure { function, .. } => program
                        .functions
                        .get(function.0 as usize)
                        .is_some_and(|inner| {
                            inner.captures.iter().all(|capture| match capture {
                                Capture::Register(_) => true,
                                Capture::Far(slot) => slot.0 < self.far_slots,
                                Capture::Captured(id) => (id.0 as usize) < self.captures.len(),
                            })
                        }),
                    Instruction::NewArray { first, count, .. }
                    | Instruction::Extend { first, count, .. }
                    | Instruction::ReadCell { first, count, .. }
                    | Instruction::WriteCell { first, count, .. }
                    | Instruction::CallValue { first, count, .. }
                    | Instruction::CallLibrary { first, count, .. }
                    | Instruction::CallLibraryFrom { first, count, .. }
                    | Instruction::PointToCell { first, count, .. }
                    | Instruction::AddressOfCell { first, count, .. }
                    | Instruction::TransferCell { first, count, .. }
                    | Instruction::Write { first, count } => {
                        usize::from(first.0) + usize::from(count.0) <= REGISTERS
                    }
                    // El primer registro es la estructura.
                    Instruction::CallMethod { first, count, .. } => {
                        count.0 > 0 && usize::from(first.0) + usize::from(count.0) <= REGISTERS
                    }
                    Instruction::LoadFar { slot, .. } | Instruction::StoreFar { slot, .. } => {
                        slot.0 < self.far_slots
                    }
                    Instruction::LoadOuter { slot, .. } | Instruction::StoreOuter { slot, .. } => {
                        (slot.0 as usize) < REGISTERS + program.functions[0].far_slots as usize
                    }
                    Instruction::Enter {} | Instruction::Leave {} => self.outline.is_some(),
                    Instruction::ClearSlots { first, last }
                    | Instruction::SettleSlots { first, last } => {
                        first.0 <= last.0 && last.0 <= self.far_slots
                    }
                    _ => true,
                }
        });

        let named = self.outline.iter().flat_map(|outline| {
            let scoped = outline.scopes.iter().flat_map(|scope| &scope.variables);

            outline.parameters.iter().chain(scoped)
        });
        let scopes = self
            .scopes()
            .iter()
            .all(|scope| scope.end as usize <= self.code.len());
        let variables = self.owners.iter().flatten().chain(named).all(|variable| {
            (variable.name.0 as usize) < program.texts.len()
                && match variable.place {
                    VariablePlace::Far(slot) | VariablePlace::FarCell(slot) => {
                        slot.0 < self.far_slots
                    }
                    VariablePlace::Register(_) | VariablePlace::Cell(_) => true,
                }
        });

        let spans = self.spans.iter().all(|span| {
            span.end as usize <= self.code.len()
                && match span.held {
                    Held::Owners(owners) => (owners.0 as usize) < self.owners.len(),
                    Held::Slots(first, last) => first.0 <= last.0 && last.0 <= self.far_slots,
                }
        });

        constants
            && variables
            && scopes
            && spans
            && code
            && self.code.last().is_some_and(Instruction::is_final)
    }
}

impl Outline {
    fn write(&self, writer: &mut Writer) {
        self.place.write(writer);
        writer.list(&self.parameters, Variable::write);
        writer.list(&self.scopes, |scope, writer| {
            writer.number(u64::from(scope.start));
            writer.number(u64::from(scope.end));
            writer.list(&scope.variables, Variable::write);
        });
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        Ok(Self {
            place: Place::read(reader)?,
            parameters: reader.list(Variable::read)?,
            scopes: reader.list(|reader| {
                Ok(Scope {
                    start: reader.narrow()?,
                    end: reader.narrow()?,
                    variables: reader.list(Variable::read)?,
                })
            })?,
        })
    }
}

impl Variable {
    fn write(&self, writer: &mut Writer) {
        let (kind, index) = match self.place {
            VariablePlace::Register(register) => (0, u32::from(register.0)),
            VariablePlace::Far(slot) => (1, slot.0),
            VariablePlace::Cell(register) => (2, u32::from(register.0)),
            VariablePlace::FarCell(slot) => (3, slot.0),
        };

        writer.number(u64::from(self.name.0));
        writer.byte(kind);
        writer.number(u64::from(index));
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        Ok(Self {
            name: TextId(reader.narrow()?),
            place: match reader.byte()? {
                0 => VariablePlace::Register(Register(reader.narrow()?)),
                1 => VariablePlace::Far(Slot(reader.narrow()?)),
                2 => VariablePlace::Cell(Register(reader.narrow()?)),
                3 => VariablePlace::FarCell(Slot(reader.narrow()?)),
                _ => return Err(ReadError::Damaged),
            },
        })
    }
}

impl Constant {
    fn write(&self, writer: &mut Writer) {
        match self {
            Self::Null => writer.byte(0),
            Self::Boolean(false) => writer.byte(1),
            Self::Boolean(true) => writer.byte(2),
            Self::Number(number) => {
                writer.byte(3);
                writer.0.extend_from_slice(&number.to_le_bytes());
            }
            Self::Text(id) => {
                writer.byte(4);
                writer.number(u64::from(id.0));
            }
            Self::Function(id) => {
                writer.byte(5);
                writer.number(u64::from(id.0));
            }
            Self::Library(id) => {
                writer.byte(6);
                writer.number(u64::from(id.0));
            }
            Self::Type(id) => {
                writer.byte(7);
                writer.number(u64::from(id.0));
            }
        }
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        Ok(match reader.byte()? {
            0 => Self::Null,
            1 => Self::Boolean(false),
            2 => Self::Boolean(true),
            3 => {
                let bytes = reader.bytes(8)?;

                Self::Number(f64::from_le_bytes(
                    bytes.try_into().map_err(|_| ReadError::Damaged)?,
                ))
            }
            4 => Self::Text(TextId(reader.narrow()?)),
            5 => Self::Function(FunctionId(reader.narrow()?)),
            6 => Self::Library(LibraryId(reader.narrow()?)),
            7 => Self::Type(TypeId(reader.narrow()?)),
            _ => return Err(ReadError::Damaged),
        })
    }
}

fn read_capture(reader: &mut Reader<'_>) -> Result<Capture, ReadError> {
    use crate::instruction::CaptureId;

    let number = reader.number()?;
    let index = number / 3;

    Ok(match number % 3 {
        0 => Capture::Register(Register(
            u8::try_from(index).map_err(|_| ReadError::Damaged)?,
        )),
        1 => Capture::Far(Slot(u32::try_from(index).map_err(|_| ReadError::Damaged)?)),
        _ => Capture::Captured(CaptureId(
            u16::try_from(index).map_err(|_| ReadError::Damaged)?,
        )),
    })
}

#[cfg(test)]
mod tests {
    use crate::instruction::{
        Capture, CaptureId, ConstantId, Count, FunctionId, Instruction, Label, LibraryId, MemberId,
        NoteId, Operand, OwnersId, PointId, Register, Slot, StepId, TextId, TypeId,
    };
    use crate::program::{
        Constant, Function, Held, Line, Mark, Note, Outline, Place, Point, PointKind, Program,
        Scope, Span, Step, Structure, Test, Variable, VariablePlace,
    };
    use crate::{FORMAT_VERSION, ReadError};

    fn constant(id: u32) -> Operand {
        Operand::constant(ConstantId(id)).unwrap()
    }

    fn program() -> Program {
        let place = |line| Place {
            file: 0,
            start_line: line,
            start_column: 1,
            end_line: line,
            end_column: 300,
        };

        Program {
            texts: vec!["<programa>".into(), "ñ😀".into(), "F".into()],
            files: vec!["main.clrs".into(), "lib/util.clrs".into()],
            library: vec!["Suma".into()],
            uses_memory: true,
            members: vec![TextId(1), TextId(2)],
            structures: vec![Structure {
                name: TextId(1),
                fields: vec![(MemberId(0), TypeId(10))],
                methods: vec![(MemberId(1), FunctionId(2))],
            }],
            notes: vec![Note {
                name: TextId(1),
                label: TextId(2),
                line: Line { file: 1, line: 40 },
            }],
            uses_testing: true,
            is_test: true,
            tests: vec![Test {
                name: TextId(2),
                parameters: 3,
                cases: Some(TextId(1)),
                place: place(5),
            }],
            points: vec![Point {
                kind: PointKind::Loop,
                name: None,
                place: place(6),
            }],
            steps: vec![Step {
                place: place(7),
                can_stop: true,
            }],
            functions: vec![
                Function {
                    far_slots: 2,
                    constants: vec![
                        Constant::Null,
                        Constant::Boolean(true),
                        Constant::Boolean(false),
                        Constant::Number(-0.5e300),
                        Constant::Text(TextId(1)),
                        Constant::Library(LibraryId(0)),
                        Constant::Type(TypeId(11)),
                    ],
                    owners: vec![vec![
                        Variable {
                            name: TextId(1),
                            place: VariablePlace::Register(Register(9)),
                        },
                        Variable {
                            name: TextId(2),
                            place: VariablePlace::FarCell(Slot(1)),
                        },
                    ]],
                    spans: vec![
                        Span {
                            start: 1,
                            end: 7,
                            held: Held::Owners(OwnersId(0)),
                        },
                        Span {
                            start: 3,
                            end: 5,
                            held: Held::Slots(Slot(0), Slot(2)),
                        },
                    ],
                    outline: Some(Outline {
                        place: place(8),
                        parameters: Vec::new(),
                        scopes: vec![Scope {
                            start: 1,
                            end: 7,
                            variables: vec![Variable {
                                name: TextId(1),
                                place: VariablePlace::Far(Slot(1)),
                            }],
                        }],
                    }),
                    code: vec![
                        Instruction::OpenOwners {
                            owners: OwnersId(0),
                        },
                        Instruction::CallMethod {
                            target: Register(0),
                            method: MemberId(1),
                            first: Register(4),
                            count: Count(1),
                            note: NoteId(0),
                        },
                        Instruction::ClearSlots {
                            first: Slot(0),
                            last: Slot(2),
                        },
                        Instruction::CountCondition {
                            condition: Operand::register(Register(3)),
                            point: PointId(0),
                        },
                        Instruction::NewClosure {
                            target: Register(200),
                            function: FunctionId(1),
                        },
                        Instruction::JumpIfLess {
                            left: Operand::register(Register(255)),
                            right: constant(3),
                            to: Label(0),
                        },
                        Instruction::Return { value: constant(0) },
                    ],
                    marks: vec![
                        Mark {
                            start: 0,
                            place: place(1),
                        },
                        Mark {
                            start: 2,
                            place: place(70_000),
                        },
                    ],
                    ..Function::default()
                },
                Function {
                    name: TextId(2),
                    parameters: 1,
                    captures: vec![Capture::Register(Register(3)), Capture::Far(Slot(1))],
                    constants: vec![Constant::Null],
                    code: vec![
                        Instruction::CallLibrary {
                            target: Register(2),
                            function: LibraryId(0),
                            first: Register(0),
                            count: Count(1),
                        },
                        Instruction::LoadCaptured {
                            target: Register(1),
                            capture: CaptureId(1),
                            name: TextId(1),
                        },
                        Instruction::Return { value: constant(0) },
                    ],
                    ..Function::default()
                },
                Function {
                    name: TextId(1),
                    parameters: 1,
                    constants: vec![Constant::Null],
                    outline: Some(Outline::default()),
                    code: vec![
                        Instruction::Enter {},
                        Instruction::Step { step: StepId(0) },
                        Instruction::Leave {},
                        Instruction::Return { value: constant(0) },
                    ],
                    ..Function::default()
                },
            ],
        }
    }

    #[test]
    fn a_program_is_the_same_after_saving_it() {
        let program = program();

        assert!(program.is_valid());
        assert_eq!(Program::from_bytes(&program.to_bytes()), Ok(program));
    }

    #[test]
    fn another_file_or_version_is_explained() {
        let mut bytes = program().to_bytes();

        assert_eq!(Program::from_bytes(b"hola"), Err(ReadError::NotBytecode));
        bytes[5] = 200;
        assert_eq!(Program::from_bytes(&bytes), Err(ReadError::Version(200)));
        assert!(
            ReadError::Version(200)
                .to_string()
                .contains(&format!("usa el {FORMAT_VERSION}"))
        );
    }

    #[test]
    fn a_damaged_file_is_never_accepted_with_something_missing() {
        let bytes = program().to_bytes();

        for end in 7..bytes.len() {
            assert_eq!(
                Program::from_bytes(&bytes[..end]),
                Err(ReadError::Damaged),
                "{end}"
            );
        }
        // Con un byte cambiado puede ser otro programa, pero siempre uno que se puede ejecutar.
        for index in 7..bytes.len() {
            for change in [1, 0x40, 0x80, 0xff] {
                let mut changed = bytes.clone();

                changed[index] ^= change;
                if let Ok(program) = Program::from_bytes(&changed) {
                    assert!(program.is_valid());
                }
            }
        }
    }

    #[test]
    fn what_a_program_names_must_exist() {
        let breaks: [fn(&mut Program); 25] = [
            |program| program.functions.clear(),
            |program| program.functions[1].name = TextId(9),
            |program| program.functions[0].constants[4] = Constant::Text(TextId(9)),
            |program| program.functions[0].constants[0] = Constant::Function(FunctionId(1)),
            |program| {
                program.functions[0].code[5] = Instruction::Jump { to: Label(7) };
            },
            |program| {
                program.functions[0].code.pop();
            },
            |program| program.functions[0].far_slots = 1,
            |program| program.library.clear(),
            |program| program.members.clear(),
            |program| program.structures.clear(),
            |program| program.notes[0].label = TextId(9),
            |program| program.functions[0].owners.clear(),
            |program| {
                program.functions[0].owners[0][1].place = VariablePlace::Far(Slot(2));
            },
            |program| program.structures[0].fields[0].1 = TypeId(11),
            // El método usaría variables de otra función.
            |program| program.structures[0].methods[0].1 = FunctionId(1),
            |program| program.points.clear(),
            |program| program.points[0].name = Some(TextId(9)),
            |program| program.tests[0].cases = Some(TextId(9)),
            |program| program.steps.clear(),
            |program| program.functions[2].outline = None,
            |program| {
                program.functions[0].outline.as_mut().unwrap().scopes[0].end = 8;
            },
            |program| {
                let scope = &mut program.functions[0].outline.as_mut().unwrap().scopes[0];

                scope.variables[0].place = VariablePlace::Far(Slot(2));
            },
            |program| program.functions[0].spans[0].end = 8,
            |program| program.functions[0].spans[1].held = Held::Slots(Slot(1), Slot(3)),
            |program| {
                program.functions[0].code[0] = Instruction::Write {
                    first: Register(200),
                    count: Count(100),
                };
            },
        ];

        for (index, change) in breaks.iter().enumerate() {
            let mut program = program();

            change(&mut program);
            assert!(!program.is_valid(), "{index}");
        }
    }
}
