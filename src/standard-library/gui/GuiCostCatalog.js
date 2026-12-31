import { GuiFunctionName as G } from "../LibraryNames.js";
import { StandardLibraryReturnType } from "../StandardLibraryCatalog.js";

const { UNKNOWN, VOID, STRING, NUMBER, BOOLEAN, ARRAY } = StandardLibraryReturnType;

/** Modelo estático del trabajo directo de la API; no mide lo que tarda en dibujarse. */
export const GUI_COST_ASSUMPTIONS = Object.freeze([
    "GUI: se cuenta el trabajo directo de cada llamada con argumentos válidos; accesos al registro y operaciones elementales de las ventanas tienen costo unitario en este modelo.",
    "GUI: volumen GUI(dato) mide caracteres y valores/celdas recorridos, incluidas dimensiones interiores; los identificadores, los nombres de propiedades y eventos y la cantidad de menús de una barra se consideran acotados.",
    "GUI: dato GUI(v, l) sólo anota volumen v y longitud exterior l, cuando se conoce, durante la composición algebraica; no es un número ni una función CLRS. Las medidas de entrada presuponen que otros callbacks no mutan esos datos concurrentemente.",
    "GUI: se excluyen aprovisionamiento/inicialización del entorno, dibujado/composición nativa, latencia de E/S y espera humana. Una ventana abierta no determina por sí misma la complejidad del algoritmo.",
    `GUI: ${G.CONNECT} registra, no ejecuta el callback. Cada callback se analiza por invocación; ni la cantidad de eventos ni su despacho (incluidos payloads y callbacks inmediatos) forman parte del costo directo de las llamadas GUI. El informe no acota la sesión interactiva completa.`
]);

// Esta medida sólo existe en el álgebra: NO es un símbolo invocable desde CLRS.
export const GUI_VOLUME_MEASURE = "volumen GUI";

/**
 * @typedef {{ kind: string, formula: string, detail: string, arguments?: readonly number[] }} GuiCost
 *   `constant`; `volume`, según el tamaño de esos `arguments`; `state` y `external`, según algo que no se ve en la llamada; y
 *   `property` y `event`, según cuál sea.
 */
const constant = detail => ({ kind: "constant", formula: "c", detail });
const volume = (argumentsList, detail) => ({ kind: "volume", arguments: argumentsList, formula: "c + volumen de los argumentos indicados", detail });
const state = (formula, detail) => ({ kind: "state", formula, detail });
const external = (formula, detail) => ({ kind: "external", formula, detail });

// ---- Propiedades

const FIXED = constant("Consulta o modifica una propiedad de tamaño acotado.");
const STORED = state("c + volumen del valor almacenado", "La lectura copia o valida un valor cuyo tamaño depende del estado del componente.");
const STORED_MODEL = state("c + volumen del valor almacenado", "Recorre, valida o copia los datos que guarda el componente.");
const RECEIVED = volume([2], "Valida y transfiere el texto o colección recibidos.");
const GROUP = state("c + tamaño de los grupos afectados", "La consulta o reasignación puede recorrer los miembros ya registrados del grupo.");
const BRANCHES = state("c + ramas que se abren o se pliegan y sus elementos", "Recorre las ramas afectadas para mostrar u ocultar sus elementos; depende de los datos y de la expansión ya almacenados.");
const MODEL = state("c + volumen del modelo anterior y del nuevo", "El costo depende del modelo, el modo de selección o el grupo ya almacenado; puede recorrer, validar, copiar u ordenar valores.");
const SELECTION = state("c + filas + seleccionados log(seleccionados)", "El costo depende del modelo, el modo de selección o el grupo ya almacenado; puede recorrer, validar, copiar u ordenar valores.");
const CONFIGURATION = state("c + volumen de la configuración", "El setter reconstruye toda la instantánea del diálogo, incluidos botones o filtros anteriores.");
const RESOURCE = external("c + carga del recurso", "La ruta o nombre no determina el costo de cargar la imagen.");

