//! Una función mientras se genera: sus instrucciones, sus registros y dónde está cada variable.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use bytecode::{
    Capture, CaptureId, Constant, ConstantId, Function, Instruction, Label, Mark, Operand, Outline,
    OwnersId, Place, Register, Scope, Slot, Span, TextId, Variable, VariablePlace,
};

use super::Generator;
use crate::location::{Location, size};
use crate::semantics::symbols::{Names, ScopeId, SymbolId};

/// Hasta qué registro llegan las variables. Los siguientes son para los resultados intermedios.
const VARIABLE_REGISTERS: usize = 96;

/// Desde qué registro se guardan aparte los resultados intermedios, para que siempre queden libres los que hacen
/// falta para una llamada.
const DEEP_REGISTER: usize = 112;

/// Dónde está una variable.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Home {
    Near(Register),
    Far(Slot),
}

/// Dónde está una variable de otra función que contiene a la que está en curso.
#[derive(Debug, Clone, Copy)]
enum Outer {
    /// En el programa principal.
    Program(Slot),
    /// En una caja que tomó la función.
    Captured(CaptureId),
}

/// Un resultado que espera a que se calcule otro.
#[derive(Debug, Clone, Copy)]
pub(super) enum Held {
    Near(Operand),
    Far(Slot),
}

/// Hasta dónde llegaban los registros y las casillas en uso.
#[derive(Debug, Clone, Copy)]
pub(super) struct Level {
    register: usize,
    far: u32,
}

pub(super) struct Builder {
    /// El ámbito de la función.
    pub scope: ScopeId,
    /// Dónde está cada variable de la función.
    homes: HashMap<SymbolId, Home>,
    /// Las variables que toma de la que la contiene.
    captured: Vec<SymbolId>,
    /// El primer registro libre y la primera casilla libre.
    level: Level,
    /// A qué instrucción lleva cada etiqueta.
    labels: Vec<Option<u32>>,
    constants: HashMap<ConstantKey, ConstantId>,
    /// Las variables que pueden ser dueñas de un bloque de memoria, y terminan con su bloque de código.
    pub held: HashSet<SymbolId>,
    /// Los bloques de código abiertos que tienen alguna, de fuera hacia dentro.
    pub open: Vec<OwnersId>,
    /// Las casillas que quedan para lo que dan las llamadas de la instrucción en curso, si nadie lo guarda.
    pub loose: Range<u32>,
    /// Los tramos de instrucciones que no han terminado, de fuera hacia dentro.
    spans: Vec<usize>,
    /// Los ámbitos que no han terminado, de fuera hacia dentro.
    scopes: Vec<usize>,
    /// De dónde sale lo que se genera.
    pub place: Option<Place>,
    /// Si después de cada llamada se atiende lo que ocurrió en las ventanas.
    pub attends: bool,
    function: Function,
}

/// Una constante, para no repetirla. Dos ceros con distinto signo son dos constantes.
#[derive(PartialEq, Eq, Hash)]
enum ConstantKey {
    Null,
    Boolean(bool),
    Number(u64),
    Text(u32),
    Function(u32),
    Library(u16),
    Type(u16),
}

impl Builder {
    pub fn new(name: TextId, scope: ScopeId) -> Self {
        Self {
            scope,
            homes: HashMap::new(),
            captured: Vec::new(),
            level: Level {
                register: 0,
                far: 0,
            },
            labels: Vec::new(),
            constants: HashMap::new(),
            held: HashSet::new(),
            open: Vec::new(),
            loose: 0..0,
            spans: Vec::new(),
            scopes: Vec::new(),
            place: None,
            attends: false,
            function: Function {
                name,
                ..Function::default()
            },
        }
    }

    pub fn set_parameters(&mut self, count: usize) {
        self.function.parameters = u8::try_from(count).expect("ya se comprobó cuántos son");
        self.level.register = count;
    }

