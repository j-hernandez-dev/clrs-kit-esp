/**
 * Nombres públicos de la biblioteca de CLRS y de la función principal.
 *
 * Es la única fuente de estos nombres: el resto del código usa las claves
 * internas (en inglés) y nunca escribe el nombre público como texto suelto.
 * Cambiar la convención de la biblioteca sólo requiere cambiar este módulo.
 */

export const ENTRY_FUNCTION_NAME = "Principal";

export const StandardFunctionName = Object.freeze({
    // Archivos
    READ_FILE: "LeerArchivo",
    FILE_EXISTS: "ExisteArchivo",
    FILE_SIZE: "PesoArchivo",
    CREATE_FILE: "CrearArchivo",
    APPEND_FILE: "AnexarTexto",
    DELETE_FILE: "EliminarArchivo",
    OVERWRITE_FILE: "SobrescribirArchivo",
    FILE_MODIFIED: "UltimaModificacion",
    MOVE_FILE: "MoverArchivo",
    COPY_FILE: "CopiarArchivo",
    READ_BYTES: "LeerBytes",
    WRITE_BYTES: "EscribirBytes",

    // Matemáticas
    ABSOLUTE: "Absoluto",
    MINIMUM: "Minimo",
    MAXIMUM: "Maximo",
    ROUND: "Redondear",
    FLOOR: "Piso",
    CEILING: "Techo",
    TRUNCATE: "Truncar",
    SQUARE_ROOT: "RaizCuadrada",
    CUBE_ROOT: "RaizCubica",
    EXPONENTIAL: "Exponencial",
    NATURAL_LOG: "LogaritmoN",
    LOG10: "Logaritmo10",
    LOG2: "Logaritmo2",
    SINE: "Seno",
    COSINE: "Coseno",
    TANGENT: "Tangente",
    ARCSINE: "Arcoseno",
    ARCCOSINE: "Arcocoseno",
    ARCTANGENT: "Arcotangente",
    ARCTANGENT_2: "Arcotangente2",
    HYPERBOLIC_SINE: "SenoHiperbolico",
    HYPERBOLIC_COSINE: "CosenoHiperbolico",
    HYPERBOLIC_TANGENT: "TangenteHiperbolica",
    HYPERBOLIC_ARCSINE: "ArcosenoHiperbolico",
    HYPERBOLIC_ARCCOSINE: "ArcocosenoHiperbolico",
    HYPERBOLIC_ARCTANGENT: "ArcotangenteHiperbolica",
    TO_RADIANS: "ARadianes",
    TO_DEGREES: "AGrados",
    PI: "PI",
    E: "E",
    RANDOM: "Aleatorio",

    // Cadenas y longitud
    LENGTH: "Longitud",
    CHARACTER_AT: "CaracterEn",
    SUBSTRING: "Subcadena",
    TO_UPPERCASE: "AMayusculas",
    TO_LOWERCASE: "AMinusculas",
    TRIM: "Recortar",
    TRIM_START: "RecortarInicio",
    TRIM_END: "RecortarFin",
    REPLACE: "Reemplazar",
    REPLACE_FIRST: "ReemplazarPrimero",
    SPLIT: "Dividir",
    LINES: "Lineas",
    COMPARE: "Comparar",
    REPEAT: "Repetir",
    PAD_START: "RellenarInicio",
    PAD_END: "RellenarFin",
    FORMAT: "Formatear",
    IS_NUMERIC_STRING: "EsCadenaNumerica",
    IS_EMPTY: "EsVacia",
    STARTS_WITH: "EmpiezaCon",
    ENDS_WITH: "TerminaCon",

    // Arreglos
    APPEND: "Agregar",
    REMOVE: "Eliminar",
    INSERT: "Insertar",
    INDEX_OF: "IndiceDe",
    CONTAINS: "Contiene",
    SORT: "Ordenar",
    REVERSE: "Invertir",
    COPY: "Copiar",
    JOIN: "Unir",
    LAST_INDEX_OF: "UltimoIndiceDe",
    LAST: "Ultimo",
    TAKE_LAST: "ExtraerUltimo",
    FILL: "Rellenar",
    BINARY_SEARCH: "BuscarBinario",

    // Arreglos, con una función que se llama con cada elemento
    MAP: "Mapear",
    FILTER: "Filtrar",
    REDUCE: "Reducir",
    ANY: "Alguno",
    ALL: "Todos",
    INDEX_WHERE: "IndiceSi",

    // Tipos y errores
    TYPE_OF: "TipoDe",
    IS_NUMBER: "EsNumero",
    IS_STRING: "EsCadena",
    IS_BOOLEAN: "EsLogico",
    IS_ARRAY: "EsArreglo",
    IS_INTEGER: "EsEntero",
    IS_FINITE: "EsFinito",
    TO_NUMBER: "ANumero",
    TO_STRING: "ACadena",
    TO_BOOLEAN: "ALogico",
    CODE_OF_CHARACTER: "CodigoDeCaracter",
    CHARACTER_OF_CODE: "CaracterDeCodigo",
    TO_BASE: "ACadenaEnBase",
    FROM_BASE: "LeerEnteroEnBase",
    ENCODE_UTF8: "CodificarUTF8",
    DECODE_UTF8: "DecodificarUTF8",
    THROW_ERROR: "LanzarError",
    ENSURE: "Asegurar",
    TRY: "Intentar",
    LAST_ERROR: "ObtenerError",
    EXIT: "TerminarPrograma",
    WRITE_ERROR: "EscribirError"
});

