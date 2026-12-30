//! Las instrucciones de la memoria y de la propiedad de sus bloques.

use bytecode::{
    Instruction, Line, MemberId, Note, NoteId, Operand, Program, Register, TextId, Variable,
    VariablePlace,
};
use catalogo::memory::OFFSET;

use super::{DAMAGED, Machine, Registers, far_index, row};
use crate::memory::{Destination, Name};
use crate::value::{Packed, Value};

/// Una nota del programa, con sus textos.
pub(super) struct Noted<'a> {
    pub name: &'a str,
    pub label: &'a str,
    pub line: Line,
}

pub(super) fn note(program: &Program, id: NoteId) -> Noted<'_> {
    let Note { name, label, line } = program.notes[id.0 as usize];

    Noted {
        name: text(program, name),
        label: text(program, label),
        line,
    }
}

fn text(program: &Program, id: TextId) -> &str {
    &program.texts[id.0 as usize]
}

/// Los datos de la llamada en curso.
pub(super) struct Call<'a> {
    pub registers: &'a mut Registers,
    pub constants: &'a [Packed],
}

impl Call<'_> {
    fn get(&self, operand: Operand) -> Packed {
        if operand.is_constant() {
            self.constants[operand.index()]
        } else {
            self.registers[usize::from(operand.as_register().0)]
        }
    }

    fn register(&self, register: Register) -> Value {
        self.registers[usize::from(register.0)].value()
    }

    fn set(&mut self, register: Register, value: impl Into<Packed>) {
        self.registers[usize::from(register.0)] = value.into();
    }
}

impl<'a> Machine<'a> {
    /// `*nombre` necesita un puntero, o NULO, que explica la lectura.
    fn require_dereference(&self, value: Value, name: &str) -> Result<(), String> {
        if matches!(value, Value::Null | Value::Unset) || Packed::from(value).is_pointer() {
            return Ok(());
        }

        let hint = if matches!(value, Value::Array(_)) {
            format!(" El primer elemento de un arreglo es «{name}[0]».")
        } else {
            String::new()
        };

        Err(format!(
            "«*» necesita un puntero, y «{name}» es {}.{hint}",
            value.kind().describe()
        ))
    }

    /// `*nombre`
    pub(super) fn read_pointer(&mut self, value: Value, id: NoteId) -> Result<Value, String> {
        let Noted { name, label, .. } = note(self.program, id);

        self.read_behind(value, name, label)
    }

    /// Lo mismo, con sus nombres ya escritos.
    pub(super) fn read_behind(
        &mut self,
        value: Value,
        name: &str,
        label: &str,
    ) -> Result<Value, String> {
        self.require_dereference(value, name)?;
        self.heap
            .read_element(value, Packed::number(0.0), Name::Text(name), Some(label))
    }

    /// `*nombre = valor`
    pub(super) fn write_pointer(
        &mut self,
        pointer: Value,
        value: Packed,
        id: NoteId,
    ) -> Result<(), String> {
        let Noted { name, label, .. } = note(self.program, id);

        self.require_dereference(pointer, name)?;
        self.heap.write_element(
            pointer,
            Packed::number(0.0),
            value,
            Name::Text(name),
            Some(label),
        )
    }