    /// La función puede tener que esperar a una persona o al disco.
    pub const fn set_waiting(&mut self) {
        self.function.can_wait = true;
    }

    pub fn ends_with_return(&self) -> bool {
        // Algo que salte hasta el final también tiene que terminar.
        let end = size(self.function.code.len());

        matches!(self.function.code.last(), Some(Instruction::Return { .. }))
            && !self.labels.contains(&Some(end))
    }

    /// Las variables que pueden ser dueñas en un bloque de código.
    pub fn add_owners(&mut self, owners: Vec<Variable>) -> OwnersId {
        self.function.owners.push(owners);
        OwnersId(size(self.function.owners.len() - 1))
    }

    /// Empieza un tramo de instrucciones que tienen algo que terminar.
    fn start_span(&mut self, held: bytecode::Held) {
        let start = size(self.function.code.len());

        self.spans.push(self.function.spans.len());
        self.function.spans.push(Span {
            start,
            end: start,
            held,
        });
    }

    /// Termina el último que empezó.
    fn end_span(&mut self) {
        let span = self.spans.pop().expect("empezó alguno");

        self.function.spans[span].end = size(self.function.code.len());
    }

    pub fn set_outline(&mut self, outline: Outline) {
        self.function.outline = Some(outline);
    }

    /// Empieza a ver unas variables. Da su ámbito.
    pub fn open_scope(&mut self, variables: Vec<Variable>) -> u32 {
        let start = size(self.function.code.len());
        let scopes = self.known_scopes();

        scopes.push(Scope {
            start,
            end: start,
            variables,
        });

        let scope = scopes.len() - 1;

        self.scopes.push(scope);
        size(scope)
    }

    /// Termina el último ámbito que empezó.
    pub fn close_scope(&mut self) {
        let end = size(self.function.code.len());
        let scope = self.scopes.pop().expect("empezó alguno");

        self.known_scopes()[scope].end = end;
    }

    fn known_scopes(&mut self) -> &mut Vec<Scope> {
        let outline = self.function.outline.as_mut();

        &mut outline.expect("la función se puede seguir").scopes
    }

    /// La función terminada, con cada etiqueta en su instrucción.
    pub fn finish(mut self) -> Function {
        // Los del programa principal duran hasta el final.
        while !self.spans.is_empty() {
            self.end_span();
        }
        while !self.scopes.is_empty() {
            self.close_scope();
        }
        for instruction in &mut self.function.code {
            if let Some(label) = instruction.label_mut() {
                label.0 = self.labels[label.0 as usize].expect("toda etiqueta se coloca");
            }
        }
        self.function
    }
}

/// Un lugar del programa, como se guarda en el bytecode.
pub(super) fn place_of(place: Location) -> Place {
    Place {
        file: size(place.file.index()),
        start_line: place.start_line,
        start_column: place.start_column,
        end_line: place.end_line,
        end_column: place.end_column,
    }
}