export const GuiFunctionName = Object.freeze({
    // Componentes
    WINDOW: "Ventana",
    APPLICATION_WINDOW: "VentanaAplicacion",
    LABEL: "Etiqueta",
    ENTRY: "CampoEntrada",
    PASSWORD_ENTRY: "CampoContrasena",
    TEXT_AREA: "AreaTexto",
    BUTTON: "Boton",
    CHECK_BOX: "Casilla",
    RADIO_BUTTON: "BotonRadio",
    SWITCH: "Interruptor",
    TOGGLE_BUTTON: "BotonAlternable",
    LINK_BUTTON: "Enlace",
    NUMERIC_ENTRY: "CampoNumerico",
    SLIDER: "Deslizador",
    PROGRESS_BAR: "BarraProgreso",
    SPINNER: "IndicadorCarga",
    DROP_DOWN: "ListaDesplegable",
    CALENDAR: "SelectorFecha",
    IMAGE: "Imagen",
    BOX: "Caja",
    GRID: "Cuadricula",
    SCROLLED_CONTAINER: "ContenedorDesplazable",
    GROUP: "Grupo",
    EXPANDER: "Expandible",
    SEPARATOR: "Separador",
    HEADING: "Encabezado",
    TOOLTIP: "AyudaEmergente",
    BADGE: "Insignia",
    TIME_PICKER: "SelectorHora",
    COMBO_BOX: "CuadroCombinado",
    TABS: "Pestanas",
    ACCORDION: "Acordeon",
    DIALOG: "Dialogo",
    MENU: "Menu",
    MENU_BAR: "BarraMenu",
    CONTEXT_MENU: "MenuContextual",
    BREADCRUMBS: "MigasPan",
    TOOLBAR: "BarraHerramientas",
    SCROLLBAR: "BarraDesplazamiento",
    TREE: "ListaJerarquica",
    LIST_VIEW: "CuadroLista",
    COLUMN_VIEW: "Tabla",
    ALERT_DIALOG: "DialogoAlerta",
    FILE_DIALOG: "DialogoArchivo",
    COLOR_PICKER: "SelectorColor",
    MENU_BUTTON: "BotonMenu",
    STATUS_BAR: "BarraEstado",
    METER: "Medidor",

    // Operaciones
    SET: "Establecer",
    GET: "Obtener",
    CONNECT: "Conectar",
    SHOW: "Mostrar",
    HIDE: "Ocultar",
    FOCUS: "Enfocar",
    CONTAIN: "Contener",
    REMOVE_CHILD: "Quitar",
    APPEND_CHILD: "Anexar",
    PREPEND_CHILD: "Preponer",
    PLACE: "Colocar",
    ADD_SECTION: "AgregarSeccion",
    CLOSE: "Cerrar",
    MAXIMIZE: "Maximizar",
    MINIMIZE: "Minimizar",
    FULLSCREEN: "PantallaCompleta",
    RESTORE: "Restaurar",
    PULSE_PROGRESS: "PulsarProgreso",
    START: "Iniciar",
    STOP: "Parar",

    // Fechas, imágenes y tablas
    MARK_DAY: "MarcarDia",
    UNMARK_DAY: "DesmarcarDia",
    CLEAR_MARKS: "LimpiarMarcas",
    CLEAR_IMAGE: "LimpiarImagen",
    APPEND_ROW: "AnexarFila",
    REMOVE_ROW: "QuitarFila",
    CLEAR_ROWS: "LimpiarFilas",

    // Diálogos y temas
    SHOW_ALERT: "MostrarAlerta",
    CHOOSE_ALERT: "ElegirAlerta",
    CHOOSE_FILE: "ElegirArchivo",
    CHOOSE_FILES: "ElegirArchivos",
    SAVE_FILE: "GuardarArchivo",
    CHOOSE_FOLDER: "ElegirCarpeta",
    CHOOSE_FOLDERS: "ElegirCarpetas",
    SET_THEME: "EstablecerTema",
    GET_THEME: "ObtenerTema",
    SET_ICON: "EstablecerIconoAplicacion",
    GET_ICON: "ObtenerIconoAplicacion"
});