/** Lo que cuesta leer una propiedad y lo que cuesta escribirla, según de qué clase es. `null`, si no se puede. */
const PROPERTY_COSTS = {
    fixed: [FIXED, FIXED],
    readOnly: [FIXED, null],
    text: [STORED, RECEIVED],
    shown: [STORED, null],
    chosen: [STORED_MODEL, null],
    model: [STORED_MODEL, MODEL],
    modelOption: [FIXED, MODEL],
    selection: [SELECTION, SELECTION],
    configuration: [STORED, CONFIGURATION],
    configurationOption: [FIXED, CONFIGURATION],
    group: [GROUP, GROUP],
    groupOption: [FIXED, GROUP],
    branches: [STORED_MODEL, BRANCHES],
    branchOption: [FIXED, BRANCHES],
    file: [null, RESOURCE],
    icon: [STORED, RESOURCE],
    columns: [STORED_MODEL, state("validación de filas y reconstrucción de columnas/conexiones", "Valida las filas existentes, desmonta columnas anteriores y reconstruye sus factories y conexiones; el costo no depende sólo de los nuevos títulos.")],
    sectionOption: [FIXED, state("c + secciones", "Recorre las secciones hasta la que ocupa ese índice.")]
};

const describeProperties = groups => new Map(Object.entries(groups).flatMap(([group, names]) => names.split(" ").map(name => [name, PROPERTY_COSTS[group]])));
const WIDGET = describeProperties({
    fixed: "visible habilitado opacidad ancho_minimo alto_minimo expandir_horizontal expandir_vertical alineacion_horizontal alineacion_vertical " +
        "margen_superior margen_inferior margen_inicio margen_fin enfocable cursor"
});
const widget = groups => new Map([...WIDGET, ...describeProperties(groups)]);
const window = widget({
    text: "titulo", fixed: "ancho alto redimensionable modal decorada cerrable ocultar_al_cerrar", readOnly: "maximizada pantalla_completa activa"
});

