//! Por qué no se puede hacer algo con un componente.

/// Declara los problemas con su código y su explicación.
macro_rules! problems {
    ($($(#[$note:meta])* $name:ident = $code:literal, $text:literal;)*) => {
        /// Por qué no se puede hacer algo con un componente.
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub enum Problem {
            $($(#[$note])* $name,)*
        }

        impl Problem {
            /// Su código, que es el mismo en todas las versiones.
            pub const fn code(self) -> &'static str {
                match self {
                    $(Self::$name => $code,)*
                }
            }

            /// Su explicación, para quien escribe el programa.
            pub const fn text(self) -> &'static str {
                match self {
                    $(Self::$name => $text,)*
                }
            }
        }
    };
}

problems! {
    /// Un identificador vacío, o que no es un texto.
    InvalidId = "CLRS_GUI_INVALID_ID",
        "El identificador del componente debe ser una cadena no vacía.";
    /// Ya hay otro con ese identificador.
    DuplicateId = "CLRS_GUI_DUPLICATE_ID",
        "Ya existe un componente con ese identificador en esta ejecución.";
    /// No hay ninguno con ese identificador, o ya se cerró.
    NotFound = "CLRS_GUI_COMPONENT_NOT_FOUND",
        "No existe ese componente en esta ejecución.";
    /// Existe, pero es de otro tipo.
    WrongType = "CLRS_GUI_WRONG_COMPONENT_TYPE",
        "El componente no es del tipo requerido para esta operación.";
    /// No tiene esa propiedad.
    NoProperty = "CLRS_GUI_PROPERTY_NOT_FOUND",
        "La propiedad no está disponible para este componente.";
    /// Esa propiedad sólo se consulta.
    ReadOnly = "CLRS_GUI_PROPERTY_READ_ONLY",
        "La propiedad es de sólo lectura y no puede modificarse.";
    /// Esa propiedad sólo se cambia.
    WriteOnly = "CLRS_GUI_PROPERTY_WRITE_ONLY",
        "La propiedad es de sólo escritura y no puede consultarse.";
    /// La propiedad no admite ese valor.
    InvalidValue = "CLRS_GUI_INVALID_PROPERTY_VALUE",
        "El valor no es compatible con la propiedad o está fuera del intervalo permitido.";
    /// No avisa de eso.
    NoEvent = "CLRS_GUI_EVENT_NOT_FOUND",
        "El evento no está disponible para este componente.";
    /// No se le puede pedir eso.
    NoAction = "CLRS_GUI_ACTION_NOT_SUPPORTED",
        "El componente no admite esta acción.";
    /// No puede estar dentro de otro.
    ParentConflict = "CLRS_GUI_PARENT_CONFLICT",
        "La relación de contención no es válida; retira explícitamente el hijo antes de cambiarla.";
    /// El destino ya tiene otro igual.
    TargetConflict = "CLRS_GUI_TARGET_CONFLICT",
        "El destino ya tiene un componente de este tipo; modifica el que existe.";
    /// No está dentro de ese.
    NotAChild = "CLRS_GUI_CHILD_NOT_FOUND",
        "El componente no pertenece a este contenedor.";
    /// Lo que debe atender un evento no es una función del programa.
    InvalidCallback = "CLRS_GUI_INVALID_CALLBACK",
        "Conectar requiere un identificador de función CLRS válido, no una cadena.";
    /// Recibe más de lo que da el evento.
    CallbackParameters = "CLRS_GUI_CALLBACK_PARAMETERS",
        "La función tiene más parámetros que los valores que da el evento de este componente.";
    /// Puede tener que esperar, y el evento necesita la respuesta en ese momento.
    CallbackWaits = "CLRS_GUI_CALLBACK_REQUIRES_SYNC",
        "El evento requiere un callback con respuesta inmediata y sin operaciones asíncronas.";
    /// Un tema que no existe.
    InvalidTheme = "CLRS_GUI_INVALID_THEME",
        "El tema debe ser sistema, claro u oscuro.";
    /// Un argumento que la función no admite.
    InvalidArgument = "CLRS_GUI_INVALID_ARGUMENT",
        "La cantidad o el valor de los argumentos no es válido para esta función GUI.";
    /// Lo elegido no está en este equipo.
    FileNotLocal = "CLRS_GUI_FILE_NOT_LOCAL",
        "El recurso seleccionado no puede representarse como una ruta local.";
    /// El sistema no pudo hacerlo.
    Failed = "CLRS_GUI_NATIVE_OPERATION_FAILED",
        "No se pudo completar la operación gráfica solicitada.";
    /// No hay dónde abrir una ventana.
    NoScreen = "CLRS_GUI_RUNTIME_NOT_READY",
        "No se pudo abrir ninguna ventana en este equipo. Comprueba que haya una sesión de escritorio.";
}
