import {
    freezeGuiContract, GUI_CONTRACT, GUI_DOMAINS as D, guiParameter as arg, guiReference,
    getGuiOwnEntry
} from "./GuiContract.js";
import { GuiFunctionName as G } from "../LibraryNames.js";

const property = (domain, gtk, options = {}) => ({
    domain, access: "RW", gtk, ...options
});
// Costos que no se deducen del dominio; los perfiles están en GuiCostCatalog.
const costs = (read, write = read) => ({ cost: { read, write } });
/**
 * Un evento avisa de un estado (`state`, sin repetir el mismo valor), comunica
 * una acción (`action`, siempre) o espera una respuesta inmediata (`response`).
 * `payload` dice de dónde salen sus argumentos después del identificador.
 */
const event = (parameters, kind, target, members, options = {}) => ({
    parameters: [arg("id", D.id, "Identificador original del componente."), ...parameters],
    backend: { kind, target, members },
    notifies: "action",
    payload: { kind: "none" },
    returnPolicy: "ignored",
    allowsAsyncCallback: true,
    ...options
});
const delivers = (...properties) => ({ payload: { kind: "properties", properties } });
const reportsState = (...properties) => ({ notifies: "state", ...delivers(...properties) });
const nativePayload = kind => ({ payload: { kind } });
const immediate = { notifies: "response", returnPolicy: "synchronous-boolean", allowsAsyncCallback: false,
    returns: { oneOf: [D.boolean, D.null] },
    trueEffect: "stop-default", falseOrNullEffect: "allow-default" };
const textArgs = [arg("texto", D.string, "Texto actual.")];
const valueArgs = [arg("valor", D.number, "Valor numérico actual.")];
const activeArgs = [arg("activo", D.boolean, "Estado actual.")];
const pointArgs = [arg("x", D.number, "Coordenada horizontal del widget."),
    arg("y", D.number, "Coordenada vertical del widget.")];
const gestureArgs = [arg("veces", D.integer, "Número de pulsaciones."), ...pointArgs,
    arg("boton", D.integer, "Número de botón informado por GDK.")];
const keyArgs = [arg("tecla", D.nullableString, "Nombre resuelto del keyval; NULO si no existe."),
    arg("codigo", D.integer, "Código físico informado por GDK."),
    arg("modificadores", D.strings, "Modificadores normalizados, por ejemplo shift y control.")];

export const GUI_WIDGET_PROPERTIES = freezeGuiContract({
    visible: property(D.boolean, "GtkWidget:visible"),
    habilitado: property(D.boolean, "GtkWidget:sensitive"),
    opacidad: property(D.unit, "GtkWidget:opacity"),
    ancho_minimo: property(D.naturalOrUnset, "GtkWidget:width-request"),
    alto_minimo: property(D.naturalOrUnset, "GtkWidget:height-request"),
    expandir_horizontal: property(D.boolean, "GtkWidget:hexpand"),
    expandir_vertical: property(D.boolean, "GtkWidget:vexpand"),
    alineacion_horizontal: property(D.alignment, "GtkWidget:halign"),
    alineacion_vertical: property(D.alignment, "GtkWidget:valign"),
    margen_superior: property(D.spacing, "GtkWidget:margin-top"),
    margen_inferior: property(D.spacing, "GtkWidget:margin-bottom"),
    margen_inicio: property(D.spacing, "GtkWidget:margin-start"),
    margen_fin: property(D.spacing, "GtkWidget:margin-end"),
    enfocable: property(D.boolean, "GtkWidget:focusable"),
    cursor: property(D.nullableCursor, "GtkWidget.set_cursor_from_name", { normalization: "null-restores-default-cursor" })
});