/** Las propiedades de cada componente, por la función que lo crea. */
const COMPONENTS = new Map(Object.entries({
    [G.WINDOW]: window,
    [G.APPLICATION_WINDOW]: window,
    [G.LABEL]: widget({ text: "texto", fixed: "seleccionable ajuste_linea modo_ajuste justificacion elipsis ancho_caracteres" }),
    [G.ENTRY]: widget({ text: "texto marcador", fixed: "editable longitud_maxima ancho_caracteres alineacion_texto marco" }),
    [G.PASSWORD_ENTRY]: widget({ text: "texto marcador", fixed: "editable mostrar_revelar activar_predeterminado" }),
    [G.TEXT_AREA]: widget({ text: "texto", fixed: "editable modo_ajuste monoespaciado acepta_tabulador cursor_visible sobrescritura" }),
    [G.BUTTON]: widget({ text: "texto icono", fixed: "marco" }),
    [G.CHECK_BOX]: widget({ text: "texto", fixed: "activo indeterminado" }),
    [G.TOGGLE_BUTTON]: widget({ text: "texto icono", fixed: "marco activo", group: "grupo" }),
    [G.LINK_BUTTON]: widget({ text: "texto icono uri", fixed: "marco visitado" }),
    [G.NUMERIC_ENTRY]: widget({ fixed: "valor minimo maximo paso decimales solo_numeros ajustar_saltos ciclico" }),
    [G.SLIDER]: widget({ fixed: "valor minimo maximo paso decimales orientacion mostrar_valor posicion_valor mostrar_origen invertido" }),
    [G.PROGRESS_BAR]: widget({ text: "texto", fixed: "orientacion progreso mostrar_texto invertido paso_pulso" }),
    [G.SPINNER]: widget({ readOnly: "activo" }),
    [G.DROP_DOWN]: widget({ model: "opciones", fixed: "seleccion busqueda mostrar_flecha", chosen: "valor" }),
    [G.CALENDAR]: widget({ fixed: "fecha mostrar_dias_semana mostrar_encabezado mostrar_numeros_semana" }),
    [G.IMAGE]: widget({ file: "archivo", icon: "icono", fixed: "tamano_pixel" }),
    [G.BOX]: widget({ fixed: "orientacion separacion homogeneo" }),
    [G.GRID]: widget({ fixed: "separacion_filas separacion_columnas filas_homogeneas columnas_homogeneas" }),
    [G.SCROLLED_CONTAINER]: widget({
        fixed: "politica_horizontal politica_vertical desplazamiento_cinetico desplazamiento_superpuesto marco ancho_contenido_minimo " +
            "alto_contenido_minimo ancho_contenido_maximo alto_contenido_maximo"
    }),
    [G.LIST_VIEW]: widget({ modelOption: "modo_seleccion", selection: "seleccion", fixed: "activar_un_clic separadores" }),
    [G.COLUMN_VIEW]: widget({
        columns: "columnas", model: "datos", modelOption: "modo_seleccion", selection: "seleccion",
        fixed: "reordenable separadores_filas separadores_columnas activar_un_clic seleccion_arrastre"
    }),
    [G.ALERT_DIALOG]: describeProperties({ configuration: "mensaje detalle botones", configurationOption: "boton_cancelar boton_predeterminado modal" }),
    [G.FILE_DIALOG]: describeProperties({
        configuration: "titulo etiqueta_aceptar archivo_inicial carpeta_inicial nombre_inicial filtros", configurationOption: "modal filtro_predeterminado"
    }),
    [G.RADIO_BUTTON]: widget({ text: "texto", groupOption: "activo", readOnly: "grupo" }),
    [G.SWITCH]: widget({ fixed: "activo" }),
    [G.GROUP]: widget({ text: "titulo" }),
    [G.EXPANDER]: widget({ text: "titulo", fixed: "expandido" }),
    [G.SEPARATOR]: widget({ fixed: "orientacion" }),
    [G.HEADING]: widget({ text: "texto", fixed: "nivel" }),
    [G.TOOLTIP]: describeProperties({ text: "texto", fixed: "habilitado", readOnly: "destino" }),
    [G.BADGE]: widget({ text: "texto", fixed: "posicion" }),
    [G.TIME_PICKER]: widget({ fixed: "valor" }),
    [G.COMBO_BOX]: widget({ model: "opciones", text: "texto marcador", modelOption: "seleccion" }),
    [G.TABS]: widget({ fixed: "seleccion", readOnly: "cantidad" }),
    [G.ACCORDION]: widget({ sectionOption: "seleccion", readOnly: "cantidad" }),
    [G.DIALOG]: widget({ text: "titulo", fixed: "ancho alto redimensionable modal", readOnly: "padre" }),
    [G.MENU]: describeProperties({ text: "titulo", model: "opciones", fixed: "habilitado" }),
    [G.MENU_BAR]: widget({ readOnly: "cantidad" }),
    [G.CONTEXT_MENU]: describeProperties({ model: "opciones", fixed: "habilitado", readOnly: "destino" }),
    [G.BREADCRUMBS]: widget({ model: "ruta", shown: "actual" }),
    [G.TOOLBAR]: widget({ fixed: "orientacion separacion" }),
    [G.SCROLLBAR]: widget({ fixed: "orientacion minimo maximo valor paso pagina" }),
    [G.TREE]: widget({ model: "datos", branchOption: "seleccion", branches: "expandidos" }),
    [G.COLOR_PICKER]: widget({ fixed: "color" }),
    [G.MENU_BUTTON]: widget({ text: "texto icono", fixed: "marco", model: "opciones" }),
    [G.STATUS_BAR]: widget({ text: "texto" }),
    [G.METER]: widget({ fixed: "valor minimo maximo bajo alto optimo mostrar_texto orientacion", text: "texto", readOnly: "nivel" })
}));

/** @param {string} name si la función crea un componente */
export function createsGuiComponent(name) {
    return COMPONENTS.has(name);
}

/**
 * Lo que puede costar leer o escribir una propiedad: en un componente o, si no se sabe cuál es, en cada uno que la tiene.
 *
 * @param {string} property
 * @param {{ write: boolean, component?: string }} options `component`: la función que lo crea
 * @returns {readonly GuiCost[]}
 */
export function guiPropertyCosts(property, { write, component }) {
    const components = component === undefined ? [...COMPONENTS.values()] : [COMPONENTS.get(component)];

    return components.map(properties => properties.get(property)?.[write ? 1 : 0]).filter(cost => cost != null);
}