impl Generator<'_> {
    // ---- Instrucciones

    /// Lo que se genere desde ahora es de un lugar del programa.
    pub(super) fn at(&mut self, place: Location) {
        self.builder().place = Some(place_of(place));
    }

    /// Lo que se genere desde ahora tiene algo que terminar si un error lo interrumpe. Sólo importa si el programa puede
    /// seguir después.
    pub(super) fn start_span(&mut self, held: bytecode::Held) {
        if self.assert_error.is_some() {
            self.builder().start_span(held);
        }
    }

    /// Termina el último tramo.
    pub(super) fn end_span(&mut self) {
        if self.assert_error.is_some() {
            self.builder().end_span();
        }
    }

    pub(super) fn emit(&mut self, instruction: Instruction) {
        let builder = self.builder();
        let start = size(builder.function.code.len());

        if let Some(place) = builder.place
            && builder.function.marks.last().map(|mark| mark.place) != Some(place)
        {
            builder.function.marks.push(Mark { start, place });
        }
        builder.function.code.push(instruction);
    }

    /// Un sitio al que saltar, que se coloca después.
    pub(super) fn label(&mut self) -> Label {
        let builder = self.builder();

        builder.labels.push(None);
        Label(size(builder.labels.len() - 1))
    }

    /// Coloca una etiqueta en la siguiente instrucción.
    pub(super) fn place_label(&mut self, label: Label) {
        let builder = self.builder();

        builder.labels[label.0 as usize] = Some(size(builder.function.code.len()));
    }

    // ---- Constantes

    pub(super) fn constant_operand(&mut self, constant: Constant) -> Operand {
        let key = match constant {
            Constant::Null => ConstantKey::Null,
            Constant::Boolean(value) => ConstantKey::Boolean(value),
            Constant::Number(number) => ConstantKey::Number(number.to_bits()),
            Constant::Text(id) => ConstantKey::Text(id.0),
            Constant::Function(id) => ConstantKey::Function(id.0),
            Constant::Library(id) => ConstantKey::Library(id.0),
            Constant::Type(id) => ConstantKey::Type(id.0),
        };
        let builder = self.builder();
        let next = ConstantId(size(builder.function.constants.len()));
        let id = *builder.constants.entry(key).or_insert_with(|| {
            builder.function.constants.push(constant);
            next
        });

        // Sólo una función con decenas de miles de constantes tiene alguna que no cabe en un operando.
        Operand::constant(id).unwrap_or_else(|| {
            let target = self.temporary();

            self.emit(Instruction::LoadConstant {
                target,
                constant: id,
            });
            Operand::register(target)
        })
    }

    // ---- Registros

    pub(super) fn level(&mut self) -> Level {
        self.builder().level
    }

    /// Deja libres los registros y las casillas que se tomaron desde un nivel.
    pub(super) fn release(&mut self, level: Level) {
        self.builder().level = level;
    }

    /// Lo mismo, pero sólo con los registros.
    pub(super) fn release_registers(&mut self, level: Level) {
        self.builder().level.register = level.register;
    }

    /// Si quedan pocos registros, y lo que se guarde un rato debe ir a otra parte.
    pub(super) fn is_deep(&mut self) -> bool {
        self.builder().level.register > DEEP_REGISTER
    }

    /// El primer registro libre.
    pub(super) fn next_register(&mut self) -> Register {
        Register(u8::try_from(self.builder().level.register).expect("siempre quedan registros"))
    }

    /// Toma el primer registro libre.
    pub(super) fn temporary(&mut self) -> Register {
        let register = self.next_register();

        self.builder().level.register += 1;
        register
    }

    pub(super) fn far_slot(&mut self) -> Slot {
        Slot(self.far_slots(1).start)
    }

    /// Toma unas casillas seguidas.
    pub(super) fn far_slots(&mut self, count: usize) -> Range<u32> {
        let builder = self.builder();
        let first = builder.level.far;

        builder.level.far += size(count);
        builder.function.far_slots = builder.function.far_slots.max(builder.level.far);
        first..builder.level.far
    }

    /// Guarda un resultado mientras se calcula otro. `level` es el de antes de calcularlo, y `scratch`, el registro que
    /// se podía usar; devuelve también el que sigue libre.
    pub(super) fn hold(
        &mut self,
        operand: Operand,
        level: Level,
        scratch: Option<Register>,
    ) -> (Held, Option<Register>) {
        let is_scratch = scratch.is_some_and(|scratch| operand == Operand::register(scratch));
        let is_temporary =
            is_scratch || (!operand.is_constant() && operand.index() >= level.register);

        if is_temporary && self.is_deep() {
            let held = self.set_aside(operand);

            self.release_registers(level);
            (held, scratch)
        } else {
            (Held::Near(operand), scratch.filter(|_| !is_scratch))
        }
    }

    /// Guarda un resultado en una casilla lejana.
    pub(super) fn set_aside(&mut self, source: Operand) -> Held {
        let slot = self.far_slot();

        self.emit(Instruction::StoreFar { slot, source });
        Held::Far(slot)
    }

    /// Recupera un resultado guardado.
    pub(super) fn recall(&mut self, held: Held) -> Operand {
        match held {
            Held::Near(operand) => operand,
            Held::Far(slot) => {
                let target = self.temporary();

                self.emit(Instruction::LoadFar { target, slot });
                Operand::register(target)
            }
        }
    }

    // ---- Variables

    /// Busca sitio para una variable que empieza a existir. Si va en una caja, la crea.
    pub(super) fn declare(&mut self, symbol: SymbolId) -> Home {
        let home = if self.builder().level.register < VARIABLE_REGISTERS {
            Home::Near(self.temporary())
        } else {
            Home::Far(self.far_slot())
        };

        self.builder().homes.insert(symbol, home);
        if self.captures.is_shared(symbol) {
            match home {
                Home::Near(cell) => self.emit(Instruction::NewCell { cell }),
                Home::Far(slot) => {
                    let level = self.level();
                    let cell = self.temporary();

                    self.emit(Instruction::NewCell { cell });
                    self.emit(Instruction::StoreFar {
                        slot,
                        source: Operand::register(cell),
                    });
                    self.release(level);
                }
            }
        }
        home
    }

    /// Un parámetro llega en su registro.
    pub(super) fn declare_parameter(&mut self, symbol: SymbolId, index: usize) {
        let register = Register(u8::try_from(index).expect("ya se comprobó cuántos son"));

        self.builder().homes.insert(symbol, Home::Near(register));
        if self.captures.is_shared(symbol) {
            self.emit(Instruction::BoxCell { cell: register });
        }
    }

    /// Dónde está una variable de la función en curso, si ya existe.
    pub(super) fn home(&mut self, symbol: SymbolId) -> Option<Home> {
        self.builder().homes.get(&symbol).copied()
    }

    /// Dónde está una variable, o su caja.
    pub(super) fn variable_place(&mut self, symbol: SymbolId) -> VariablePlace {
        let home = self.home(symbol).expect("la variable ya existe");

        match (home, self.captures.is_shared(symbol)) {
            (Home::Near(register), false) => VariablePlace::Register(register),
            (Home::Near(register), true) => VariablePlace::Cell(register),
            (Home::Far(slot), false) => VariablePlace::Far(slot),
            (Home::Far(slot), true) => VariablePlace::FarCell(slot),
        }
    }

    /// El registro donde está lo que guarda una variable: su valor o su caja.
    pub(super) fn home_register(&mut self, home: Home, scratch: Option<Register>) -> Register {
        match home {
            Home::Near(register) => register,
            Home::Far(slot) => {
                let target = scratch.unwrap_or_else(|| self.temporary());

                self.emit(Instruction::LoadFar { target, slot });
                target
            }
        }
    }

    /// Si una variable es de la función en curso, y no de otra que la contiene.
    pub(super) fn is_own(&mut self, symbol: SymbolId) -> bool {
        self.names.owner(self.names.symbol(symbol).scope) == self.builder().scope
    }

    /// Lee una variable. Si está en un registro no hace falta ninguna instrucción.
    pub(super) fn read_variable(&mut self, symbol: SymbolId, scratch: Option<Register>) -> Operand {
        let name = self.names.symbol(symbol).name.clone();

        if self.is_own(symbol) {
            let home = self.home(symbol).expect("la variable ya existe");

            if !self.captures.is_shared(symbol) {
                let register = self.home_register(home, scratch);

                if self.captures.is_changed(symbol) {
                    // Su valor es el de ahora, aunque después la cambie una función.
                    let target = scratch.unwrap_or_else(|| self.temporary());

                    self.copy(target, Operand::register(register));
                    return Operand::register(target);
                }
                return Operand::register(register);
            }

            let target = scratch.unwrap_or_else(|| self.temporary());
            let name = self.text(&name);
            let cell = match home {
                Home::Near(cell) => cell,
                Home::Far(slot) => {
                    self.emit(Instruction::LoadFar { target, slot });
                    target
                }
            };

            self.emit(Instruction::LoadCell { target, cell, name });
            return Operand::register(target);
        }

        let target = scratch.unwrap_or_else(|| self.temporary());
        let name = self.text(&name);

        let place = self.outer_place(symbol);

        self.emit(match place {
            Outer::Program(slot) => Instruction::LoadOuter { target, slot, name },
            Outer::Captured(capture) => Instruction::LoadCaptured {
                target,
                capture,
                name,
            },
        });
        Operand::register(target)
    }

    /// Dónde está una variable de otra función que contiene a la que está en curso.
    fn outer_place(&mut self, symbol: SymbolId) -> Outer {
        let owner = self.names.owner(self.names.symbol(symbol).scope);

        if owner == Names::PROGRAM && !self.captures.is_shared(symbol) {
            // Las variables del nivel principal se colocan antes de generar ninguna función.
            Outer::Program(match self.builders[0].homes[&symbol] {
                Home::Near(register) => Slot(u32::from(register.0)),
                Home::Far(slot) => Slot(slot.0 + 256),
            })
        } else {
            let last = self.builders.len() - 1;

            Outer::Captured(self.capture(last, symbol))
        }
    }

    /// Guarda un valor ya calculado en una variable.
    pub(super) fn write_variable(&mut self, symbol: SymbolId, source: Operand) {
        // Una función sólo puede cambiar las de fuera con `leer`.
        if !self.is_own(symbol) {
            let names = self.names;
            let name = self.text(&names.symbol(symbol).name);

            let place = self.outer_place(symbol);

            self.emit(match place {
                Outer::Program(slot) => Instruction::StoreOuter { slot, source, name },
                Outer::Captured(capture) => Instruction::StoreCaptured {
                    capture,
                    source,
                    name,
                },
            });
            return;
        }

        let home = self.home(symbol).expect("la variable ya existe");

        if self.captures.is_shared(symbol) {
            let level = self.level();
            let cell = self.home_register(home, None);

            self.emit(Instruction::StoreCell { cell, source });
            self.release(level);
            return;
        }
        match home {
            Home::Near(target) => {
                if source != Operand::register(target) {
                    self.emit(Instruction::Copy { target, source });
                }
            }
            Home::Far(slot) => self.emit(Instruction::StoreFar { slot, source }),
        }
    }

    /// Cambia la caja de una variable por otra nueva con lo mismo.
    pub(super) fn renew(&mut self, symbol: SymbolId) {
        let level = self.level();
        let home = self.home(symbol).expect("la variable ya existe");
        let cell = self.home_register(home, None);

        self.emit(Instruction::RenewCell { cell });
        if let Home::Far(slot) = home {
            self.emit(Instruction::StoreFar {
                slot,
                source: Operand::register(cell),
            });
        }
        self.release(level);
    }

    /// Qué número tiene, para una función en curso, una variable de otra que la contiene.
    fn capture(&mut self, builder: usize, symbol: SymbolId) -> CaptureId {
        let known = self.builders[builder]
            .captured
            .iter()
            .position(|&other| other == symbol);
        let position = if let Some(position) = known {
            position
        } else {
            let outer = &self.builders[builder - 1];
            let owner = self.names.owner(self.names.symbol(symbol).scope);
            let capture = if outer.scope == owner {
                match outer.homes[&symbol] {
                    Home::Near(register) => Capture::Register(register),
                    Home::Far(slot) => Capture::Far(slot),
                }
            } else {
                Capture::Captured(self.capture(builder - 1, symbol))
            };
            let builder = &mut self.builders[builder];

            builder.captured.push(symbol);
            builder.function.captures.push(capture);
            builder.captured.len() - 1
        };

        CaptureId(u16::try_from(position).expect("una función no usa tantas variables de otra"))
    }
}