export const GUI_WIDGET_EVENTS = freezeGuiContract({
    puntero_entro: event(pointArgs, "event-controller-motion", "GtkEventControllerMotion", ["enter"], nativePayload("pointer")),
    puntero_salio: event([], "event-controller-motion", "GtkEventControllerMotion", ["leave"]),
    puntero_movido: event(pointArgs, "event-controller-motion", "GtkEventControllerMotion", ["motion"], nativePayload("pointer")),
    presionado: event(gestureArgs, "gesture-click", "GtkGestureClick", ["pressed"], nativePayload("gesture")),
    liberado: event(gestureArgs, "gesture-click", "GtkGestureClick", ["released"], nativePayload("gesture")),
    tecla_presionada: event(keyArgs, "event-controller-key", "GtkEventControllerKey", ["key-pressed"],
        { ...immediate, ...nativePayload("key") }),
    tecla_liberada: event(keyArgs, "event-controller-key", "GtkEventControllerKey", ["key-released"], nativePayload("key"))
});
const widgetActions = {
    [G.SHOW]: ["GtkWidget.show"], [G.HIDE]: ["GtkWidget.hide"], [G.FOCUS]: ["GtkWidget.grab_focus"]
};
const windowActions = {
    [G.SHOW]: ["GtkWindow.present"], [G.CONTAIN]: ["GtkWindow.set_child"],
    [G.REMOVE_CHILD]: ["GtkWindow.set_child(null)"], [G.CLOSE]: ["GtkWindow.close"],
    [G.MAXIMIZE]: ["GtkWindow.maximize"], [G.MINIMIZE]: ["GtkWindow.minimize"],
    [G.FULLSCREEN]: ["GtkWindow.fullscreen"],
    [G.RESTORE]: ["GtkWindow.unfullscreen", "GtkWindow.unmaximize", "GtkWindow.unminimize"]
};
const windowProperties = {
    titulo: property(D.string, "GtkWindow:title"),
    ancho: property(D.naturalOrUnset, "GtkWindow.set_default_size", { normalization: "requested-width-not-allocation" }),
    alto: property(D.naturalOrUnset, "GtkWindow.set_default_size", { normalization: "requested-height-not-allocation" }),
    redimensionable: property(D.boolean, "GtkWindow:resizable"),
    modal: property(D.boolean, "GtkWindow:modal"),
    decorada: property(D.boolean, "GtkWindow:decorated"),
    cerrable: property(D.boolean, "GtkWindow:deletable"),
    ocultar_al_cerrar: property(D.boolean, "GtkWindow:hide-on-close"),
    maximizada: property(D.boolean, "GtkWindow-state", { access: "R", normalization: "maximized" }),
    pantalla_completa: property(D.boolean, "GtkWindow-state", { access: "R", normalization: "fullscreen" }),
    activa: property(D.boolean, "GtkWindow:is-active", { access: "R" })
};
const windowEvents = { cerrar: event([], "signal", "GtkWindow", ["close-request"], immediate) };
const buttonProperties = {
    texto: property(D.string, "GtkButton:label", { normalization: "replace-simple-content-with-text" }),
    icono: property(D.nullableString, "GtkButton:icon-name", { normalization: "replace-simple-content-with-icon" }),
    marco: property(D.boolean, "GtkButton:has-frame")
};
const click = event([], "signal", "GtkButton", ["clicked"]);
const editableProperties = {
    texto: property(D.string, "GtkEditable:text"), editable: property(D.boolean, "GtkEditable:editable")
};
const changed = event(textArgs, "interface-signal", "GtkEditable", ["changed"], reportsState("texto"));
const rangeProperties = {
    valor: property(D.number, "range-value", costs("scalar")),
    minimo: property(D.number, "range-lower", { normalization: "preserve-upper-bound" }),
    maximo: property(D.number, "range-upper", { normalization: "preserve-lower-bound" }),
    paso: property(D.positive, "range-increments", { normalization: "preserve-internal-page-increment" }),
    decimales: property(D.natural, "digits")
};
const rangeRules = [
    { kind: "ordered-range", minimum: "minimo", maximum: "maximo" },
    // GTK recortaría el valor sin avisar; el runtime lo rechaza.
    { kind: "value-in-range", property: "valor", minimum: "minimo", maximum: "maximo" }
];
const selectionProperty = property(D.selectionValue, "selection-model", {
    readDomain: D.selectionResult,
    normalization: "zero-based-selection-by-mode", ...costs("selection")
});
const selectionModeProperty = gtk => property(D.selection, gtk, costs("scalar", "model"));
const selectionRules = [{ kind: "selection-by-mode", property: "seleccion", mode: "modo_seleccion",
    read: { ninguno: "null", unica: "index-or-minus-one", explorar: "index-or-minus-one", multiple: "indices" },
    write: { ninguno: "not-supported", unica: "index-or-minus-one", explorar: "index-or-minus-one", multiple: "indices" } }];
const selectionArgs = [arg("seleccion", D.selectionResult, "Selección normalizada según el modo.")];
const indexArg = arg("indice", D.natural, "Índice lógico base cero.");
const rowRules = [{ kind: "row-width", columns: "columnas", rows: "datos" }];
const factory = (name, parameters = []) => ({ name, parameters: [
    arg("id", D.id, "Identificador único del componente dentro de la ejecución."), ...parameters
] });
const textFactory = name => factory(name, [arg("texto", D.string, "Texto literal del componente.")]);
const windowFactory = name => factory(name, [arg("titulo", D.string, "Título de la ventana.")]);

// Hijos que admite un componente: con qué relación, cuántos y cuáles.
const oneChild = { relation: "contain", capacity: "single", accepts: "visual" };
const manyChildren = { relation: "contain", capacity: "multiple", accepts: "visual" };
// Menús que muestra una barra: son sus hijos, pero no widgets.
const manyMenus = { relation: "associate", capacity: "multiple", accepts: ["Menu"] };
const manyTools = { relation: "contain", capacity: "multiple", accepts: ["Button", "ToggleButton", "LinkButton", "Separator"] };
// Componente que depende de otro sin ser su hijo: uno de cada tipo por destino.
const anchored = { relation: "anchor", argument: 1, accepts: "widget" };
// Ventana que depende de otra: se oculta y se cierra con ella.
const owned = { relation: "own", argument: 2, accepts: "toplevel" };
const targetArg = arg("destino", guiReference("widget"), "Componente visual o ventana al que acompaña.");
const titleArg = arg("titulo", D.string, "Título del componente.");
const sectionActions = { [G.ADD_SECTION]: ["private-section"], [G.REMOVE_CHILD]: ["private-section"] };
const sectionCount = property(D.natural, "private-sections", { access: "R" });
const optionsArg = arg("opciones", D.menuOptions, "Textos no vacíos de las opciones, en orden.");
const menuProperties = {
    opciones: property(D.menuOptions, "GMenu", { normalization: "literal-no-mnemonics", ...costs("stored-model", "model") }),
    habilitado: property(D.boolean, "GSimpleAction:enabled")
};
const menuEvents = { opcion_activada: event([arg("indice", D.natural, "Índice de la opción elegida."),
    arg("texto", D.menuOption, "Texto de la opción elegida.")], "composite", "private-actions", ["activate"], nativePayload("option")) };
const singleChildActions = type => ({ [G.CONTAIN]: [`${type}.set_child`], [G.REMOVE_CHILD]: [`${type}.set_child(null)`] });
// Escribir cualquier propiedad de estos recursos reconstruye toda su configuración.
const rebuiltOnWrite = properties => Object.fromEntries(Object.entries(properties)
    .map(([name, descriptor]) => [name, { ...descriptor, cost: { write: "configuration" } }]));