export const TestingFunctionName = Object.freeze({
    // Afirmaciones
    ASSERT_EQUAL: "AfirmarIgual",
    ASSERT_NOT_EQUAL: "AfirmarDistinto",
    ASSERT_TRUE: "AfirmarVerdadero",
    ASSERT_FALSE: "AfirmarFalso",
    ASSERT_CLOSE: "AfirmarAproximado",
    ASSERT_CONTAINS: "AfirmarContiene",
    ASSERT_ERROR: "AfirmarError",

    // Control de la prueba
    FAIL_TEST: "FallarPrueba",
    SKIP_TEST: "OmitirPrueba",

    // Entrada y salida
    SET_INPUT: "PrepararEntrada",
    GET_OUTPUT: "ObtenerSalida"
});

/** Los tipos de `clrs.lib.mem`. */
export const MemoryTypeName = Object.freeze({
    INTEGER_8: "Entero8",
    INTEGER_16: "Entero16",
    INTEGER_32: "Entero32",
    NATURAL_8: "Natural8",
    NATURAL_16: "Natural16",
    NATURAL_32: "Natural32",
    REAL_32: "Real32",
    REAL_64: "Real64",
    BOOLEAN: "Logico",
    CHARACTER: "Caracter",
    POINTER: "Puntero"
});

/** Las funciones de `clrs.lib.mem`. */
export const MemoryFunctionName = Object.freeze({
    RESERVE: "Reservar",
    RESERVE_ZEROED: "ReservarEnCero",
    RESERVE_ALIGNED: "ReservarAlineado",
    RESIZE: "Redimensionar",
    RELEASE: "Liberar",
    ADDRESS: "Direccion",
    SIZE: "Tamano",
    ALIGNMENT: "Alineacion",
    OFFSET: "Desplazamiento",
    COPY: "CopiarMemoria",
    MOVE: "MoverMemoria",
    FILL: "RellenarMemoria",
    COMPARE: "CompararMemoria",
    FIND: "BuscarEnMemoria",
    RESERVE_OWNED: "ReservarConPropiedad",
    TRANSFER: "Transferir",
    CLONE: "Clonar",
    LEND: "Prestar",
    LEND_MUTABLE: "PrestarMutable",
    END_LOAN: "FinalizarPrestamo",
    RESERVE_SHARED: "ReservarCompartido",
    SHARE: "Compartir",
    COUNT_OWNERS: "ContarReferencias",
    WEAKEN: "ReferenciaDebil",
    IS_ALIVE: "EstaVigente",
    IN_USE: "MemoriaEnUso",
    PEAK: "PicoMemoria"
});

/** Bibliotecas que un programa puede incluir: `incluir "clrs.lib.std"`. */
export const LibraryModule = Object.freeze({
    STANDARD: "clrs.lib.std",
    GUI: "clrs.lib.gui",
    TESTING: "clrs.lib.tst",
    MEMORY: "clrs.lib.mem"
});

export const LIBRARY_MODULE_NAMES = Object.freeze(Object.values(LibraryModule));

export function isLibraryModule(name) {
    return LIBRARY_MODULE_NAMES.includes(name);
}

const MODULE_BY_NAME = new Map([
    ...Object.values(StandardFunctionName).map(name => [name, LibraryModule.STANDARD]),
    ...Object.values(GuiFunctionName).map(name => [name, LibraryModule.GUI]),
    ...Object.values(TestingFunctionName).map(name => [name, LibraryModule.TESTING]),
    ...[...Object.values(MemoryFunctionName), ...Object.values(MemoryTypeName)].map(name => [name, LibraryModule.MEMORY])
]);

/** Todos los nombres de las bibliotecas: sus funciones y sus tipos. */
export const LIBRARY_NAMES = Object.freeze([...MODULE_BY_NAME.keys()]);

const TYPE_NAMES = new Set(Object.values(MemoryTypeName));

/** Biblioteca a la que pertenece una función o un tipo, o null si no es de ninguna. */
export function libraryModuleOf(name) {
    return MODULE_BY_NAME.get(name) ?? null;
}

/** Los tipos no son funciones: sólo se escriben donde una función los pide. */
export function isLibraryType(name) {
    return TYPE_NAMES.has(name);
}

/**
 * Símbolo que el análisis usa para la longitud de una estructura, con la
 * misma forma que su llamada en CLRS: `Longitud(A)`.
 */
export function lengthSymbol(target) {
    return `${StandardFunctionName.LENGTH}(${target})`;
}

export function isLengthSymbol(name) {
    return typeof name === "string" &&
        name.startsWith(StandardFunctionName.LENGTH + "(");
}

/** Devuelve el argumento de `Longitud(x)` o `null` si `name` no tiene esa forma. */
export function lengthSymbolTarget(name) {
    if (!isLengthSymbol(name) || !name.endsWith(")")) {
        return null;
    }

    return name.slice(StandardFunctionName.LENGTH.length + 1, -1);
}
