//! Las instrucciones de CLRS VM.
//!
//! Es una máquina de registros. Cada llamada tiene los suyos, 256 como mucho, y los demás datos de una función
//! muy grande van a sus casillas lejanas. Un operando es un registro o una constante de la función.

use crate::file::{ReadError, Reader, Writer};
use crate::program::{Function, Program};

/// Un registro de la llamada en curso.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Register(pub u8);

/// Un registro o una constante.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Operand(u16);

/// Una casilla lejana de la función en curso. En `LoadOuter` y en `StoreOuter`, una del programa principal: las 256
/// primeras son sus registros y las demás, sus casillas lejanas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Slot(pub u32);

/// Una de las variables que una función toma de la que la contiene.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CaptureId(pub u16);

/// Una constante de la función.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ConstantId(pub u32);

/// Una función del programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct FunctionId(pub u32);

/// Una de las funciones de biblioteca que usa el programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct LibraryId(pub u16);

/// Un texto del programa: una cadena o un nombre.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Hash)]
pub struct TextId(pub u32);

/// Un nombre que va después de un punto: el de un campo o el de un método.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct MemberId(pub u16);

/// El tipo de los elementos de un bloque de memoria. Los primeros son los de la biblioteca, en el orden del catálogo, y
/// los demás, las estructuras del programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct TypeId(pub u16);

/// Cómo se escribió algo y en qué línea, para explicar un error.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NoteId(pub u32);

/// Las variables dueñas de un bloque de código de la función.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OwnersId(pub u32);

/// Un punto del código cuya cobertura se mide.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PointId(pub u32);

/// Un paso del programa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StepId(pub u32);

/// Un ámbito de una función: las variables que declara un bloque de código.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScopeId(pub u32);

/// Una instrucción de la misma función, contando desde cero.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Label(pub u32);

/// Cuántos registros seguidos se usan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Count(pub u8);

/// De dónde sale una de las variables que captura una función.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Capture {
    /// De un registro de la función que la contiene.
    Register(Register),
    /// De una de sus casillas lejanas.
    Far(Slot),
    /// De lo que ella misma capturó.
    Captured(CaptureId),
}

impl Operand {
    const CONSTANT: u16 = 1 << 15;

    /// Cuántas constantes de una función pueden ser operandos.
    pub const MAXIMUM_CONSTANTS: usize = Self::CONSTANT as usize;

    /// Un registro.
    pub const fn register(register: Register) -> Self {
        Self(register.0 as u16)
    }

    /// Una constante, si es de las que pueden ser operandos.
    pub fn constant(constant: ConstantId) -> Option<Self> {
        u16::try_from(constant.0)
            .ok()
            .filter(|&index| index < Self::CONSTANT)
            .map(|index| Self(index | Self::CONSTANT))
    }

    /// Si es una constante. Si no, es un registro.
    #[inline]
    pub const fn is_constant(self) -> bool {
        self.0 & Self::CONSTANT != 0
    }

    /// El número de la constante o del registro.
    #[inline]
    pub const fn index(self) -> usize {
        (self.0 & !Self::CONSTANT) as usize
    }

    /// El registro, si es uno.
    #[inline]
    #[allow(
        clippy::cast_possible_truncation,
        reason = "un registro cabe en ocho bits"
    )]
    pub const fn as_register(self) -> Register {
        Register(self.0 as u8)
    }
}

/// Un dato de una instrucción: cómo se guarda, se comprueba y se muestra.
pub(crate) trait Field: Copy {
    fn write(self, writer: &mut Writer);
    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError>;
    /// Si existe lo que nombra.
    fn is_valid(self, function: &Function, program: &Program) -> bool;
    fn show(self, function: &Function, program: &Program) -> String;
}