/** Los eventos que copian un valor de tamaño variable al conectarse, para no repetirlo. */
const SNAPSHOT_EVENTS = new Set(["cambio", "seleccion_cambiada", "expansion_cambiada"]);

/** @param {string|null} event @returns {GuiCost} */
export function guiEventConnectionCost(event) {
    return event == null || SNAPSHOT_EVENTS.has(event)
        ? state("c + volumen de la instantánea inicial", "La conexión puede leer, copiar y serializar texto o selección almacenados para evitar eventos duplicados; el callback no se ejecuta al registrarlo.")
        : constant("Registra un número acotado de señales/controladores y, cuando corresponde, una instantánea escalar o de fecha fija; no suma el cuerpo del callback.");
}

// ---- Funciones

const action = (cost, returnType = VOID) => Object.freeze({ returnType, cost, waits: false });
const dialog = (returnType, cost) => Object.freeze({ returnType, cost, waits: true });

/** Los argumentos con el contenido inicial de cada componente, si su tamaño puede variar. */
const INITIAL_CONTENT = Object.freeze({
    [G.WINDOW]: [1], [G.APPLICATION_WINDOW]: [1], [G.LABEL]: [1], [G.BUTTON]: [1], [G.CHECK_BOX]: [1], [G.TOGGLE_BUTTON]: [1], [G.DROP_DOWN]: [1],
    [G.COLUMN_VIEW]: [1], [G.ALERT_DIALOG]: [1], [G.RADIO_BUTTON]: [1], [G.GROUP]: [1], [G.EXPANDER]: [1], [G.HEADING]: [1], [G.BADGE]: [1],
    [G.COMBO_BOX]: [1], [G.DIALOG]: [1], [G.BREADCRUMBS]: [1], [G.LINK_BUTTON]: [1, 2], [G.MENU]: [1, 2], [G.MENU_BUTTON]: [1, 2],
    [G.TOOLTIP]: [2], [G.CONTEXT_MENU]: [2]
});

const IMAGE_FILE = external("c + carga y decodificación de la imagen", "La longitud de la ruta no mide los bytes ni los píxeles decodificados; no se conoce ese costo desde el AST.");

function factoryCost(name) {
    return name === G.IMAGE
        ? IMAGE_FILE
        : Object.hasOwn(INITIAL_CONTENT, name)
            ? volume(INITIAL_CONTENT[name], "Valida y transfiere el contenido inicial; las colecciones se recorren y copian.")
            : constant("Crea un componente con una cantidad acotada de campos.");
}

const PROPERTY = { kind: "property", formula: "según propiedad y estado del componente",
    detail: "Las propiedades escalares no equivalen a las de texto, selección, datos o filtros. Una propiedad dinámica no recibe costo constante por defecto." };

/**
 * Las funciones de `clrs.lib.gui`: qué devuelven, cuánto cuestan y si esperan a la persona.
 *
 * @type {Readonly<Record<string, { returnType: string, cost: GuiCost, waits: boolean }>>}
 */