    /// Lo que hay en `nombre[índice]…` sin el último índice, que se devuelve con el nombre de esa fila.
    pub(super) fn read_row<'b>(
        &mut self,
        array: Packed,
        indexes: &'b [Packed],
        name: &'b str,
    ) -> Result<(Value, Packed, Name<'b>), String> {
        let (last, first) = indexes.split_last().ok_or(DAMAGED)?;
        let mut value = array.value();

        for (depth, index) in first.iter().enumerate() {
            value = self.read_item(value, index.value(), row_name(name, &indexes[..depth]))?;
        }
        Ok((value, *last, row_name(name, first)))
    }

    /// Lo que va antes del punto en `nombre[índice].campo`: en un bloque de estructuras, un puntero a esa; en un arreglo o en
    /// un bloque de punteros, el que esté guardado ahí.
    pub(super) fn point_to_item(
        &mut self,
        array: Value,
        index: Packed,
        name: Name<'_>,
    ) -> Result<Value, String> {
        if self.heap.points_to_structure(array) {
            self.heap.point_to(array, index, name, None)
        } else {
            self.read_item(array, index.value(), name)
        }
    }

    /// Lo que va antes del punto en `(*puntero).campo`.
    pub(super) fn point_behind(
        &mut self,
        pointer: Value,
        name: &str,
        label: &str,
    ) -> Result<Value, String> {
        self.require_dereference(pointer, name)?;
        if self.heap.points_to_structure(pointer) {
            let first = Packed::number(0.0);

            self.heap
                .point_to(pointer, first, Name::Text(name), Some(label))
        } else {
            self.read_behind(pointer, name, label)
        }
    }

    /// `Direccion(nombre[índice]…)`
    fn address_of_item(
        &mut self,
        value: Value,
        index: Packed,
        name: Name<'_>,
    ) -> Result<Value, String> {
        if matches!(value, Value::Null | Value::Unset) {
            return Err(Self::explain_null(name));
        }

        let Some(pointer) = self.heap.memory.view(value) else {
            return Err(format!(
                "«{name}» es {} y no está en esta memoria. \
                 Reserva un bloque para tener la dirección de sus elementos.",
                value.kind().describe()
            ));
        };
        let count = index
            .as_number()
            .ok_or_else(|| index.value().kind().describe().to_owned());
        let moved = self.heap.memory.advance(&pointer, count, name, false)?;

        Ok(self.heap.memory.pointer_value(moved))
    }

    /// `Transferir(nombre[índice]…)`
    fn transfer_cell(
        &mut self,
        array: Packed,
        indexes: &[Packed],
        name: &str,
    ) -> Result<Value, String> {
        let (value, index, row) = self.read_row(array, indexes, name)?;

        if matches!(value, Value::Null | Value::Unset) || self.heap.memory.view(value).is_some() {
            return self.heap.transfer_element(value, index, row, None);
        }

        // En un arreglo no hay dueños: se explica como si fuera una variable.
        let item = self.read_item(value, index.value(), row)?;

        self.heap.transfer(item, row_name(name, indexes), None)
    }

    /// Las instrucciones que no hacen falta tener en el ciclo principal: ni son tantas como las demás ni cambian de función.
    pub(super) fn memory_step(
        &mut self,
        instruction: Instruction,
        call: &mut Call<'_>,
    ) -> Result<(), String> {
        let program = self.program;

        match instruction {
            Instruction::PointToItem {
                target,
                array,
                index,
                note: id,
            } => {
                let (array, index) = (call.get(array).value(), call.get(index));
                let name = Name::Text(note(program, id).name);
                let element = self.point_to_item(array, index, name)?;

                call.set(target, element);
            }
            Instruction::PointToCell {
                target,
                array,
                first,
                count,
                note: id,
            } => {
                let array = call.get(array);
                let indexes = row(call.registers, first, count);
                let (value, index, name) = self.read_row(array, indexes, note(program, id).name)?;
                let element = self.point_to_item(value, index, name)?;

                call.set(target, element);
            }
            Instruction::PointBehind {
                target,
                pointer,
                note: id,
            } => {
                let pointer = call.get(pointer).value();
                let Noted { name, label, .. } = note(program, id);
                let element = self.point_behind(pointer, name, label)?;

                call.set(target, element);
            }
            Instruction::AddressOfItem {
                target,
                array,
                index,
                note: id,
            } => {
                let (array, index) = (call.get(array).value(), call.get(index));
                let name = Name::Text(note(program, id).name);
                let address = self.address_of_item(array, index, name)?;

                call.set(target, address);
            }
            Instruction::AddressOfCell {
                target,
                array,
                first,
                count,
                note: id,
            } => {
                let array = call.get(array);
                let indexes = row(call.registers, first, count);
                let (value, index, name) = self.read_row(array, indexes, note(program, id).name)?;
                let address = self.address_of_item(value, index, name)?;

                call.set(target, address);
            }
            Instruction::AddressOfField {
                target,
                object,
                field,
                note: id,
            } => {
                let object = call.get(object).value();
                let name = Name::Text(note(program, id).name);
                let address = self.heap.address_of_field(object, field, name)?;

                call.set(target, address);
            }
            Instruction::OffsetOf {
                target,
                structure,
                field,
            } => {
                let offset = self.offset_of(structure.0, field)?;

                call.set(target, Packed::number(offset));
            }

            Instruction::SetOwner {
                variable,
                source,
                name,
            } => {
                let previous = self.unboxed(call.register(variable));
                let value = call.get(source);
                let memory = &mut self.heap.memory;
                let value = if let Some(value) = memory.quick_hold(previous.into(), value) {
                    value.value()
                } else {
                    memory.set_variable(previous, value.value(), text(self.program, name))?
                };

                self.set_owner(call, variable, value);
            }
            Instruction::HoldOwner { variable } => {
                let value = self.unboxed(call.register(variable));
                let memory = &mut self.heap.memory;
                let value = if let Some(value) = memory.quick_hold(Packed::UNSET, value.into()) {
                    value.value()
                } else {
                    memory.hold_variable(value)?
                };

                self.set_owner(call, variable, value);
            }
            Instruction::Discard { source } => self.heap.discard(call.get(source).value())?,
            Instruction::CheckOwner { source, name } => self
                .heap
                .memory
                .require_present(call.get(source).value(), self.name(name))?,
            Instruction::CopyToVariable {
                target,
                source,
                name,
            } => {
                let value = call.get(source).value();
                let value =
                    self.heap
                        .memory
                        .copy_value(value, self.name(name), Destination::Variable)?;

                call.set(target, value);
            }
            Instruction::CopyToPlace {
                target,
                source,
                holder,
                name,
            } => {
                let value = call.get(source).value();
                let holder = Destination::Place(call.get(holder).value());
                let value = self
                    .heap
                    .memory
                    .copy_value(value, self.name(name), holder)?;

                call.set(target, value);
            }
            Instruction::CopyToParameter {
                target,
                source,
                name,
            } => {
                let value = call.get(source).value();
                let value = self.heap.memory.pass_argument(value, self.name(name))?;

                call.set(target, value);
            }
            Instruction::HandOver {
                target,
                source,
                note: id,
            } => {
                let value = call.get(source);
                let Noted { name, line, .. } = note(program, id);
                let memory = &mut self.heap.memory;
                let value = match memory.quick_move(value, line) {
                    Some(moved) => moved,
                    None => memory.hand_over(value.value(), name, Some(line))?.into(),
                };

                call.set(target, value);
            }
            Instruction::CheckElement { source } => {
                self.heap.memory.require_element(call.get(source).value())?
            }
            Instruction::CheckMovable { source, name } => self
                .heap
                .memory
                .require_movable(call.get(source).value(), self.name(name))?,
            Instruction::Transfer {
                target,
                source,
                note: id,
            } => {
                let value = call.get(source);
                let Noted { name, line, .. } = note(program, id);
                let moved = match self.heap.memory.quick_move(value, line) {
                    Some(moved) => moved,
                    None => self
                        .heap
                        .transfer(value.value(), Name::Text(name), Some(line))?
                        .into(),
                };

                call.set(target, moved);
            }
            Instruction::TransferCell {
                target,
                array,
                first,
                count,
                note: id,
            } => {
                let array = call.get(array);
                let indexes = row(call.registers, first, count);
                let moved = self.transfer_cell(array, indexes, note(program, id).name)?;

                call.set(target, moved);
            }
            Instruction::TransferBehind {
                target,
                pointer,
                note: id,
            } => {
                let pointer = call.get(pointer).value();
                let Noted { name, label, .. } = note(program, id);

                self.require_dereference(pointer, name)?;

                let moved = self.heap.transfer_element(
                    pointer,
                    Packed::number(0.0),
                    Name::Text(name),
                    Some(label),
                )?;

                call.set(target, moved);
            }
            Instruction::TransferField {
                target,
                object,
                field,
                note: id,
            } => {
                let object = call.get(object);
                let moved = match self.heap.memory.quick_take(object, field) {
                    Some(moved) => moved,
                    None => {
                        let name = Name::Text(note(program, id).name);

                        self.heap
                            .transfer_field(object.value(), field, name)?
                            .into()
                    }
                };

                call.set(target, moved);
            }
            _ => return Err(DAMAGED.to_owned()),
        }
        Ok(())
    }

    fn offset_of(&self, structure: u16, field: MemberId) -> Result<f64, String> {
        self.heap
            .memory
            .field_offset(structure, field)
            .map(f64::from)
            .ok_or_else(|| {
                format!(
                    "«{OFFSET}» necesita una estructura y uno de sus campos, \
                     como en «{OFFSET}(Nodo.clave)»."
                )
            })
    }

    // ---- Variables dueñas

    /// Lo que tiene una variable. Si otra función la usa, está en una caja.
    pub(super) fn unboxed(&self, value: Value) -> Value {
        match value {
            Value::Cell(cell) => self.heap.cell(cell),
            value => value,
        }
    }

    /// Guarda un valor en una variable, o en su caja.
    fn set_owner(&mut self, call: &mut Call<'_>, variable: Register, value: Value) {
        if let Value::Cell(cell) = call.register(variable) {
            self.heap.set_cell(cell, value);
        } else {
            call.set(variable, value);
        }
    }

    // ---- Lo que termina con un bloque de código

    /// Empieza un bloque de código. Una variable en una caja ya empieza sin nada: la caja es nueva.
    pub(super) fn clear_variables(
        stack: &mut [Packed],
        base: usize,
        far: usize,
        variables: &[Variable],
    ) {
        for variable in variables {
            match variable.place {
                VariablePlace::Register(register) => {
                    stack[base + usize::from(register.0)] = Packed::UNSET;
                }
                VariablePlace::Far(slot) => stack[far_index(base, far, slot)] = Packed::UNSET,
                VariablePlace::Cell(_) | VariablePlace::FarCell(_) => {}
            }
        }
    }

    /// Termina un bloque de código. Primero, lo último que se guardó.
    pub(super) fn close_owners(
        &mut self,
        stack: &[Packed],
        base: usize,
        far: usize,
        owners: &[Variable],
    ) -> Result<(), String> {
        let program = self.program;
        let holdings = owners.iter().rev().map(|variable| {
            (
                Some(text(program, variable.name)),
                owner_value(stack, base, far, variable.place),
            )
        });

        self.heap.finish_values(holdings)
    }

    /// Lo mismo al terminar el programa, donde ya no importa qué siga prestado.
    pub(super) fn abandon_owners(
        &mut self,
        stack: &[Packed],
        base: usize,
        far: usize,
        owners: &[Variable],
    ) {
        for variable in owners.iter().rev() {
            let value = self.unboxed(owner_value(stack, base, far, variable.place));

            self.heap.memory.end_value(value);
        }
    }

    /// Terminó una instrucción, y nadie guardó lo que dieron sus llamadas.
    pub(super) fn settle(&mut self, slots: &mut [Packed]) -> Result<(), String> {
        let result = self
            .heap
            .finish_values(slots.iter().map(|slot| (None, slot.value())));

        slots.fill(Packed::UNSET);
        result
    }
}

/// Lo que hay en el sitio de una variable: su valor o su caja.
pub(super) fn owner_value(
    stack: &[Packed],
    base: usize,
    far: usize,
    place: VariablePlace,
) -> Value {
    let index = match place {
        VariablePlace::Register(register) | VariablePlace::Cell(register) => {
            base + usize::from(register.0)
        }
        VariablePlace::Far(slot) | VariablePlace::FarCell(slot) => far_index(base, far, slot),
    };

    stack[index].value()
}

/// El nombre de una fila: el de la variable, si no se ha usado ningún índice.
pub(super) const fn row_name<'a>(name: &'a str, indexes: &'a [Packed]) -> Name<'a> {
    if indexes.is_empty() {
        Name::Text(name)
    } else {
        Name::Row(name, indexes)
    }
}