// Sólo se heredan las capacidades públicas explícitas; no se refleja GObject.
const components = {
    Window: {
        factory: windowFactory(G.WINDOW), description: "Crea una ventana general.",
        properties: windowProperties, events: windowEvents, actions: windowActions,
        profile: "window", children: oneChild
    },
    ApplicationWindow: {
        factory: windowFactory(G.APPLICATION_WINDOW), description: "Crea una ventana integrada con la aplicación GTK de la ejecución.",
        properties: windowProperties, events: windowEvents, actions: windowActions,
        profile: "window", children: oneChild, inherits: "Window"
    },
    Label: {
        factory: textFactory(G.LABEL), description: "Crea una etiqueta de texto literal.",
        properties: {
            texto: property(D.string, "GtkLabel:label", { normalization: "literal-no-markup" }),
            seleccionable: property(D.boolean, "GtkLabel:selectable"),
            ajuste_linea: property(D.boolean, "GtkLabel:wrap"),
            modo_ajuste: property(D.wrap, "GtkLabel:wrap-mode", { normalization: "none-disables-wrap" }),
            justificacion: property(D.justification, "GtkLabel:justify"),
            elipsis: property(D.ellipsis, "GtkLabel:ellipsize"),
            ancho_caracteres: property(D.naturalOrUnset, "GtkLabel:width-chars")
        }
    },
    Entry: {
        factory: factory(G.ENTRY), description: "Crea un campo de texto de una línea.",
        properties: { ...editableProperties,
            marcador: property(D.nullableString, "GtkEntry:placeholder-text"),
            longitud_maxima: property(D.textLength, "GtkEntry:max-length"),
            ancho_caracteres: property(D.naturalOrUnset, "GtkEditable:width-chars"),
            alineacion_texto: property(D.unit, "GtkEditable:xalign"),
            marco: property(D.boolean, "GtkEntry:has-frame") },
        events: { cambio: changed, activar: event(textArgs, "signal", "GtkEntry", ["activate"], delivers("texto")) }
    },
    PasswordEntry: {
        factory: factory(G.PASSWORD_ENTRY), description: "Crea un campo especializado para contraseñas.",
        properties: { ...editableProperties,
            texto: { ...editableProperties.texto, sensitive: true },
            marcador: property(D.nullableString, "GtkPasswordEntry:placeholder-text"),
            mostrar_revelar: property(D.boolean, "GtkPasswordEntry:show-peek-icon"),
            activar_predeterminado: property(D.boolean, "GtkPasswordEntry:activates-default") },
        events: { cambio: { ...changed, sensitiveParameters: [1] },
            activar: event(textArgs, "signal", "GtkPasswordEntry", ["activate"], { ...delivers("texto"), sensitiveParameters: [1] }) }
    },
    TextView: {
        factory: factory(G.TEXT_AREA), description: "Crea un área de texto de varias líneas.",
        properties: {
            texto: property(D.string, "GtkTextBuffer", { normalization: "buffer-text" }),
            editable: property(D.boolean, "GtkTextView:editable"),
            modo_ajuste: property(D.wrap, "GtkTextView:wrap-mode"),
            monoespaciado: property(D.boolean, "GtkTextView:monospace"),
            acepta_tabulador: property(D.boolean, "GtkTextView:accepts-tab"),
            cursor_visible: property(D.boolean, "GtkTextView:cursor-visible"),
            sobrescritura: property(D.boolean, "GtkTextView:overwrite") },
        events: { cambio: event(textArgs, "buffer-signal", "GtkTextBuffer", ["changed"], reportsState("texto")) }
    },
    Button: {
        factory: textFactory(G.BUTTON), description: "Crea un botón de acción.",
        properties: buttonProperties,
        events: { clic: click, activar: event([], "signal", "GtkButton", ["activate"]) }
    },
    CheckButton: {
        factory: textFactory(G.CHECK_BOX), description: "Crea una casilla de selección.",
        properties: {
            texto: property(D.string, "GtkCheckButton:label"),
            activo: property(D.boolean, "GtkCheckButton:active"),
            indeterminado: property(D.boolean, "GtkCheckButton:inconsistent") },
        events: { alternado: event(activeArgs, "signal", "GtkCheckButton", ["toggled"], reportsState("activo")),
            activar: event([], "signal", "GtkCheckButton", ["activate"]) }
    },
    ToggleButton: {
        factory: textFactory(G.TOGGLE_BUTTON), description: "Crea un botón con estado activado o desactivado.",
        properties: { ...buttonProperties, activo: property(D.boolean, "GtkToggleButton:active"),
            grupo: property(guiReference(["ToggleButton"], true), "GtkToggleButton:group", costs("group")) },
        events: { clic: click, alternado: event(activeArgs, "signal", "GtkToggleButton", ["toggled"], reportsState("activo")) }
    },
    LinkButton: {
        factory: factory(G.LINK_BUTTON, [arg("uri", D.string, "Dirección del enlace."), ...textFactory(G.BUTTON).parameters.slice(1)]),
        description: "Crea un enlace que abre una dirección.",
        properties: { ...buttonProperties, uri: property(D.string, "GtkLinkButton:uri"),
            visitado: property(D.boolean, "GtkLinkButton:visited") },
        events: { clic: click, activar_enlace: event([arg("uri", D.string, "Dirección del enlace.")],
            "signal", "GtkLinkButton", ["activate-link"], { ...immediate, ...delivers("uri") }) }
    },
    SpinButton: {
        factory: factory(G.NUMERIC_ENTRY, [arg("minimo", D.number, "Límite inferior."),
            arg("maximo", D.number, "Límite superior."), arg("incremento", D.positive, "Incremento positivo; inicializa la propiedad paso.")]),
        description: "Crea un campo numérico con rango e incremento.",
        properties: { ...rangeProperties,
            solo_numeros: property(D.boolean, "GtkSpinButton:numeric"),
            ajustar_saltos: property(D.boolean, "GtkSpinButton:snap-to-ticks"),
            ciclico: property(D.boolean, "GtkSpinButton:wrap") },
        constraints: rangeRules,
        events: { valor_cambiado: event(valueArgs, "signal", "GtkSpinButton", ["value-changed"], reportsState("valor")),
            activar: event(valueArgs, "signal", "GtkSpinButton", ["activate"], delivers("valor")) }
    },
    Scale: {
        factory: factory(G.SLIDER, [arg("orientacion", D.orientation, "Orientación del deslizador."),
            arg("minimo", D.number, "Límite inferior."), arg("maximo", D.number, "Límite superior."),
            arg("incremento", D.positive, "Incremento positivo; inicializa la propiedad paso.")]),
        description: "Crea un deslizador numérico con orientación y rango.",
        properties: { ...rangeProperties, orientacion: property(D.orientation, "GtkOrientable:orientation"),
            mostrar_valor: property(D.boolean, "GtkScale:draw-value"),
            posicion_valor: property(D.position, "GtkScale:value-pos"),
            mostrar_origen: property(D.boolean, "GtkScale:has-origin"),
            invertido: property(D.boolean, "GtkRange:inverted") },
        constraints: rangeRules,
        events: { valor_cambiado: event(valueArgs, "signal", "GtkRange", ["value-changed"], reportsState("valor")) }
    },
    ProgressBar: {
        factory: factory(G.PROGRESS_BAR), description: "Crea una barra de progreso.",
        properties: { orientacion: property(D.orientation, "GtkOrientable:orientation"),
            progreso: property(D.unit, "GtkProgressBar:fraction"),
            texto: property(D.nullableString, "GtkProgressBar:text"),
            mostrar_texto: property(D.boolean, "GtkProgressBar:show-text"),
            invertido: property(D.boolean, "GtkProgressBar:inverted"),
            paso_pulso: property(D.unit, "GtkProgressBar:pulse-step") },
        actions: { [G.PULSE_PROGRESS]: ["GtkProgressBar.pulse"] }
    },
    Spinner: {
        factory: factory(G.SPINNER), description: "Crea un indicador de carga inicialmente detenido.",
        initialState: { activo: false },
        properties: { activo: property(D.boolean, "GtkSpinner:spinning", { access: "R" }) },
        actions: { [G.START]: ["GtkSpinner.start"], [G.STOP]: ["GtkSpinner.stop"] }
    },
    DropDown: {
        factory: factory(G.DROP_DOWN, [arg("opciones", D.strings, "Opciones de texto.")]),
        description: "Crea una lista desplegable de cadenas.",
        properties: { opciones: property(D.strings, "GtkStringList", {
                normalization: "preserve-valid-selection-else-minus-one", ...costs("stored-model", "model") }),
            seleccion: property(D.naturalOrUnset, "GtkDropDown:selected", {
                normalization: "minus-one-is-no-selection", ...costs("scalar") }),
            valor: property(D.nullableString, "selected-string", { access: "R", ...costs("stored-model") }),
            busqueda: property(D.boolean, "GtkDropDown:enable-search"),
            mostrar_flecha: property(D.boolean, "GtkDropDown:show-arrow") },
        constraints: [{ kind: "model-index", property: "seleccion", model: "opciones", unset: -1 }],
        events: { seleccion_cambiada: event([arg("indice", D.naturalOrUnset, "Índice o -1 sin selección."),
            arg("valor", D.nullableString, "Cadena seleccionada o NULO.")], "notify", "GtkDropDown", ["selected"], reportsState("seleccion", "valor")),
        activar: event([], "signal", "GtkDropDown", ["activate"]) }
    },
    Calendar: {
        factory: factory(G.CALENDAR), description: "Crea un selector de fecha con valores [año, mes, día].",
        properties: { fecha: property(D.date, "GtkCalendar/GDateTime", { normalization: "year-month-day-month-one-based" }),
            mostrar_dias_semana: property(D.boolean, "GtkCalendar:show-day-names"),
            mostrar_encabezado: property(D.boolean, "GtkCalendar:show-heading"),
            mostrar_numeros_semana: property(D.boolean, "GtkCalendar:show-week-numbers") },
        actions: { [G.MARK_DAY]: ["GtkCalendar.mark_day"], [G.UNMARK_DAY]: ["GtkCalendar.unmark_day"],
            [G.CLEAR_MARKS]: ["GtkCalendar.clear_marks"] },
        events: { fecha_cambiada: event([arg("fecha", D.date, "Fecha normalizada [año, mes, día].")],
            "synthesized-signals", "GtkCalendar", ["day-selected", "next-month", "next-year", "prev-month", "prev-year"],
            reportsState("fecha")) }
    },
    Image: {
        factory: factory(G.IMAGE, [arg("archivo", D.string, "Ruta del archivo de imagen.")]),
        description: "Crea una imagen desde un archivo usando Gtk.Image.", factoryCost: "resource",
        properties: { archivo: property(D.string, "GtkImage.set_from_file", {
                access: "W", normalization: "replace-image-source", ...costs("resource") }),
            icono: property(D.nullableString, "GtkImage:icon-name", {
                normalization: "replace-image-source", cost: { write: "resource" } }),
            tamano_pixel: property(D.naturalOrUnset, "GtkImage:pixel-size") },
        actions: { [G.CLEAR_IMAGE]: ["GtkImage.clear"] }
    },
    Box: {
        factory: factory(G.BOX, [arg("orientacion", D.orientation, "Orientación de los hijos."),
            arg("separacion", D.natural, "Separación entre hijos.")]),
        description: "Crea un contenedor que organiza sus hijos en una fila o columna.",
        properties: { orientacion: property(D.orientation, "GtkOrientable:orientation"),
            separacion: property(D.natural, "GtkBox:spacing"), homogeneo: property(D.boolean, "GtkBox:homogeneous") },
        actions: { [G.APPEND_CHILD]: ["GtkBox.append"], [G.PREPEND_CHILD]: ["GtkBox.prepend"], [G.REMOVE_CHILD]: ["GtkBox.remove"] },
        children: manyChildren
    },
    Grid: {
        factory: factory(G.GRID), description: "Crea un contenedor de filas y columnas.",
        properties: { separacion_filas: property(D.spacing, "GtkGrid:row-spacing"),
            separacion_columnas: property(D.spacing, "GtkGrid:column-spacing"),
            filas_homogeneas: property(D.boolean, "GtkGrid:row-homogeneous"),
            columnas_homogeneas: property(D.boolean, "GtkGrid:column-homogeneous") },
        actions: { [G.PLACE]: ["GtkGrid.attach"], [G.REMOVE_CHILD]: ["GtkGrid.remove"] }, children: manyChildren
    },
    ScrolledWindow: {
        factory: factory(G.SCROLLED_CONTAINER), description: "Crea un contenedor desplazable con un solo hijo principal.",
        properties: { politica_horizontal: property(D.scrollPolicy, "GtkScrolledWindow:hscrollbar-policy"),
            politica_vertical: property(D.scrollPolicy, "GtkScrolledWindow:vscrollbar-policy"),
            desplazamiento_cinetico: property(D.boolean, "GtkScrolledWindow:kinetic-scrolling"),
            desplazamiento_superpuesto: property(D.boolean, "GtkScrolledWindow:overlay-scrolling"),
            marco: property(D.boolean, "GtkScrolledWindow:has-frame"),
            ancho_contenido_minimo: property(D.naturalOrUnset, "GtkScrolledWindow:min-content-width"),
            alto_contenido_minimo: property(D.naturalOrUnset, "GtkScrolledWindow:min-content-height"),
            ancho_contenido_maximo: property(D.naturalOrUnset, "GtkScrolledWindow:max-content-width"),
            alto_contenido_maximo: property(D.naturalOrUnset, "GtkScrolledWindow:max-content-height") },
        actions: singleChildActions("GtkScrolledWindow"),
        children: oneChild, privateWrappers: ["GtkViewport"],
        events: { borde_alcanzado: event([arg("borde", D.position, "Borde alcanzado.")], "signal", "GtkScrolledWindow", ["edge-reached"],
            nativePayload("edge")),
            borde_excedido: event([arg("borde", D.position, "Borde excedido.")], "signal", "GtkScrolledWindow", ["edge-overshot"],
                nativePayload("edge")) }
    },
    ListBox: {
        factory: factory(G.LIST_VIEW), description: "Crea un cuadro de lista con componentes seleccionables.",
        properties: { modo_seleccion: selectionModeProperty("GtkListBox:selection-mode"),
            activar_un_clic: property(D.boolean, "GtkListBox:activate-on-single-click"),
            separadores: property(D.boolean, "GtkListBox:show-separators"), seleccion: selectionProperty },
        actions: { [G.APPEND_CHILD]: ["GtkListBox.append"], [G.PREPEND_CHILD]: ["GtkListBox.prepend"], [G.REMOVE_CHILD]: ["GtkListBox.remove"] },
        children: manyChildren, privateWrappers: ["GtkListBoxRow"], constraints: selectionRules,
        events: { fila_activada: event([indexArg], "signal", "GtkListBox", ["row-activated"], nativePayload("list-row")),
            seleccion_cambiada: event(selectionArgs, "synthesized-signals", "GtkListBox", ["row-selected", "selected-rows-changed"],
                reportsState("seleccion")) }
    },
    ColumnView: {
        factory: factory(G.COLUMN_VIEW, [arg("columnas", D.strings, "Títulos de las columnas.")]),
        description: "Crea una tabla de datos con encabezados.",
        properties: { columnas: property(D.strings, "GtkColumnViewColumn/factories", costs("stored-model", "columns")),
            datos: property(D.rows, "GtkColumnView-model", {
                normalization: "clrs-scalar-to-text", ...costs("stored-model", "model") }),
            modo_seleccion: selectionModeProperty("GtkSelectionModel"), seleccion: selectionProperty,
            reordenable: property(D.boolean, "GtkColumnView:reorderable"),
            separadores_filas: property(D.boolean, "GtkColumnView:show-row-separators"),
            separadores_columnas: property(D.boolean, "GtkColumnView:show-column-separators"),
            activar_un_clic: property(D.boolean, "GtkColumnView:single-click-activate"),
            seleccion_arrastre: property(D.boolean, "GtkColumnView:enable-rubberband") },
        constraints: [...rowRules, ...selectionRules],
        actions: { [G.APPEND_ROW]: ["model.append"], [G.REMOVE_ROW]: ["model.remove"], [G.CLEAR_ROWS]: ["model.remove_all"] },
        events: { fila_activada: event([indexArg, arg("fila", D.row, "Valores CLRS de la fila.")], "signal", "GtkColumnView", ["activate"],
            nativePayload("model-row")),
            seleccion_cambiada: event(selectionArgs, "selection-model-signal", "GtkSelectionModel", ["selection-changed"],
                reportsState("seleccion")) }
    },
    AlertDialog: {
        factory: factory(G.ALERT_DIALOG, [arg("mensaje", D.string, "Mensaje principal del diálogo.")]),
        description: "Crea un diálogo de alerta; no es un widget.", profile: "resource",
        properties: rebuiltOnWrite({ mensaje: property(D.string, "GtkAlertDialog:message"),
            detalle: property(D.nullableString, "GtkAlertDialog:detail"),
            botones: property(D.strings, "GtkAlertDialog:buttons"),
            boton_cancelar: property(D.naturalOrUnset, "GtkAlertDialog:cancel-button"),
            boton_predeterminado: property(D.naturalOrUnset, "GtkAlertDialog:default-button"),
            modal: property(D.boolean, "GtkAlertDialog:modal") }),
        constraints: ["boton_cancelar", "boton_predeterminado"].map(name => ({ kind: "model-index", property: name, model: "botones", unset: -1 })),
        actions: { [G.SHOW_ALERT]: ["GtkAlertDialog.show"], [G.CHOOSE_ALERT]: ["GtkAlertDialog.choose", "GtkAlertDialog.choose_finish"] }
    },
    FileDialog: {
        factory: factory(G.FILE_DIALOG), description: "Crea un selector de rutas locales; no es un widget.", profile: "resource",
        properties: rebuiltOnWrite({ titulo: property(D.nullableString, "GtkFileDialog:title"),
            etiqueta_aceptar: property(D.nullableString, "GtkFileDialog:accept-label"),
            modal: property(D.boolean, "GtkFileDialog:modal"),
            archivo_inicial: property(D.nullableString, "GtkFileDialog:initial-file"),
            carpeta_inicial: property(D.nullableString, "GtkFileDialog:initial-folder"),
            nombre_inicial: property(D.nullableString, "GtkFileDialog:initial-name"),
            filtros: property(D.filters, "GtkFileFilter-model"),
            filtro_predeterminado: property(D.naturalOrUnset, "GtkFileDialog:default-filter") }),
        constraints: [{ kind: "model-index", property: "filtro_predeterminado", model: "filtros", unset: -1 }],
        actions: { [G.OPEN_FILE]: ["GtkFileDialog.open", "GtkFileDialog.open_finish"],
            [G.OPEN_FILES]: ["GtkFileDialog.open_multiple", "GtkFileDialog.open_multiple_finish"],
            [G.SAVE_FILE]: ["GtkFileDialog.save", "GtkFileDialog.save_finish"],
            [G.CHOOSE_FOLDER]: ["GtkFileDialog.select_folder", "GtkFileDialog.select_folder_finish"],
            [G.CHOOSE_FOLDERS]: ["GtkFileDialog.select_multiple_folders", "GtkFileDialog.select_multiple_folders_finish"] }
    },
    RadioButton: {
        factory: factory(G.RADIO_BUTTON, [arg("texto", D.string, "Texto literal del componente."),
            arg("grupo", D.groupKey, "Nombre que comparten las opciones excluyentes; no es un componente.")]),
        description: "Crea una opción de la que sólo puede haber una activa en su grupo.", gtkClass: "Gtk.CheckButton",
        properties: {
            texto: property(D.string, "GtkCheckButton:label"),
            activo: property(D.boolean, "GtkCheckButton:active", { normalization: "at-most-one-active-per-group", ...costs("scalar", "group") }),
            grupo: property(D.groupKey, "private-group", { access: "R" }) },
        events: { alternado: event(activeArgs, "signal", "GtkCheckButton", ["toggled"], reportsState("activo")) }
    },
    Switch: {
        factory: factory(G.SWITCH), description: "Crea un interruptor para activar o desactivar una opción.",
        properties: { activo: property(D.boolean, "GtkSwitch:active") },
        events: { alternado: event(activeArgs, "notify", "GtkSwitch", ["active"], reportsState("activo")) }
    },
    Group: {
        factory: factory(G.GROUP, [titleArg]), gtkClass: "Gtk.Frame",
        description: "Crea un marco con título para reunir controles relacionados.",
        properties: { titulo: property(D.string, "GtkFrame:label", { normalization: "empty-removes-legend" }) },
        actions: singleChildActions("GtkFrame"), children: oneChild
    },
    Expander: {
        factory: factory(G.EXPANDER, [titleArg]), description: "Crea una sección con título que se abre y se cierra.",
        properties: { titulo: property(D.string, "GtkExpander:label"), expandido: property(D.boolean, "GtkExpander:expanded") },
        actions: singleChildActions("GtkExpander"), children: oneChild,
        events: { alternado: event([arg("expandido", D.boolean, "VERDAD si la sección quedó abierta.")],
            "notify", "GtkExpander", ["expanded"], reportsState("expandido")) }
    },
    Separator: {
        factory: factory(G.SEPARATOR, [arg("orientacion", D.orientation, "Orientación de la línea.")]),
        description: "Crea una línea que separa partes de la interfaz.",
        properties: { orientacion: property(D.orientation, "GtkOrientable:orientation") }
    },
    Heading: {
        factory: textFactory(G.HEADING), description: "Crea un título para una parte del contenido.", gtkClass: "Gtk.Label",
        properties: { texto: property(D.string, "GtkLabel:label", { normalization: "literal-no-markup" }),
            nivel: property(D.headingLevel, "private-style/GtkAccessible:level") }
    },
    Tooltip: {
        factory: factory(G.TOOLTIP, [targetArg, arg("texto", D.string, "Texto literal de la ayuda.")]), gtkClass: "Gtk.Widget",
        description: "Crea la ayuda que aparece al dejar el puntero sobre un componente.", profile: "resource", anchor: anchored,
        properties: { destino: property(guiReference("widget"), "private-target", { access: "R" }),
            texto: property(D.string, "GtkWidget:tooltip-text", { normalization: "empty-suspends" }),
            habilitado: property(D.boolean, "GtkWidget:has-tooltip") }
    },
    Badge: {
        factory: textFactory(G.BADGE), description: "Crea un distintivo corto, solo o en la esquina de un control.", gtkClass: "Gtk.Overlay",
        properties: { texto: property(D.string, "GtkLabel:label", { normalization: "empty-hides-badge-only" }),
            posicion: property(D.badgePosition, "GtkWidget:halign") },
        actions: singleChildActions("GtkOverlay"), children: oneChild, privateWrappers: ["GtkLabel"]
    },
    // Los dos siguientes son un solo valor formado por piezas privadas: avisan ellos, no sus piezas.
    TimePicker: {
        factory: factory(G.TIME_PICKER), gtkClass: "Gtk.Box",
        description: "Crea un selector de hora con valores [hora, minuto] o [hora, minuto, segundo].",
        properties: { valor: property(D.time, "GtkSpinButton:value", { normalization: "length-shows-or-hides-seconds" }) },
        events: { valor_cambiado: event([arg("valor", D.time, "Hora completa, con la misma forma que la propiedad valor.")],
            "composite", "private-fields", ["value"], reportsState("valor")) },
        privateWrappers: ["GtkSpinButton", "GtkLabel"]
    },
    ComboBox: {
        factory: factory(G.COMBO_BOX, [arg("opciones", D.strings, "Textos que se sugieren.")]), gtkClass: "Gtk.Box",
        description: "Crea un campo de texto que además sugiere opciones de una lista.",
        properties: { opciones: property(D.strings, "private-options", {
                normalization: "keeps-text-and-matches-again", ...costs("stored-model", "model") }),
            texto: property(D.string, "GtkEditable:text", { normalization: "exact-match-selects-option" }),
            marcador: property(D.nullableString, "GtkEntry:placeholder-text"),
            seleccion: property(D.naturalOrUnset, "private-selection", {
                normalization: "copies-option-text-minus-one-keeps-it", ...costs("scalar", "model") }) },
        constraints: [{ kind: "model-index", property: "seleccion", model: "opciones", unset: -1 }],
        events: { cambio: event(textArgs, "composite", "private-entry", ["text"], reportsState("texto")),
            seleccion_cambiada: event([arg("indice", D.naturalOrUnset, "Índice en las opciones originales o -1."),
                arg("valor", D.nullableString, "Opción elegida o NULO.")], "composite", "private-selection", ["selection"],
            { notifies: "state", payload: { kind: "selected-option", properties: ["seleccion", "opciones"] } }),
            activar: event(textArgs, "composite", "private-entry", ["activate"], delivers("texto")) },
        privateWrappers: ["GtkEntry", "GtkButton", "GtkPopover", "GtkScrolledWindow", "GtkListBox"]
    },
    Tabs: {
        factory: factory(G.TABS), description: "Crea un contenedor de páginas con pestañas; se ve una página a la vez.", gtkClass: "Gtk.Notebook",
        properties: { cantidad: sectionCount,
            seleccion: property(D.naturalOrUnset, "GtkNotebook:page", { normalization: "always-one-page-when-not-empty" }) },
        constraints: [{ kind: "model-index", property: "seleccion", model: "cantidad", unset: "only-when-empty" }],
        actions: sectionActions, children: manyChildren, privateWrappers: ["GtkOverlay", "GtkLabel"],
        // También avisa cuando otra página ocupa el lugar de la elegida, aunque el índice no cambie.
        events: { seleccion_cambiada: event([arg("indice", D.naturalOrUnset, "Índice de la página elegida o -1 si no hay páginas.")],
            "composite", "private-sections", ["selection"], reportsState("seleccion")) }
    },
    Accordion: {
        factory: factory(G.ACCORDION), description: "Crea una pila de secciones con título; como máximo hay una abierta.", gtkClass: "Gtk.Box",
        properties: { cantidad: sectionCount,
            seleccion: property(D.naturalOrUnset, "private-sections", { normalization: "at-most-one-open", ...costs("scalar", "sections") }) },
        constraints: [{ kind: "model-index", property: "seleccion", model: "cantidad", unset: -1 }],
        actions: sectionActions, children: manyChildren, privateWrappers: ["GtkExpander"],
        events: { seleccion_cambiada: event([arg("indice", D.naturalOrUnset, "Índice de la sección abierta o -1 si todas están cerradas.")],
            "composite", "private-sections", ["selection"], reportsState("seleccion")) }
    },
    Dialog: {
        factory: factory(G.DIALOG, [arg("titulo", D.string, "Título de la ventana."),
            arg("padre", guiReference("toplevel", true), "Ventana de la que depende o NULO.")]), gtkClass: "Gtk.Window",
        description: "Crea una ventana de diálogo con contenido propio; no espera una respuesta.", profile: "window", owner: owned,
        properties: { ...Object.fromEntries(["titulo", "ancho", "alto", "redimensionable", "modal"].map(name => [name, windowProperties[name]])),
            padre: property(guiReference("toplevel", true), "GtkWindow:transient-for", { access: "R" }) },
        events: windowEvents, children: oneChild,
        actions: Object.fromEntries([G.SHOW, G.CONTAIN, G.REMOVE_CHILD, G.CLOSE].map(name => [name, windowActions[name]]))
    },
    Menu: {
        factory: factory(G.MENU, [titleArg, optionsArg]), gtkClass: "Gio.Menu", profile: "resource",
        description: "Crea un menú con una lista de opciones, que se muestra en una barra de menú.",
        properties: { titulo: property(D.string, "GMenuItem:label", { normalization: "literal-no-mnemonics" }), ...menuProperties },
        events: menuEvents, privateWrappers: ["GSimpleActionGroup"]
    },
    MenuBar: {
        factory: factory(G.MENU_BAR), description: "Crea una barra con los títulos de varios menús.", gtkClass: "Gtk.PopoverMenuBar",
        properties: { cantidad: property(D.natural, "private-menus", { access: "R" }) },
        actions: { [G.APPEND_CHILD]: ["GMenu.append_submenu"], [G.PREPEND_CHILD]: ["GMenu.prepend_submenu"], [G.REMOVE_CHILD]: ["GMenu.remove"] },
        children: manyMenus, privateWrappers: ["GMenu"]
    },
    ContextMenu: {
        factory: factory(G.CONTEXT_MENU, [targetArg, optionsArg]), gtkClass: "Gtk.PopoverMenu", profile: "resource", anchor: anchored,
        description: "Crea el menú que se abre con el botón derecho o con el teclado sobre un componente.",
        properties: { destino: property(guiReference("widget"), "private-target", { access: "R" }), ...menuProperties },
        events: menuEvents, privateWrappers: ["GMenu", "GSimpleActionGroup", "GtkGestureClick", "GtkGestureLongPress", "GtkEventControllerKey"]
    },
    Breadcrumbs: {
        factory: factory(G.BREADCRUMBS, [arg("ruta", D.route, "Textos no vacíos, desde la raíz hasta el lugar actual.")]), gtkClass: "Gtk.Box",
        description: "Crea una ruta de navegación; se puede volver a cualquier elemento anterior al último.",
        properties: { ruta: property(D.route, "private-items", { normalization: "literal-no-navigation", ...costs("stored-model", "model") }),
            actual: property(D.nullableString, "private-items", { access: "R", normalization: "last-item-or-null" }) },
        events: { elemento_activado: event([arg("indice", D.natural, "Índice del elemento elegido, desde la raíz."),
            arg("texto", D.routeStep, "Texto del elemento elegido.")], "composite", "private-items", ["activate"], nativePayload("option")) },
        privateWrappers: ["GtkButton", "GtkLabel", "GtkImage"]
    },
    Toolbar: {
        factory: factory(G.TOOLBAR), description: "Crea una barra con botones, enlaces y separadores.", gtkClass: "Gtk.Box",
        properties: { orientacion: property(D.orientation, "GtkOrientable:orientation"), separacion: property(D.natural, "GtkBox:spacing") },
        actions: { [G.APPEND_CHILD]: ["GtkBox.append"], [G.PREPEND_CHILD]: ["GtkBox.prepend"], [G.REMOVE_CHILD]: ["GtkBox.remove"] },
        children: manyTools
    },
    Scrollbar: {
        factory: factory(G.SCROLLBAR, [arg("orientacion", D.orientation, "Orientación de la barra.")]),
        description: "Crea una barra de desplazamiento que sólo maneja un número; no desplaza otro componente.",
        properties: { orientacion: property(D.orientation, "GtkOrientable:orientation"),
            minimo: property(D.number, "GtkAdjustment:lower", { normalization: "clamps-value" }),
            maximo: property(D.number, "GtkAdjustment:upper", { normalization: "last-reachable-value-clamps-value" }),
            valor: property(D.number, "GtkAdjustment:value"),
            paso: property(D.positive, "GtkAdjustment:step-increment"),
            pagina: property(D.positive, "GtkAdjustment:page-size", { normalization: "also-page-increment" }) },
        constraints: rangeRules, privateWrappers: ["GtkAdjustment", "GtkRange", "GtkEventControllerKey"],
        events: { valor_cambiado: event(valueArgs, "composite", "private-adjustment", ["value"], reportsState("valor")) }
    },
    // Un nodo se nombra por su clave: el lugar de su fila cambia al plegar ramas.
    Tree: {
        factory: factory(G.TREE), description: "Crea una lista de elementos con ramas que se abren y se pliegan.", gtkClass: "Gtk.ListView",
        properties: { datos: property(D.nodes, "GtkTreeListModel", { normalization: "keeps-valid-selection-and-open-branches", ...costs("stored-model", "model") }),
            seleccion: property(D.nullableNodeKey, "GtkSingleSelection:selected", { normalization: "opens-ancestors", ...costs("scalar", "branches") }),
            expandidos: property(D.nodeKeys, "GtkTreeListRow:expanded", {
                normalization: "model-order-hidden-selection-moves-to-closed-branch", ...costs("stored-model", "branches") }) },
        constraints: [{ kind: "tree-nodes", property: "datos" }, { kind: "model-key", property: "seleccion", model: "datos", unset: null },
            { kind: "distinct-branches", property: "expandidos", model: "datos" }],
        // Si cambian las dos cosas, avisa primero de la expansión.
        events: { expansion_cambiada: event([arg("expandidos", D.nodeKeys, "Claves de las ramas abiertas, en el orden de los datos.")],
                "composite", "private-nodes", ["expansion"], reportsState("expandidos")),
            seleccion_cambiada: event([arg("clave", D.nullableNodeKey, "Clave del elemento elegido o NULO.")],
                "composite", "private-nodes", ["selection"], reportsState("seleccion")),
            elemento_activado: event([arg("clave", D.nodeKey, "Clave del elemento activado."), arg("texto", D.string, "Texto del elemento activado.")],
                "composite", "private-nodes", ["activate"], nativePayload("option")) },
        privateWrappers: ["GtkSignalListItemFactory", "GtkTreeExpander", "GtkLabel", "GtkEventControllerKey", "GtkEventControllerFocus"]
    }
};

