//! Un programa compilado como bytes: lo que guarda un archivo `.clrsb`.
//!
//! Empieza por `CLRSB` y la versión del formato. Los números enteros ocupan los bytes que necesitan, de siete en
//! siete bits. Al leerlo se comprueba que todo lo que nombra exista, para que CLRS VM pueda ejecutarlo sin
//! desconfiar.

use std::error::Error;
use std::fmt::{self, Display};

use crate::FORMAT_VERSION;
use crate::instruction::{Capture, FunctionId, Instruction, LibraryId, TextId};
use crate::program::{Constant, Function, Mark, Place, Program};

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

        let program = Self {
            texts: reader.list(Reader::text)?,
            files: reader.list(Reader::text)?,
            library: reader.list(Reader::text)?,
            functions: reader.list(Function::read)?,
        };

        if reader.0.is_empty() && program.is_valid() {
            Ok(program)
        } else {
            Err(ReadError::Damaged)
        }
    }

    /// Si todo lo que nombran sus instrucciones existe. Lo que genera clrsc siempre lo cumple.
    pub fn is_valid(&self) -> bool {
        self.functions
            .first()
            .is_some_and(|main| main.parameters == 0 && main.captures.is_empty())
            && self
                .functions
                .iter()
                .all(|function| (function.name.0 as usize) < self.texts.len())
            && self
                .functions
                .iter()
                .all(|function| function.is_valid(self))
    }
}

impl Function {
    fn write(&self, writer: &mut Writer) {
        writer.number(u64::from(self.name.0));
        writer.byte(self.parameters);
        writer.number(u64::from(self.far_slots));
        writer.list(&self.constants, Constant::write);
        writer.list(&self.captures, |capture, writer| match capture {
            Capture::Register(register) => writer.number(u64::from(register.0) * 3),
            Capture::Far(slot) => writer.number(u64::from(slot.0) * 3 + 1),
            Capture::Captured(capture) => writer.number(u64::from(capture.0) * 3 + 2),
        });
        writer.list(&self.code, |instruction, writer| instruction.write(writer));

        let mut last = 0;

        writer.number(self.marks.len() as u64);
        for Mark { start, place } in &self.marks {
            writer.number(u64::from(start - last));
            for number in [
                place.file,
                place.start_line,
                place.start_column,
                place.end_line,
                place.end_column,
            ] {
                writer.number(u64::from(number));
            }
            last = *start;
        }
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        let mut function = Self {
            name: TextId(reader.narrow()?),
            parameters: reader.byte()?,
            far_slots: reader.narrow()?,
            constants: reader.list(Constant::read)?,
            captures: reader.list(read_capture)?,
            code: reader.list(Instruction::read)?,
            marks: reader.list(|reader| {
                Ok(Mark {
                    start: reader.narrow()?,
                    place: Place {
                        file: reader.narrow()?,
                        start_line: reader.narrow()?,
                        start_column: reader.narrow()?,
                        end_line: reader.narrow()?,
                        end_column: reader.narrow()?,
                    },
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
        // Una función que usa variables de otra sólo existe si ésta la crea.
        let is_free = |id: FunctionId| {
            program
                .functions
                .get(id.0 as usize)
                .is_some_and(|function| function.captures.is_empty())
        };
        let constants = self.constants.iter().all(|constant| match constant {
            Constant::Text(id) => (id.0 as usize) < program.texts.len(),
            Constant::Function(id) => is_free(*id),
            Constant::Library(id) => usize::from(id.0) < program.library.len(),
            Constant::Null | Constant::Boolean(_) | Constant::Number(_) => true,
        });
        let code = self.code.iter().all(|instruction| {
            instruction.is_valid(self, program)
                && match instruction {
                    Instruction::Call { function, .. } => is_free(*function),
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
                    | Instruction::Write { first, count } => {
                        usize::from(first.0) + usize::from(count.0) <= REGISTERS
                    }
                    Instruction::LoadFar { slot, .. } | Instruction::StoreFar { slot, .. } => {
                        slot.0 < self.far_slots
                    }
                    _ => true,
                }
        });

        constants && code && self.code.last().is_some_and(Instruction::is_final)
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
            _ => return Err(ReadError::Damaged),
        })
    }
}

fn read_capture(reader: &mut Reader<'_>) -> Result<Capture, ReadError> {
    use crate::instruction::{CaptureId, Register, Slot};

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
        Capture, CaptureId, ConstantId, Count, FunctionId, Instruction, Label, LibraryId, Operand,
        Register, Slot, TextId,
    };
    use crate::program::{Constant, Function, Mark, Place, Program};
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
                    ],
                    code: vec![
                        Instruction::NewCell { cell: Register(3) },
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
        let breaks: [fn(&mut Program); 9] = [
            |program| program.functions.clear(),
            |program| program.functions[1].name = TextId(9),
            |program| program.functions[0].constants[4] = Constant::Text(TextId(9)),
            |program| program.functions[0].constants[0] = Constant::Function(FunctionId(1)),
            |program| {
                program.functions[0].code[2] = Instruction::Jump { to: Label(4) };
            },
            |program| {
                program.functions[0].code.pop();
            },
            |program| program.functions[0].far_slots = 1,
            |program| program.library.clear(),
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