export const GUI_FUNCTIONS = Object.freeze({
    ...Object.fromEntries([...COMPONENTS.keys()].map(name => [name, action(factoryCost(name))])),
    [G.SET]: action(PROPERTY),
    [G.GET]: action(PROPERTY, UNKNOWN),
    [G.CONNECT]: action({ kind: "event", formula: "c + instantánea inicial del evento, si corresponde",
        detail: "Registra señales/controladores; los eventos de cambio pueden copiar y serializar el estado inicial para evitar duplicados. No suma el cuerpo del callback." }),
    [G.SHOW]: action(constant("Una solicitud de presentación; no incluye el renderizado nativo ni el despacho de eventos.")),
    [G.HIDE]: action(constant("Una solicitud de ocultación.")),
    [G.FOCUS]: action(constant("Una solicitud de foco."), BOOLEAN),
    [G.CONTAIN]: action(state("c + h", "Recorre h ancestros para comprobar ciclos de contención.")),
    [G.APPEND_CHILD]: action(state("c + h", "Recorre h ancestros antes de anexar el hijo.")),
    [G.PREPEND_CHILD]: action(state("c + h", "Recorre h ancestros antes de anteponer el hijo.")),
    [G.PLACE]: action(state("c + h", "Recorre h ancestros y valida una cantidad fija de coordenadas.")),
    [G.ADD_SECTION]: action(state("c + h + longitud del título", "Recorre h ancestros antes de agregar la sección y transfiere su título.")),
    [G.REMOVE_CHILD]: action(constant("Retira un hijo y actualiza el registro, sin destruir su subárbol.")),
    [G.CLOSE]: action(state("costo de desmontar el estado alcanzado", "El cierre recorre ventanas y puede liberar subárboles, handlers y diálogos. La búsqueda y retirada de conexiones puede ser cuadrática en su cantidad; no se presume un cierre constante o lineal.")),
    [G.MAXIMIZE]: action(constant("Una solicitud de estado de ventana.")),
    [G.MINIMIZE]: action(constant("Una solicitud de estado de ventana.")),
    [G.FULLSCREEN]: action(constant("Una solicitud de estado de ventana.")),
    [G.RESTORE]: action(constant("Una cantidad fija de solicitudes de estado de ventana.")),
    [G.PULSE_PROGRESS]: action(constant("Un pulso; no incluye el dibujado posterior.")),
    [G.START]: action(constant("Activa el indicador.")),
    [G.STOP]: action(constant("Desactiva el indicador.")),
    [G.MARK_DAY]: action(constant("Una marca en un calendario de tamaño acotado.")),
    [G.UNMARK_DAY]: action(constant("Una marca en un calendario de tamaño acotado.")),
    [G.CLEAR_MARKS]: action(constant("El calendario tiene como máximo 31 marcas.")),
    [G.CLEAR_IMAGE]: action(constant("Retira la referencia a la imagen; no decodifica un recurso.")),
    [G.APPEND_ROW]: action(volume([1], "Valida, copia y serializa todas las celdas de la fila; costo amortizado de anexado al modelo, sin dibujado de celdas.")),
    [G.REMOVE_ROW]: action(state("c + filas", "La retirada depende del tamaño y actualización del modelo de filas.")),
    [G.CLEAR_ROWS]: action(state("c + volumen de las filas almacenadas", "La limpieza depende del modelo almacenado, no sólo del identificador recibido.")),
    [G.SHOW_ALERT]: action(state("c + volumen de la configuración", "Reconstruye una instantánea de la alerta sin esperar su respuesta.")),
    [G.CHOOSE_ALERT]: dialog(NUMBER, state("c + volumen de la configuración", "Reconstruye la alerta; la espera del usuario no es trabajo computacional.")),
    [G.CHOOSE_FILE]: dialog(UNKNOWN, state("c + volumen de la configuración + longitud de la ruta", "Reconstruye el selector y convierte su resultado; no lee el archivo ni cuenta la espera humana.")),
    [G.CHOOSE_FILES]: dialog(ARRAY, state("c + volumen de la configuración + volumen de las rutas", "Recorre todos los resultados seleccionados; no lee los archivos ni cuenta la espera humana.")),
    [G.SAVE_FILE]: dialog(UNKNOWN, state("c + volumen de la configuración + longitud de la ruta", "Selecciona una ruta; no escribe el archivo ni cuenta la espera humana.")),
    [G.CHOOSE_FOLDER]: dialog(UNKNOWN, state("c + volumen de la configuración + longitud de la ruta", "Convierte una ruta seleccionada; no recorre su contenido ni cuenta la espera humana.")),
    [G.CHOOSE_FOLDERS]: dialog(ARRAY, state("c + volumen de la configuración + volumen de las rutas", "Recorre las rutas seleccionadas, no sus contenidos ni la espera humana.")),
    [G.SET_THEME]: action(constant("Solicita un tema; no incluye volver a dibujar las ventanas.")),
    [G.GET_THEME]: action(constant("Consulta un nombre."), STRING),
    [G.SET_ICON]: action(IMAGE_FILE),
    [G.GET_ICON]: action(constant("Consulta un nombre."), UNKNOWN)
});