export const GUI_COMPONENTS = freezeGuiContract(Object.fromEntries(
    Object.entries(components).map(([type, component], index) => {
        const profile = component.profile ?? "visual";
        const { widget } = GUI_CONTRACT.profiles[profile];
        return [type, {
            ...component, type, gtkClass: component.gtkClass ?? `Gtk.${type}`, profile,
            source: { document: "docs/gui/api-catalog.md", heading: `9.${index + 1} ${type}` },
            children: component.children ?? null,
            anchor: component.anchor ?? null,
            owner: component.owner ?? null,
            constraints: component.constraints ?? [],
            properties: Object.fromEntries(Object.entries({
                ...(widget ? GUI_WIDGET_PROPERTIES : {}), ...component.properties
            }).map(([name, descriptor]) => [name, { name, ...descriptor,
                read: descriptor.access !== "W", write: descriptor.access !== "R" } ])),
            events: Object.fromEntries(Object.entries({
                ...(widget ? GUI_WIDGET_EVENTS : {}), ...component.events
            }).map(([name, descriptor]) => [name, { name, connectOnDemand: true, ...descriptor }])),
            actions: { ...(widget ? widgetActions : {}), ...component.actions }
        }];
    })
));

export function getGuiComponentDefinition(type) {
    return getGuiOwnEntry(GUI_COMPONENTS, type);
}