macro_rules! instructions {
    ($($(#[$note:meta])* $name:ident = $text:literal { $($field:ident: $kind:ty),* $(,)? })*) => {
        /// Una instrucción. Los nombres sólo sirven para explicar un error.
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        #[allow(missing_docs, reason = "lo que hace cada instrucción explica sus datos")]
        pub enum Instruction {
            $($(#[$note])* $name { $($field: $kind),* },)*
        }

        /// El número de cada instrucción en un archivo.
        #[derive(Clone, Copy)]
        enum Code {
            $($name,)*
        }

        impl Instruction {
            /// Cómo se llama al mostrar el bytecode.
            pub const fn name(&self) -> &'static str {
                match self {
                    $(Self::$name { .. } => $text,)*
                }
            }

            pub(crate) fn write(self, writer: &mut Writer) {
                match self {
                    $(Self::$name { $($field),* } => {
                        writer.byte(Code::$name as u8);
                        $($field.write(writer);)*
                    })*
                }
            }

            pub(crate) fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
                let code = reader.byte()?;

                $(if code == Code::$name as u8 {
                    return Ok(Self::$name { $($field: Field::read(reader)?),* });
                })*
                Err(ReadError::Damaged)
            }

            /// Si existe todo lo que nombra: sus constantes, sus funciones, sus saltos…
            pub(crate) fn is_valid(self, function: &Function, program: &Program) -> bool {
                match self {
                    $(Self::$name { $($field),* } => {
                        true $(&& $field.is_valid(function, program))*
                    })*
                }
            }

            pub(crate) fn show(self, function: &Function, program: &Program) -> Vec<String> {
                match self {
                    $(Self::$name { $($field),* } => {
                        vec![$($field.show(function, program)),*]
                    })*
                }
            }
        }
    };
}

instructions! {
    // ---- Datos
    /// Copia un valor.
    Copy = "copiar" { target: Register, source: Operand }
    /// Copia una constante de las que no caben en un operando.
    LoadConstant = "cargar_constante" { target: Register, constant: ConstantId }
    /// Lee una casilla lejana.
    LoadFar = "leer_lejana" { target: Register, slot: Slot }
    /// Guarda en una casilla lejana.
    StoreFar = "guardar_lejana" { slot: Slot, source: Operand }
    /// Lee una variable del programa principal desde una función. Falla si todavía no tiene valor.
    LoadOuter = "leer_exterior" { target: Register, slot: Slot, name: TextId }
    /// Guarda en una variable del programa principal lo que leyó una función. Falla si todavía no tiene valor.
    StoreOuter = "guardar_exterior" { slot: Slot, source: Operand, name: TextId }

    // ---- Variables que comparte una función con las que contiene
    /// Crea una caja para una variable que otra función va a usar, todavía sin valor.
    NewCell = "crear_caja" { cell: Register }
    /// Mete en una caja nueva lo que tiene un registro.
    BoxCell = "meter_en_caja" { cell: Register }
    /// Cambia una caja por otra nueva con lo mismo: cada vuelta de un ciclo tiene la suya.
    RenewCell = "renovar_caja" { cell: Register }
    /// Lee una caja. Falla si todavía no tiene valor.
    LoadCell = "leer_caja" { target: Register, cell: Register, name: TextId }
    /// Guarda en una caja.
    StoreCell = "guardar_caja" { cell: Register, source: Operand }
    /// Lee una variable de la función que contiene a ésta. Falla si todavía no tiene valor.
    LoadCaptured = "leer_capturada" { target: Register, capture: CaptureId, name: TextId }
    /// Guarda en una variable de la función que contiene a ésta lo que leyó. Falla si todavía no tiene valor.
    StoreCaptured = "guardar_capturada" { capture: CaptureId, source: Operand, name: TextId }
    /// Crea una función con las cajas de las variables que usa.
    NewClosure = "crear_funcion" { target: Register, function: FunctionId }

    // ---- Operaciones
    /// Suma números o une textos.
    Add = "sumar" { target: Register, left: Operand, right: Operand }
    /// Resta.
    Subtract = "restar" { target: Register, left: Operand, right: Operand }
    /// Multiplica.
    Multiply = "multiplicar" { target: Register, left: Operand, right: Operand }
    /// Divide.
    Divide = "dividir" { target: Register, left: Operand, right: Operand }
    /// El resto de una división.
    Modulo = "modulo" { target: Register, left: Operand, right: Operand }
    /// Eleva a una potencia.
    Power = "elevar" { target: Register, left: Operand, right: Operand }
    /// Cambia el signo.
    Negate = "negar" { target: Register, source: Operand }
    /// Convierte en número, como un `+` delante.
    ToNumber = "a_numero" { target: Register, source: Operand }
    /// Lo contrario de una condición.
    Not = "no" { target: Register, source: Operand }
    /// Si dos valores son iguales.
    Equal = "igual" { target: Register, left: Operand, right: Operand }
    /// Si dos valores son distintos.
    NotEqual = "distinto" { target: Register, left: Operand, right: Operand }
    /// Si el primero es menor.
    Less = "menor" { target: Register, left: Operand, right: Operand }
    /// Si el primero es menor o igual.
    LessOrEqual = "menor_o_igual" { target: Register, left: Operand, right: Operand }

    // ---- Saltos
    /// Sigue en otra instrucción.
    Jump = "saltar" { to: Label }
    /// Salta si se cumple una condición.
    JumpIfTrue = "saltar_si" { condition: Operand, to: Label }
    /// Salta si no se cumple.
    JumpIfFalse = "saltar_si_no" { condition: Operand, to: Label }
    /// Salta si son iguales.
    JumpIfEqual = "saltar_si_igual" { left: Operand, right: Operand, to: Label }
    /// Salta si son distintos.
    JumpIfNotEqual = "saltar_si_distinto" { left: Operand, right: Operand, to: Label }
    /// Salta si el primero es menor.
    JumpIfLess = "saltar_si_menor" { left: Operand, right: Operand, to: Label }
    /// Salta si el primero no es menor. No es lo mismo que mayor o igual: algo puede no ser un número.
    JumpIfNotLess = "saltar_si_no_menor" { left: Operand, right: Operand, to: Label }
    /// Salta si el primero es menor o igual.
    JumpIfLessOrEqual = "saltar_si_menor_o_igual" { left: Operand, right: Operand, to: Label }
    /// Salta si el primero no es menor ni igual.
    JumpIfNotLessOrEqual = "saltar_si_no_menor_o_igual" { left: Operand, right: Operand, to: Label }

    // ---- Ciclos `para`
    /// Falla si un paso calculado no es un número mayor que cero.
    CheckStep = "revisar_paso" { step: Operand }
    /// Suma el paso a la variable de un ciclo.
    StepUp = "avanzar" { variable: Register, step: Operand }
    /// Resta el paso a la variable de un ciclo.
    StepDown = "retroceder" { variable: Register, step: Operand }
    /// Suma el paso y repite si la variable no pasa del límite.
    LoopUp = "repetir_hasta" { variable: Register, step: Operand, limit: Operand, to: Label }
    /// Resta el paso y repite si la variable no baja del límite.
    LoopDown = "repetir_bajahasta" { variable: Register, step: Operand, limit: Operand, to: Label }

    // ---- Arreglos
    /// Crea un arreglo con lo que hay en unos registros seguidos.
    NewArray = "crear_arreglo" { target: Register, first: Register, count: Count }
    /// Añade más elementos al final de un arreglo que se está creando.
    Extend = "ampliar_arreglo" { array: Register, first: Register, count: Count }
    /// `nombre[índice]`.
    ReadItem = "leer_posicion" { target: Register, array: Operand, index: Operand, name: TextId }
    /// `nombre[índice] = valor`.
    WriteItem = "guardar_posicion" { array: Operand, index: Operand, value: Operand, name: TextId }
    /// `nombre[fila][columna]…`, con los índices en unos registros seguidos.
    ReadCell = "leer_celda" { target: Register, array: Operand, first: Register, count: Count, name: TextId }
    /// `nombre[fila][columna]… = valor`.
    WriteCell = "guardar_celda" { array: Operand, first: Register, count: Count, value: Operand, name: TextId }

    // ---- Funciones
    /// Llama a una función del programa. Sus argumentos están en unos registros seguidos.
    Call = "llamar" { target: Register, function: FunctionId, first: Register }
    /// Falla si lo que tiene una variable no es una función que admita esos argumentos. Se comprueba antes de
    /// calcularlos.
    CheckCallable = "revisar_funcion" { callee: Operand, count: Count, name: TextId }
    /// Llama a la función que tiene una variable.
    CallValue = "llamar_valor" { target: Register, callee: Operand, first: Register, count: Count }
    /// Llama a una función de biblioteca.
    CallLibrary = "llamar_biblioteca" { target: Register, function: LibraryId, first: Register, count: Count }
    /// Lo mismo, con una que necesita saber desde dónde se la llama.
    CallLibraryFrom = "llamar_biblioteca_desde" { target: Register, function: LibraryId, first: Register, count: Count, note: NoteId }
    /// Llama al método de la estructura a la que apunta el primero de unos registros seguidos. Los demás son sus
    /// argumentos.
    CallMethod = "llamar_metodo" { target: Register, method: MemberId, first: Register, count: Count, note: NoteId }
    /// Termina la función con un resultado. En el programa principal, termina el programa.
    Return = "retornar" { value: Operand }

    // ---- Memoria
    /// `*puntero`.
    ReadPointer = "leer_puntero" { target: Register, pointer: Operand, note: NoteId }
    /// `*puntero = valor`.
    WritePointer = "guardar_puntero" { pointer: Operand, value: Operand, note: NoteId }
    /// `nodo.campo`.
    ReadField = "leer_campo" { target: Register, object: Operand, field: MemberId, note: NoteId }
    /// `nodo.campo = valor`.
    WriteField = "guardar_campo" { object: Operand, field: MemberId, value: Operand, note: NoteId }
    /// `nombre[índice].campo`.
    ReadItemField = "leer_campo_de_posicion" { target: Register, array: Operand, index: Operand, field: MemberId, note: NoteId }
    /// Lo que va antes del punto en `nombre[índice].campo`: un puntero a esa estructura, o el que esté guardado ahí.
    PointToItem = "apuntar_a_posicion" { target: Register, array: Operand, index: Operand, note: NoteId }
    /// Lo mismo en `nombre[fila][columna]….campo`, con los índices en unos registros seguidos.
    PointToCell = "apuntar_a_celda" { target: Register, array: Operand, first: Register, count: Count, note: NoteId }
    /// Lo mismo en `(*puntero).campo`.
    PointBehind = "apuntar_al_destino" { target: Register, pointer: Operand, note: NoteId }
    /// `Direccion(nombre[índice])`.
    AddressOfItem = "direccion_de_posicion" { target: Register, array: Operand, index: Operand, note: NoteId }
    /// `Direccion(nombre[fila][columna]…)`.
    AddressOfCell = "direccion_de_celda" { target: Register, array: Operand, first: Register, count: Count, note: NoteId }
    /// `Direccion(nodo.campo)`.
    AddressOfField = "direccion_de_campo" { target: Register, object: Operand, field: MemberId, note: NoteId }
    /// `Desplazamiento(Estructura.campo)`.
    OffsetOf = "desplazamiento" { target: Register, structure: TypeId, field: MemberId }

    // ---- Propiedad de los bloques de memoria
    /// Empieza un bloque de código: sus variables dueñas todavía no tienen nada.
    OpenOwners = "abrir_duenos" { owners: OwnersId }
    /// Guarda un valor en una variable que puede ser dueña. Lo que tenía termina.
    SetOwner = "guardar_en_dueno" { variable: Register, source: Operand, name: TextId }
    /// Un parámetro pasa a ser el dueño de lo que recibe.
    HoldOwner = "recibir_dueno" { variable: Register }
    /// Termina un bloque de código, y con él lo que tienen sus variables dueñas.
    CloseOwners = "cerrar_duenos" { owners: OwnersId }
    /// Lo mismo al terminar el programa, donde ya no importa qué siga prestado.
    AbandonOwners = "soltar_duenos" { owners: OwnersId }
    /// Unas casillas lejanas, desde la primera hasta la anterior a la última, se quedan sin valor.
    ClearSlots = "vaciar_casillas" { first: Slot, last: Slot }
    /// Termina lo que hay en unas casillas lejanas: lo que dieron unas llamadas y nadie guardó.
    SettleSlots = "terminar_casillas" { first: Slot, last: Slot }
    /// Termina lo que devuelve una llamada que es toda la instrucción.
    Discard = "descartar" { source: Operand }
    /// Falla si una variable ya no tiene su bloque.
    CheckOwner = "revisar_dueno" { source: Operand, name: TextId }
    /// Lo que se copia de un sitio a una variable. Un bloque con propiedad no se copia así.
    CopyToVariable = "copiar_a_variable" { target: Register, source: Operand, name: TextId }
    /// Lo mismo, a una posición o a un campo. `holder` es la variable que lo tiene, o NULO si no es de una sola.
    CopyToPlace = "copiar_a_posicion" { target: Register, source: Operand, holder: Operand, name: TextId }
    /// Lo mismo, a un parámetro: un préstamo se presta a su vez.
    CopyToParameter = "copiar_a_parametro" { target: Register, source: Operand, name: TextId }
    /// Lo que devuelve una función, si está en una variable suya: entrega lo que tiene.
    HandOver = "entregar" { target: Register, source: Operand, note: NoteId }
    /// Falla si un valor no se puede guardar en un arreglo.
    CheckElement = "revisar_elemento" { source: Operand }
    /// Falla si un puntero no se puede avanzar.
    CheckMovable = "revisar_avance" { source: Operand, name: TextId }
    /// `Transferir(variable)`.
    Transfer = "transferir" { target: Register, source: Operand, note: NoteId }
    /// `Transferir(nombre[índice]…)`, con uno o más índices.
    TransferCell = "transferir_celda" { target: Register, array: Operand, first: Register, count: Count, note: NoteId }
    /// `Transferir(*puntero)`.
    TransferBehind = "transferir_destino" { target: Register, pointer: Operand, note: NoteId }
    /// `Transferir(nodo.campo)`.
    TransferField = "transferir_campo" { target: Register, object: Operand, field: MemberId, note: NoteId }

    // ---- Pruebas
    /// Llama a la función que recibe `AfirmarError`, con los argumentos de un arreglo. Si falla, deja el mensaje del error y
    /// sigue en otra instrucción.
    CallGuarded = "llamar_vigilada" { target: Register, callee: Operand, arguments: Operand, to: Label }
    /// Falla porque esa función terminó sin ningún error, con un resultado.
    RejectSuccess = "fallar_sin_error" { callee: Operand, result: Operand }
    /// Deja que se atienda lo que el programa provocó en sus ventanas. Va después de una llamada.
    Attend = "atender" { }
    /// Si se agotó el tiempo de una prueba, la detiene. Va en cada función y en cada vuelta de un ciclo.
    CheckStop = "revisar_parada" { }
    /// Cuenta que se pasó por un punto.
    CountPoint = "contar" { point: PointId }
    /// Cuenta si una condición se cumplió.
    CountCondition = "contar_condicion" { condition: Operand, point: PointId }

    // ---- Seguimiento
    /// El programa llega a una instrucción de las que escribió la persona. Quien lo sigue lo anota, y puede detenerlo.
    Step = "paso" { step: StepId }
    /// Empieza una función.
    Enter = "entrar" { }
    /// Termina, justo antes de `Return`.
    Leave = "salir" { }
    /// Empieza un bloque de código: sus variables todavía no tienen valor, aunque sus registros se usaran antes.
    ClearVariables = "olvidar_variables" { scope: ScopeId }

    // ---- Consola
    /// Escribe una línea con lo que hay en unos registros seguidos.
    Write = "escribir" { first: Register, count: Count }
    /// Escribe una línea con los elementos de un arreglo.
    WriteItems = "escribir_elementos" { array: Register }
    /// Lee un valor.
    Read = "leer" { target: Register }
}

impl Instruction {
    /// A dónde puede saltar, para cambiarlo.
    pub const fn label_mut(&mut self) -> Option<&mut Label> {
        match self {
            Self::Jump { to }
            | Self::JumpIfTrue { to, .. }
            | Self::JumpIfFalse { to, .. }
            | Self::JumpIfEqual { to, .. }
            | Self::JumpIfNotEqual { to, .. }
            | Self::JumpIfLess { to, .. }
            | Self::JumpIfNotLess { to, .. }
            | Self::JumpIfLessOrEqual { to, .. }
            | Self::JumpIfNotLessOrEqual { to, .. }
            | Self::LoopUp { to, .. }
            | Self::LoopDown { to, .. }
            | Self::CallGuarded { to, .. } => Some(to),
            _ => None,
        }
    }

    /// Si después de ella nunca se ejecuta la siguiente.
    pub const fn is_final(&self) -> bool {
        matches!(self, Self::Jump { .. } | Self::Return { .. })
    }
}

impl Field for Register {
    fn write(self, writer: &mut Writer) {
        writer.byte(self.0);
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        reader.byte().map(Self)
    }

    fn is_valid(self, _function: &Function, _program: &Program) -> bool {
        true
    }

    fn show(self, _function: &Function, _program: &Program) -> String {
        format!("r{}", self.0)
    }
}

impl Field for ConstantId {
    fn write(self, writer: &mut Writer) {
        writer.number(u64::from(self.0));
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        reader.narrow().map(Self)
    }

    fn is_valid(self, function: &Function, _program: &Program) -> bool {
        (self.0 as usize) < function.constants.len()
    }

    fn show(self, function: &Function, program: &Program) -> String {
        function.constants[self.0 as usize].show(program)
    }
}

impl Field for Count {
    fn write(self, writer: &mut Writer) {
        writer.byte(self.0);
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        reader.byte().map(Self)
    }

    fn is_valid(self, _function: &Function, _program: &Program) -> bool {
        true
    }

    fn show(self, _function: &Function, _program: &Program) -> String {
        format!("{} seguidos", self.0)
    }
}

impl Field for Operand {
    fn write(self, writer: &mut Writer) {
        writer.number(u64::from(self.0));
    }

    fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
        let operand = Self(reader.narrow()?);

        if operand.is_constant() || operand.index() < 256 {
            Ok(operand)
        } else {
            Err(ReadError::Damaged)
        }
    }

    fn is_valid(self, function: &Function, _program: &Program) -> bool {
        !self.is_constant() || self.index() < function.constants.len()
    }

    fn show(self, function: &Function, program: &Program) -> String {
        if self.is_constant() {
            function.constants[self.index()].show(program)
        } else {
            self.as_register().show(function, program)
        }
    }
}

/// Un dato que se guarda como un número.
macro_rules! numbered {
    ($($kind:ident($inner:ty): $valid:expr, $show:expr;)*) => {
        $(impl Field for $kind {
            fn write(self, writer: &mut Writer) {
                writer.number(u64::from(self.0));
            }

            fn read(reader: &mut Reader<'_>) -> Result<Self, ReadError> {
                reader.narrow::<$inner>().map(Self)
            }

            fn is_valid(self, function: &Function, program: &Program) -> bool {
                let valid: fn(usize, &Function, &Program) -> bool = $valid;

                valid(self.0 as usize, function, program)
            }

            fn show(self, _function: &Function, program: &Program) -> String {
                let show: fn(usize, &Program) -> String = $show;

                show(self.0 as usize, program)
            }
        })*
    };
}

numbered! {
    // Una casilla del programa principal también puede ser uno de sus registros.
    Slot(u32): |slot, function, program| {
        slot < function
            .far_slots
            .max(program.functions[0].far_slots.saturating_add(256)) as usize
    }, |slot, _| format!("casilla {slot}");
    CaptureId(u16): |capture, function, _| capture < function.captures.len(),
        |capture, _| format!("capturada {capture}");
    FunctionId(u32): |id, _, program| id < program.functions.len(),
        |id, program| program.name_of(id).to_owned();
    LibraryId(u16): |id, _, program| id < program.library.len(),
        |id, program| program.library[id].clone();
    TextId(u32): |id, _, program| id < program.texts.len(),
        |id, program| format!("«{}»", program.texts[id]);
    Label(u32): |to, function, _| to < function.code.len(), |to, _| format!("→ {to}");
    MemberId(u16): |id, _, program| id < program.members.len(),
        |id, program| program.texts[program.members[id].0 as usize].clone();
    TypeId(u16): |id, _, program| program.has_type(id), |id, program| program.type_name(id).to_owned();
    NoteId(u32): |id, _, program| id < program.notes.len(), |id, program| program.notes[id].show(program);
    OwnersId(u32): |id, function, _| id < function.owners.len(), |id, _| format!("dueños {id}");
    PointId(u32): |id, _, program| id < program.points.len(), |id, program| program.points[id].show(program);
    StepId(u32): |id, _, program| id < program.steps.len(), |id, program| program.steps[id].show();
    ScopeId(u32): |id, function, _| id < function.scopes().len(), |id, _| format!("ámbito {id}");
}

const _: () = assert!(
    size_of::<Instruction>() == 12,
    "cada instrucción ocupa 12 bytes"
);
