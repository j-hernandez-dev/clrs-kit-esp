import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
    CLRS_STANDARD_LIBRARY, CLRS_STANDARD_LIBRARY_NAMES, getStandardLibraryDefinition,
    CLRS_STANDARD_LIBRARY_CONTRACTS, CLRS_STANDARD_LIBRARY_CONTRACT_NAMES,
    getStandardLibraryContract, getStandardLibraryCapability,
    getStandardLibraryContractHelp, CLRS_STANDARD_LIBRARY_CONTRACT_HELP,
    GUI_COMPONENTS, GUI_CONTRACT, GUI_DOMAINS as D, GUI_ENUMS,
    NODE_GTK_RUNTIME_DEPENDENCY, GUI_ERROR_MESSAGES, GuiContractError
} from "../src/standard-library/index.js";
import { GUI_FUNCTION_DEFINITIONS } from "../src/standard-library/gui/GuiFunctionCatalog.js";
import { GUI_WIDGET_PROPERTIES, GUI_WIDGET_EVENTS } from "../src/standard-library/gui/GuiComponentCatalog.js";
import {
    assertGuiIdentifier, assertGuiNewIdentifier, assertGuiArgumentDomains,
    requireGuiProperty, assertGuiPropertyDomain, requireGuiEvent, requireGuiAction,
    isGuiValueInDomain
} from "../src/standard-library/gui/GuiContractValidation.js";
import { TESTING_FUNCTION_DEFINITIONS } from "../src/standard-library/testing/TestingFunctionCatalog.js";

// Expectativas independientes extraídas de docs/gui/api-catalog.md, no del catálogo JS.
const factories = {
    Ventana: ["Window", ["principal", "Título"]],
    VentanaAplicacion: ["ApplicationWindow", ["principal", "Título"]],
    Etiqueta: ["Label", ["etiqueta", "Texto"]],
    CampoEntrada: ["Entry", ["entrada"]],
    CampoContrasena: ["PasswordEntry", ["secreto"]],
    AreaTexto: ["TextView", ["texto"]],
    Boton: ["Button", ["boton", "Aceptar"]],
    Casilla: ["CheckButton", ["casilla", "Activo"]],
    BotonAlternable: ["ToggleButton", ["alternar", "Alternar"]],
    Enlace: ["LinkButton", ["enlace", "https://example.com", "Visitar"]],
    CampoNumerico: ["SpinButton", ["numero", -5, 10, 0.5]],
    Deslizador: ["Scale", ["escala", "vertical", -5, 10, 0.5]],
    BarraProgreso: ["ProgressBar", ["progreso"]],
    IndicadorCarga: ["Spinner", ["cargando"]],
    ListaDesplegable: ["DropDown", ["opciones", ["Uno", "Dos"]]],
    SelectorFecha: ["Calendar", ["calendario"]],
    Imagen: ["Image", ["foto", "imagen.png"]],
    Caja: ["Box", ["contenido", "vertical", 10]],
    Cuadricula: ["Grid", ["cuadricula"]],
    ContenedorDesplazable: ["ScrolledWindow", ["desplazable"]],
    CuadroLista: ["ListBox", ["lista"]],
    Tabla: ["ColumnView", ["tabla", ["Nombre", "Edad"]]],
    DialogoAlerta: ["AlertDialog", ["alerta", "Mensaje"]],
    DialogoArchivo: ["FileDialog", ["archivo"]],
    BotonRadio: ["RadioButton", ["presencial", "Presencial", "modalidad"]],
    Interruptor: ["Switch", ["avisos"]],
    Grupo: ["Group", ["grupo", "Modalidad"]],
    Expandible: ["Expander", ["mas", "Más opciones"]],
    Separador: ["Separator", ["linea", "horizontal"]],
    Encabezado: ["Heading", ["titulo", "Datos"]],
    AyudaEmergente: ["Tooltip", ["pista", "boton", "Guarda los cambios"]],
    Insignia: ["Badge", ["pendientes", "3"]],
    SelectorHora: ["TimePicker", ["inicio"]],
    CuadroCombinado: ["ComboBox", ["pais", ["Cuba", "México"]]],
    Pestanas: ["Tabs", ["paginas"]],
    Acordeon: ["Accordion", ["temas"]],
    Dialogo: ["Dialog", ["datos", "Datos del alumno", "principal"]],
    Menu: ["Menu", ["archivo", "Archivo", ["Abrir", "Guardar"]]],
    BarraMenu: ["MenuBar", ["barra"]],
    MenuContextual: ["ContextMenu", ["opciones", "boton", ["Copiar", "Quitar"]]],
    MigasPan: ["Breadcrumbs", ["lugar", ["Inicio", "Cursos"]]],
    BarraHerramientas: ["Toolbar", ["herramientas"]],
    BarraDesplazamiento: ["Scrollbar", ["posicion", "vertical"]],
    ListaJerarquica: ["Tree", ["temario"]]
};
// Componentes cuya clase GTK no tiene el nombre de su tipo.
const nativeClasses = { RadioButton: "CheckButton", Group: "Frame", Heading: "Label", Tooltip: "Widget", Badge: "Overlay",
    TimePicker: "Box", ComboBox: "Box", Tabs: "Notebook", Accordion: "Box", Dialog: "Window",
    MenuBar: "PopoverMenuBar", ContextMenu: "PopoverMenu", Breadcrumbs: "Box", Toolbar: "Box", Tree: "ListView" };
const specificProperties = {
    Window: "titulo ancho alto redimensionable modal decorada cerrable ocultar_al_cerrar maximizada pantalla_completa activa",
    ApplicationWindow: "titulo ancho alto redimensionable modal decorada cerrable ocultar_al_cerrar maximizada pantalla_completa activa",
    Label: "texto seleccionable ajuste_linea modo_ajuste justificacion elipsis ancho_caracteres",
    Entry: "texto marcador editable longitud_maxima ancho_caracteres alineacion_texto marco",
    PasswordEntry: "texto marcador editable mostrar_revelar activar_predeterminado",
    TextView: "texto editable modo_ajuste monoespaciado acepta_tabulador cursor_visible sobrescritura",
    Button: "texto icono marco",
    CheckButton: "texto activo indeterminado",
    RadioButton: "texto activo grupo",
    Switch: "activo",
    ToggleButton: "texto icono marco activo grupo",
    LinkButton: "texto icono marco uri visitado",
    SpinButton: "valor minimo maximo paso decimales solo_numeros ajustar_saltos ciclico",
    Scale: "orientacion valor minimo maximo paso decimales mostrar_valor posicion_valor mostrar_origen invertido",
    ProgressBar: "orientacion progreso texto mostrar_texto invertido paso_pulso",
    Spinner: "activo",
    DropDown: "opciones seleccion valor busqueda mostrar_flecha",
    Calendar: "fecha mostrar_dias_semana mostrar_encabezado mostrar_numeros_semana",
    Image: "archivo icono tamano_pixel",
    Box: "orientacion separacion homogeneo",
    Grid: "separacion_filas separacion_columnas filas_homogeneas columnas_homogeneas",
    ScrolledWindow: "politica_horizontal politica_vertical desplazamiento_cinetico desplazamiento_superpuesto marco ancho_contenido_minimo alto_contenido_minimo ancho_contenido_maximo alto_contenido_maximo",
    ListBox: "modo_seleccion activar_un_clic separadores seleccion",
    ColumnView: "columnas datos modo_seleccion seleccion reordenable separadores_filas separadores_columnas activar_un_clic seleccion_arrastre",
    AlertDialog: "mensaje detalle botones boton_cancelar boton_predeterminado modal",
    FileDialog: "titulo etiqueta_aceptar modal archivo_inicial carpeta_inicial nombre_inicial filtros filtro_predeterminado",
    Group: "titulo", Expander: "titulo expandido", Separator: "orientacion", Heading: "texto nivel",
    Tooltip: "destino texto habilitado", Badge: "texto posicion",
    TimePicker: "valor", ComboBox: "opciones texto marcador seleccion",
    Tabs: "cantidad seleccion", Accordion: "cantidad seleccion", Dialog: "titulo ancho alto redimensionable modal padre",
    Menu: "titulo opciones habilitado", MenuBar: "cantidad", ContextMenu: "destino opciones habilitado",
    Breadcrumbs: "ruta actual", Toolbar: "orientacion separacion", Scrollbar: "orientacion minimo maximo valor paso pagina",
    Tree: "datos seleccion expandidos"
};
const specificEvents = {
    Window: "cerrar", ApplicationWindow: "cerrar", Label: "", Entry: "cambio activar",
    PasswordEntry: "cambio activar", TextView: "cambio", Button: "clic activar",
    CheckButton: "alternado activar", RadioButton: "alternado", Switch: "alternado", ToggleButton: "clic alternado", LinkButton: "clic activar_enlace",
    SpinButton: "valor_cambiado activar", Scale: "valor_cambiado", ProgressBar: "", Spinner: "",
    DropDown: "seleccion_cambiada activar", Calendar: "fecha_cambiada", Image: "",
    Box: "", Grid: "",
    ScrolledWindow: "borde_alcanzado borde_excedido", ListBox: "fila_activada seleccion_cambiada",
    ColumnView: "fila_activada seleccion_cambiada", AlertDialog: "", FileDialog: "",
    Group: "", Expander: "alternado", Separator: "", Heading: "", Tooltip: "", Badge: "",
    TimePicker: "valor_cambiado", ComboBox: "cambio seleccion_cambiada activar",
    Tabs: "seleccion_cambiada", Accordion: "seleccion_cambiada", Dialog: "cerrar",
    Menu: "opcion_activada", MenuBar: "", ContextMenu: "opcion_activada",
    Breadcrumbs: "elemento_activado", Toolbar: "", Scrollbar: "valor_cambiado",
    Tree: "expansion_cambiada seleccion_cambiada elemento_activado"
};
const actions = {
    Mostrar: "widget", Ocultar: "widget", Enfocar: "widget",
    Contener: "Window ApplicationWindow Dialog ScrolledWindow Group Expander Badge",
    Quitar: "Window ApplicationWindow Dialog Box Grid ScrolledWindow ListBox Group Expander Badge Tabs Accordion MenuBar Toolbar",
    Anexar: "Box ListBox MenuBar Toolbar", Preponer: "Box ListBox MenuBar Toolbar", Colocar: "Grid", AgregarSeccion: "Tabs Accordion",
    Cerrar: "Window ApplicationWindow Dialog", Maximizar: "Window ApplicationWindow",
    Minimizar: "Window ApplicationWindow", PantallaCompleta: "Window ApplicationWindow",
    Restaurar: "Window ApplicationWindow", PulsarProgreso: "ProgressBar", Iniciar: "Spinner",
    Parar: "Spinner", MarcarDia: "Calendar",
    DesmarcarDia: "Calendar", LimpiarMarcas: "Calendar", LimpiarImagen: "Image",
    AnexarFila: "ColumnView", QuitarFila: "ColumnView", LimpiarFilas: "ColumnView",
    MostrarAlerta: "AlertDialog", ElegirAlerta: "AlertDialog", AbrirArchivo: "FileDialog",
    AbrirArchivos: "FileDialog", GuardarArchivo: "FileDialog", ElegirCarpeta: "FileDialog",
    ElegirCarpetas: "FileDialog"
};
const split = text => text ? text.split(" ") : [];
const sorted = values => [...values].sort();
const fails = (code, fn) => assert.throws(fn, error => error instanceof GuiContractError && error.code === code);

test("GUI: catálogo común conserva la proyección ejecutable y declara los contratos GUI", () => {
    assert.equal(Object.keys(GUI_COMPONENTS).length, 44);
    assert.equal(Object.keys(GUI_FUNCTION_DEFINITIONS).length, 82);
    assert.equal(CLRS_STANDARD_LIBRARY_CONTRACT_NAMES.length, CLRS_STANDARD_LIBRARY_NAMES.length + 82 + Object.keys(TESTING_FUNCTION_DEFINITIONS).length);
    assert.deepEqual(Object.keys(CLRS_STANDARD_LIBRARY_CONTRACT_HELP), CLRS_STANDARD_LIBRARY_CONTRACT_NAMES);
    for (const name of CLRS_STANDARD_LIBRARY_NAMES) {
        assert.equal(CLRS_STANDARD_LIBRARY_CONTRACTS[name], CLRS_STANDARD_LIBRARY[name]);
    }
    for (const [name, definition] of Object.entries(GUI_FUNCTION_DEFINITIONS)) {
        assert.equal(getStandardLibraryDefinition(name), null, "no pertenece a la biblioteca estándar");
        assert.equal(getStandardLibraryContract(name), definition);
        assert.equal(getStandardLibraryCapability(name), "gui");
        assert.equal(definition.requiresGui, true);
        assert.equal(definition.availability, "semantic-and-codegen");
        assert.ok(definition.cost.kind, "Cada función declara un modelo de costo GUI");
        assert.equal(definition.costStatus, "modeled");
        assert.equal(definition.symbolicEffect.kind, "opaque");
        assert.equal(getStandardLibraryContractHelp(name).parameterDetails, definition.parameters);
        assert.equal(getStandardLibraryContractHelp(name).returns, definition.returns);
        assert.match(definition.documentation, /[a-záéíóúñ]/u);
        assert.match(name, /^[A-Z][A-Za-z0-9]*$/u);
        for (const code of definition.errors) { assert.ok(GUI_ERROR_MESSAGES[code], `${name}: ${code}`); }
    }
});

test("GUI: todas las factories tienen firma, tipo, dominio e identidad canónicos", async t => {
    assert.deepEqual(sorted(Object.values(GUI_COMPONENTS).map(component => component.factory.name)), sorted(Object.keys(factories)));
    for (const [name, [type, args]] of Object.entries(factories)) {
        await t.test(name, () => {
            const descriptor = assertGuiArgumentDomains(name, args);
            assert.equal(descriptor.componentType, type);
            assert.equal(GUI_COMPONENTS[type].gtkClass, type === "Menu" ? "Gio.Menu" : `Gtk.${nativeClasses[type] ?? type}`);
            assert.equal(descriptor.returns.type, "void");
            assert.equal(descriptor.returnType, "void");
            assert.equal(descriptor.parameters[0].domain.type, "string");
            assert.equal(descriptor.parameters[0].domain.role, "component-id");
            fails("CLRS_GUI_INVALID_ID", () => assertGuiArgumentDomains(name, [5, ...args.slice(1)]));
            fails("CLRS_GUI_INVALID_ID", () => assertGuiArgumentDomains(name, ["", ...args.slice(1)]));
            fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains(name, args.slice(1)));
            fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains(name, [...args, 1]));
        });
    }
});

test("GUI: propiedades, eventos y acciones coinciden con las fichas normativas", () => {
    for (const [type, component] of Object.entries(GUI_COMPONENTS)) {
        const commonProperties = component.profile !== "resource" ? Object.keys(GUI_WIDGET_PROPERTIES) : [];
        const commonEvents = component.profile !== "resource" ? Object.keys(GUI_WIDGET_EVENTS) : [];
        assert.deepEqual(sorted(Object.keys(component.properties)), sorted([...commonProperties, ...split(specificProperties[type])]), type);
        assert.deepEqual(sorted(Object.keys(component.events)), sorted([...commonEvents, ...split(specificEvents[type])]), type);
        for (const [name, property] of Object.entries(component.properties)) {
            assert.match(name, /^[a-z][a-z_]*$/u);
            assert.equal(property.read, property.access !== "W");
            assert.equal(property.write, property.access !== "R");
            assert.ok(property.gtk);
            assert.ok(property.domain);
        }
    }
    assert.deepEqual(sorted(Object.values(GUI_FUNCTION_DEFINITIONS).filter(definition => definition.kind === "action").map(definition => definition.name)), sorted(Object.keys(actions)));
    for (const [name, types] of Object.entries(actions)) {
        const expected = types === "widget" ? Object.keys(GUI_COMPONENTS).filter(type => !["AlertDialog", "FileDialog", "Tooltip", "Menu", "ContextMenu"].includes(type)) : split(types);
        assert.deepEqual(sorted(getStandardLibraryContract(name).componentTypes), sorted(expected), name);
        for (const type of Object.keys(GUI_COMPONENTS)) {
            if (expected.includes(type)) { assert.ok(requireGuiAction(type, name)); }
            else { fails("CLRS_GUI_ACTION_NOT_SUPPORTED", () => requireGuiAction(type, name)); }
        }
    }
});

test("GUI: capacidades no se infieren de nombres GTK, prototipos ni prefijos de IDs", () => {
    for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty", {}, null]) {
        assert.equal(getStandardLibraryContract(name), null);
        assert.equal(getStandardLibraryContractHelp(name), null);
        fails("CLRS_GUI_PROPERTY_NOT_FOUND", () => requireGuiProperty("Button", name));
        fails("CLRS_GUI_EVENT_NOT_FOUND", () => requireGuiEvent("Button", name));
        fails("CLRS_GUI_ACTION_NOT_SUPPORTED", () => requireGuiAction("Button", name));
    }
    for (const name of ["has-frame", "color_fondo", "css", "child"]) {
        fails("CLRS_GUI_PROPERTY_NOT_FOUND", () => requireGuiProperty("Button", name));
    }
    fails("CLRS_GUI_WRONG_COMPONENT_TYPE", () => requireGuiProperty("constructor", "texto"));
    const sessionA = new Set(["principal"]);
    const sessionB = new Set();
    fails("CLRS_GUI_DUPLICATE_ID", () => assertGuiNewIdentifier("principal", sessionA));
    assert.equal(assertGuiNewIdentifier("principal", sessionB), "principal");
    for (const value of ["boton principal", "x", "window-uno", "__proto__", " "]) {
        assert.equal(assertGuiIdentifier(value), value, "No recortar ni imponer nomenclatura");
    }
    for (const value of [null, undefined, 1, true, {}, [], ""]) {
        fails("CLRS_GUI_INVALID_ID", () => assertGuiIdentifier(value));
    }
    assert.equal(GUI_CONTRACT.identity.inferTypeFromId, false);
});

test("GUI: dominios locales validan sin coerciones ni objetos nativos, y una posición sin valor es NULO", () => {
    const cases = [
        [D.unit, [0, 0.5, 1], [-0.1, 1.1, "0", NaN, Infinity]],
        [D.naturalOrUnset, [-1, 0, 4], [-2, 0.5, "4"]],
        [D.boolean, [true, false], [0, 1, "VERDADERO", null]],
        [D.strings, [[], ["a", ""]], [[1], [null], new Array(2)]],
        [D.menuOptions, [[], ["a", "a", " "]], [[""], ["a", ""], [1], [["a"]], new Array(1), "a", null]],
        [D.date, [[2024, 2, 29], [2026, 9, 9]], [[2026, 2, 29], [2026, 0, 9], [2026, 4, 31], [2026, 9]]],
        [D.time, [[0, 0], [23, 59], [23, 59, 59]], [[24, 0], [0, 60], [0, 0, 60], [-1, 0], [9.5, 0], ["9", 0], [9], [], [1, 2, 3, 4], "09:05", null]],
        [D.filters, [[], [["Texto", ["*.txt"]]]], [["Texto", ["*.txt"]], [["Texto", [1]]], [["Texto", [], "extra"]]]],
        [D.rows, [[], [["Ana", 24, true, null]], [new Array(2)]], [[{}], [[[1]]], new Array(1)]],
        [D.nodes, [[], [["a", null, "A"], Object.assign(new Array(3), { 0: "b", 2: "B" })]], [[["a", "b", "A"]], [Object.assign(new Array(3), { 0: "a" })]]],
        [D.string, ["", "á\n"], ["a\0b", null]],
        [D.selectionValue, [-1, 0, [0, 2]], [null, [-1], "unica", 1.5]],
        [D.selection, ["ninguno", "multiple"], [-1, [0], "single"]]
    ];
    for (const [domain, positives, negatives] of cases) {
        for (const value of positives) { assert.equal(isGuiValueInDomain(value, domain), true, JSON.stringify(value)); }
        for (const value of negatives) { assert.equal(isGuiValueInDomain(value, domain), false, JSON.stringify(value)); }
    }
    const cyclic = []; cyclic.push(cyclic);
    assert.equal(isGuiValueInDomain(cyclic, D.value), false);
    assert.equal(isGuiValueInDomain({ gtk: true }, D.value), false);
    const shared = [1];
    assert.equal(isGuiValueInDomain([shared, shared], D.value), true);
    fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains("CampoNumerico", ["n", 10, 0, 1]));
    fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains("Deslizador", ["n", "horizontal", 0, 10, 0]));
    assertGuiArgumentDomains("Colocar", ["g", "hijo", 0, 3, 1, 1]);
    for (const [column, row] of [[-1, 0], [0, -1], [0.5, 0]]) {
        fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains("Colocar", ["g", "hijo", column, row, 1, 1]));
    }
    fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains("Colocar", ["g", "hijo", 0, 0, 0, 1]));
    for (const title of ["", null, 1]) {
        fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains("AgregarSeccion", ["p", title, "hijo"]));
    }
    fails("CLRS_GUI_INVALID_ID", () => assertGuiArgumentDomains("AgregarSeccion", ["p", "Título", ""]));
    for (const [name, second] of [["Menu", "Título"], ["MenuContextual", "destino"]]) {
        assertGuiArgumentDomains(name, ["m", second, []]);
        for (const options of [[""], [1], "Abrir", null]) { fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains(name, ["m", second, options])); }
    }
    fails("CLRS_GUI_INVALID_ID", () => assertGuiArgumentDomains("MenuContextual", ["m", "", []]));
    assertGuiArgumentDomains("MigasPan", ["m", []]);
    for (const route of [["Inicio", ""], [1], "Inicio", null]) { fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains("MigasPan", ["m", route])); }
    for (const args of [["b"], ["b", "diagonal"], ["b", "horizontal", 0]]) { fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains("BarraDesplazamiento", args)); }
    assert.deepEqual(GUI_FUNCTION_DEFINITIONS.BarraDesplazamiento.constraints.map(({ kind }) => kind), ["unique-id"], "sus límites no son argumentos");
    assertGuiArgumentDomains("Dialogo", ["d", "", null]);
    for (const owner of ["", 5]) { fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains("Dialogo", ["d", "Título", owner])); }
});

test("GUI: lectura, escritura y reglas contextuales se distinguen del dominio local", () => {
    fails("CLRS_GUI_PROPERTY_READ_ONLY", () => assertGuiPropertyDomain("Spinner", "activo", true));
    fails("CLRS_GUI_PROPERTY_WRITE_ONLY", () => requireGuiProperty("Image", "archivo"));
    fails("CLRS_GUI_PROPERTY_NOT_FOUND", () => requireGuiProperty("Button", "progreso"));
    assertGuiPropertyDomain("ProgressBar", "progreso", 0.5);
    fails("CLRS_GUI_INVALID_PROPERTY_VALUE", () => assertGuiPropertyDomain("ProgressBar", "progreso", 2));
    assertGuiPropertyDomain("ListBox", "seleccion", null, "read");
    fails("CLRS_GUI_INVALID_PROPERTY_VALUE", () => assertGuiPropertyDomain("ListBox", "seleccion", null));
    fails("CLRS_GUI_PROPERTY_NOT_FOUND", () => requireGuiProperty("CheckButton", "grupo"));
    fails("CLRS_GUI_PROPERTY_READ_ONLY", () => assertGuiPropertyDomain("RadioButton", "grupo", "otro"));
    fails("CLRS_GUI_PROPERTY_NOT_FOUND", () => requireGuiProperty("RadioButton", "indeterminado"));
    fails("CLRS_GUI_INVALID_ARGUMENT", () => assertGuiArgumentDomains("BotonRadio", ["r", "Texto", ""]));
    for (const type of Object.keys(GUI_COMPONENTS)) { fails("CLRS_GUI_PROPERTY_NOT_FOUND", () => requireGuiProperty(type, "ayuda")); }
    fails("CLRS_GUI_PROPERTY_READ_ONLY", () => assertGuiPropertyDomain("Tooltip", "destino", "otro"));
    fails("CLRS_GUI_PROPERTY_NOT_FOUND", () => requireGuiProperty("Tooltip", "visible"));
    fails("CLRS_GUI_INVALID_ID", () => assertGuiArgumentDomains("AyudaEmergente", ["a", "", "Texto"]));
    for (const level of [1, 2, 3]) { assertGuiPropertyDomain("Heading", "nivel", level); }
    for (const level of [0, 4, 1.5, "1", null]) {
        fails("CLRS_GUI_INVALID_PROPERTY_VALUE", () => assertGuiPropertyDomain("Heading", "nivel", level));
    }
    fails("CLRS_GUI_INVALID_PROPERTY_VALUE", () => assertGuiPropertyDomain("Badge", "posicion", "centro"));
    for (const type of ["Tabs", "Accordion"]) { fails("CLRS_GUI_PROPERTY_READ_ONLY", () => assertGuiPropertyDomain(type, "cantidad", 1)); }
    fails("CLRS_GUI_PROPERTY_READ_ONLY", () => assertGuiPropertyDomain("MenuBar", "cantidad", 1));
    fails("CLRS_GUI_PROPERTY_READ_ONLY", () => assertGuiPropertyDomain("ContextMenu", "destino", "otro"));
    for (const type of ["Menu", "ContextMenu"]) {
        assertGuiPropertyDomain(type, "opciones", []);
        fails("CLRS_GUI_INVALID_PROPERTY_VALUE", () => assertGuiPropertyDomain(type, "opciones", ["Abrir", ""]));
        fails("CLRS_GUI_PROPERTY_NOT_FOUND", () => requireGuiProperty(type, "visible"));
        fails("CLRS_GUI_EVENT_NOT_FOUND", () => requireGuiEvent(type, "clic"));
    }
    fails("CLRS_GUI_EVENT_NOT_FOUND", () => requireGuiEvent("MenuBar", "opcion_activada"));
    fails("CLRS_GUI_PROPERTY_READ_ONLY", () => assertGuiPropertyDomain("Breadcrumbs", "actual", "Inicio"));
    fails("CLRS_GUI_EVENT_NOT_FOUND", () => requireGuiEvent("Toolbar", "clic"));
    for (const name of ["paso", "pagina"]) {
        for (const value of [0, -1, "1"]) { fails("CLRS_GUI_INVALID_PROPERTY_VALUE", () => assertGuiPropertyDomain("Scrollbar", name, value)); }
    }
    assertGuiPropertyDomain("Tree", "datos", []); assertGuiPropertyDomain("Tree", "datos", [["a", null, "A"], ["b", null, ""], ["c", "a", "A"]]);
    for (const data of [[["a", null, "A"], ["a", null, "B"]], [["a", "b", "A"], ["b", null, "B"]], [["a", "a", "A"]], [["", null, "A"]], [["a", null]], [["a", null, 1]]]) {
        fails("CLRS_GUI_INVALID_PROPERTY_VALUE", () => assertGuiPropertyDomain("Tree", "datos", data));
    }
    for (const [name, value] of [["seleccion", ""], ["seleccion", 0], ["expandidos", [""]], ["expandidos", "a"]]) {
        fails("CLRS_GUI_INVALID_PROPERTY_VALUE", () => assertGuiPropertyDomain("Tree", name, value));
    }
    fails("CLRS_GUI_PROPERTY_READ_ONLY", () => assertGuiPropertyDomain("Dialog", "padre", null));
    for (const name of ["decorada", "cerrable", "ocultar_al_cerrar", "maximizada"]) { fails("CLRS_GUI_PROPERTY_NOT_FOUND", () => requireGuiProperty("Dialog", name)); }
    assert.deepEqual(requireGuiProperty("ToggleButton", "grupo").domain.oneOf[0].componentTypes, ["ToggleButton"]);
    assert.equal(requireGuiProperty("PasswordEntry", "texto").sensitive, true);
    assert.equal(GUI_COMPONENTS.Window.children.capacity, "single");
    assert.equal(GUI_COMPONENTS.ScrolledWindow.children.capacity, "single");
    assert.equal(GUI_COMPONENTS.Box.children.capacity, "multiple");
    assert.deepEqual(GUI_COMPONENTS.Toolbar.children.accepts, ["Button", "ToggleButton", "LinkButton", "Separator"]);
    assert.equal(getStandardLibraryContract("Anexar").constraints[0].noImplicitReparent, true);
    assert.ok(GUI_COMPONENTS.ColumnView.constraints.some(rule => rule.kind === "row-width"));
    assert.ok(GUI_COMPONENTS.ListBox.constraints.some(rule => rule.kind === "selection-by-mode"));
    assert.ok(GUI_COMPONENTS.DropDown.constraints.some(rule => rule.kind === "model-index"));
    assert.ok(GUI_COMPONENTS.AlertDialog.constraints.some(rule => rule.property === "boton_cancelar"));
    assert.ok(GUI_COMPONENTS.FileDialog.constraints.some(rule => rule.property === "filtro_predeterminado"));
});

test("GUI: perfil, relación, avisos y costos se declaran por componente y son coherentes", () => {
    const { profiles, relations } = GUI_CONTRACT;
    const profileOf = type => GUI_COMPONENTS[type].profile;
    const types = profile => Object.keys(GUI_COMPONENTS).filter(type => profileOf(type) === profile);
    assert.deepEqual(types("window"), ["Window", "ApplicationWindow", "Dialog"]);
    assert.deepEqual(types("resource"), ["AlertDialog", "FileDialog", "Tooltip", "Menu", "ContextMenu"]);
    assert.deepEqual(Object.keys(GUI_COMPONENTS).filter(type => GUI_COMPONENTS[type].owner), ["Dialog"]);

    for (const [type, component] of Object.entries(GUI_COMPONENTS)) {
        assert.ok(Object.hasOwn(profiles, component.profile), type);
        const attaches = ["Contener", "Anexar", "Preponer", "Colocar", "AgregarSeccion"].filter(name => Object.hasOwn(component.actions, name));
        assert.equal(component.children !== null, attaches.length > 0, `${type}: quien declara hijos los puede recibir`);
        assert.equal(component.children !== null, Object.hasOwn(component.actions, "Quitar"), type);
        if (component.children) {
            const { relation, capacity, accepts } = component.children;
            assert.ok(Object.hasOwn(relations, relation), type);
            assert.equal(capacity, attaches.includes("Contener") ? "single" : "multiple", type);
            for (const accepted of accepts === relations[relation].related ? types(accepts) : accepts) {
                assert.equal(profileOf(accepted), relations[relation].related, `${type} → ${accepted}`);
            }
        }
        if (component.anchor) {
            // El destino se nombra al crear el componente y no cambia.
            const { relation, argument, accepts } = component.anchor;
            assert.equal(relations[relation].changesParent, false, type);
            assert.equal(accepts, relations[relation].related, type);
            assert.equal(component.profile, "resource", type);
            const { name, domain } = component.factory.parameters[argument];
            assert.equal(domain.componentCapability, "widget", type);
            assert.equal(requireGuiProperty(type, name).write, false, type);
            assert.ok(GUI_FUNCTION_DEFINITIONS[component.factory.name].errors.includes("CLRS_GUI_TARGET_CONFLICT"), type);
        }
        if (component.anchor || component.owner) {
            for (const code of ["CLRS_GUI_COMPONENT_NOT_FOUND", "CLRS_GUI_WRONG_COMPONENT_TYPE"]) {
                assert.ok(GUI_FUNCTION_DEFINITIONS[component.factory.name].errors.includes(code), `${type}: ${code}`);
            }
        }
        if (component.owner) {
            // La ventana padre también se nombra al crear el diálogo y no cambia.
            const { relation, argument, accepts } = component.owner;
            assert.deepEqual([relations[relation].changesParent, relations[relation].related], [false, accepts], type);
            assert.equal(component.profile, "window", type);
            const { name, domain } = component.factory.parameters[argument];
            assert.equal(domain.oneOf[0].componentCapability, accepts, type);
            assert.equal(requireGuiProperty(type, name).write, false, type);
        }
        for (const [name, event] of Object.entries(component.events)) {
            const label = `${type}.${name}`;
            const { kind, properties } = event.payload;
            assert.equal(event.notifies === "response", event.returnPolicy === "synchronous-boolean", label);
            if (event.notifies === "state") { assert.ok(["properties", "selected-option"].includes(kind), label); }
            if (kind === "selected-option") {
                const [selection, options] = properties.map(property => requireGuiProperty(type, property, "read").domain);
                assert.deepEqual(event.parameters.slice(1).map(parameter => parameter.domain), [selection, D.nullableString], label);
                assert.equal(options, D.strings, label);
            }
            if (kind !== "properties") { continue; }
            // El dominio de cada argumento es el de la propiedad que entrega.
            assert.equal(properties.length, event.parameters.length - 1, label);
            properties.forEach((property, index) => {
                const { domain, readDomain } = requireGuiProperty(type, property, "read");
                assert.deepEqual(event.parameters[index + 1].domain, readDomain ?? domain, `${label}(${property})`);
            });
        }
    }
});

test("GUI: el inventario de la biblioteca 3.0.0 coincide con el catálogo disponible", async () => {
    const design = await readFile(new URL("../docs/gui/library-3.0.md", import.meta.url), "utf8");
    const rows = [...design.matchAll(/^\| (\d+) \| `(\w+)` \| (?:`(\w+)`|(nuevo))? ?\| `(\w+)` \| ([^|]+) \| (\w+) \| ([^|]+) \|\r?$/gmu)]
        .map(([, number, name, previous, added, type, , profile, status]) =>
            ({ number: Number(number), name, previous, added: added === "nuevo", type, profile, status }));

    assert.deepEqual(rows.map(row => row.number), Array.from({ length: 44 }, (_, index) => index + 1));
    assert.equal(new Set(rows.map(row => row.name)).size, 44);
    assert.equal(new Set(rows.map(row => row.type)).size, 44);
    assert.deepEqual([rows.filter(row => row.previous).length, rows.filter(row => row.added).length], [7, 20]);

    const names = { visual: "visual", ventana: "window", recurso: "resource" };
    const available = rows.filter(row => !row.status.startsWith("pendiente"));
    assert.deepEqual(sorted(available.map(row => row.type)), sorted(Object.keys(GUI_COMPONENTS)));
    for (const row of available) {
        const component = GUI_COMPONENTS[row.type];
        assert.equal(component.factory.name, row.name);
        assert.equal(component.profile, names[row.profile], row.name);
    }
});

test("GUI: callbacks declaran normalización, mecanismo real y retorno síncrono", () => {
    for (const component of Object.values(GUI_COMPONENTS)) {
        for (const [name, event] of Object.entries(component.events)) {
            assert.equal(event.parameters[0].domain.role, "component-id");
            assert.equal(event.connectOnDemand, true);
            assert.ok(event.backend.members.length);
            assert.equal(event.allowsAsyncCallback, !["cerrar", "activar_enlace", "tecla_presionada"].includes(name));
        }
    }
    assert.equal(requireGuiEvent("TextView", "cambio").backend.kind, "buffer-signal");
    assert.equal(requireGuiEvent("DropDown", "seleccion_cambiada").backend.kind, "notify");
    assert.equal(requireGuiEvent("Calendar", "fecha_cambiada").backend.kind, "synthesized-signals");
    assert.equal(requireGuiEvent("ColumnView", "seleccion_cambiada").backend.kind, "selection-model-signal");
    assert.equal(requireGuiEvent("Button", "presionado").backend.kind, "gesture-click");
    assert.equal(requireGuiEvent("Window", "cerrar").returnPolicy, "synchronous-boolean");
    for (const value of ["AL_CLIC", () => {}, null, { name: "AL_CLIC" }]) {
        fails("CLRS_GUI_INVALID_CALLBACK", () => assertGuiArgumentDomains("Conectar", ["b", "clic", value]));
    }
    const resolvedSymbol = {};
    assertGuiArgumentDomains("Conectar", ["b", "clic", resolvedSymbol], {
        isFunctionReference: value => value === resolvedSymbol
    });
    assert.equal(D.functionReference.specialArgumentOnly, true);
    assert.equal(GUI_CONTRACT.callback.firstClassFunctions, false);
});

test("GUI: diálogos no heredan widgets y cancelación no es error ni acceso al filesystem", () => {
    for (const type of ["AlertDialog", "FileDialog"]) {
        assert.equal(GUI_COMPONENTS[type].profile, "resource");
        assert.deepEqual(GUI_COMPONENTS[type].events, {});
        fails("CLRS_GUI_PROPERTY_NOT_FOUND", () => requireGuiProperty(type, "visible"));
        fails("CLRS_GUI_ACTION_NOT_SUPPORTED", () => requireGuiAction(type, "Mostrar"));
    }
    for (const [name, value] of [["ElegirAlerta", -1], ["AbrirArchivo", null], ["GuardarArchivo", null],
        ["ElegirCarpeta", null], ["AbrirArchivos", []], ["ElegirCarpetas", []]]) {
        const definition = getStandardLibraryContract(name);
        assert.equal(definition.asynchronous, true);
        assert.deepEqual(definition.cancellation.value, value);
        assert.equal(isGuiValueInDomain(value, definition.returns), true);
        assert.equal(definition.fileSystemEffect, "none");
        assertGuiArgumentDomains(name, ["dialogo", null]);
        assert.deepEqual(definition.parameters[1].domain.oneOf[0].componentCapability, "toplevel");
    }
    assert.equal(getStandardLibraryContract("MostrarAlerta").asynchronous, false);
    assert.deepEqual(requireGuiAction("Spinner", "Parar"), ["GtkSpinner.stop"]);
});

test("GUI: tema global, dependencias fijadas y contratos profundamente inmutables", () => {
    assert.equal(NODE_GTK_RUNTIME_DEPENDENCY.version, "4.1.1");
    assert.equal(NODE_GTK_RUNTIME_DEPENDENCY.minimumGtkVersion, "4.10");
    assert.deepEqual(NODE_GTK_RUNTIME_DEPENDENCY.supportedNodeMajors, [22, 24, 26]);
    assert.equal(NODE_GTK_RUNTIME_DEPENDENCY.installSystemPackages, false);
    assert.equal(GUI_CONTRACT.theme.overrideGtkByDefault, false);
    assert.equal(GUI_CONTRACT.theme.systemMode, "restore-initial-preference");
    assert.equal(GUI_CONTRACT.theme.preserveExplicitThemeName, true);
    assert.equal(GUI_CONTRACT.theme.publicCss, false);
    for (const mode of GUI_ENUMS.themeMode) { assertGuiArgumentDomains("EstablecerModoTema", [mode]); }
    assertGuiArgumentDomains("EstablecerTema", ["Tema nuevo sin enum"]);
    fails("CLRS_GUI_INVALID_THEME_MODE", () => assertGuiArgumentDomains("EstablecerModoTema", ["dark"]));
    fails("CLRS_GUI_INVALID_THEME_NAME", () => assertGuiArgumentDomains("EstablecerTema", [""]));
    fails("CLRS_GUI_INVALID_THEME_NAME", () => assertGuiArgumentDomains("EstablecerTema", [5]));
    const visit = value => {
        if (value && typeof value === "object") {
            assert.equal(Object.isFrozen(value), true);
            Object.values(value).forEach(visit);
        }
    };
    [GUI_CONTRACT, GUI_COMPONENTS, GUI_FUNCTION_DEFINITIONS, GUI_ENUMS, D,
        NODE_GTK_RUNTIME_DEPENDENCY, GUI_ERROR_MESSAGES, CLRS_STANDARD_LIBRARY_CONTRACT_HELP].forEach(visit);
});

test("GUI: códigos estables en español y pruebas incluidas sin instalar GTK", async () => {
    for (const code of Object.keys(GUI_ERROR_MESSAGES)) {
        const error = new GuiContractError(code);
        assert.equal(error.code, code);
        assert.match(error.message, /[a-záéíóúñ]/u);
        assert.equal(error.message.includes("node_modules"), false);
    }
    const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    assert.equal(packageJson.dependencies?.["node-gtk"], undefined);
    assert.equal(packageJson.devDependencies?.["node-gtk"], undefined);
});

test("GUI: cada requisito de los documentos nombra la prueba y el módulo que lo cumplen", async () => {
    const matrix = JSON.parse(await readFile(new URL("./fixtures/gui/contract-traceability.v1.json", import.meta.url), "utf8"));
    const suite = await readFile(new URL("./gui.contract.test.js", import.meta.url), "utf8");
    assert.equal(matrix.schemaVersion, 1);
    assert.deepEqual(matrix.sources, [
        "docs/gui/architecture.md", "docs/gui/runtime-pipeline.md", "docs/gui/javascript-export.md", "docs/gui/api-catalog.md"
    ]);
    for (const source of matrix.sources) { await readFile(new URL(`../${source}`, import.meta.url)); }
    const ids = new Set();
    for (const requirement of matrix.requirements) {
        assert.equal(ids.has(requirement.id), false);
        ids.add(requirement.id);
        assert.ok(matrix.sources.includes(requirement.source));
        assert.ok(requirement.sections.length > 0);
        if (["contract-tested", "compiler-tested", "dependency-tested", "runtime-tested"].includes(requirement.status)) {
            const source = requirement.testFile
                ? await readFile(new URL(`../${requirement.testFile}`, import.meta.url), "utf8") : suite;
            assert.ok(source.includes(`test("${requirement.test}"`), requirement.id);
            await readFile(new URL(`../${requirement.implementation}`, import.meta.url));
            if (requirement.status === "runtime-tested") {
                const evidence = JSON.parse(await readFile(new URL(`../${requirement.evidence}`, import.meta.url), "utf8"));
                assert.equal(evidence.ok, true);
                assert.ok(evidence.notValidated.length > 0);
                assert.ok(requirement.evidenceCheck);
                assert.ok(evidence.checks.includes(requirement.evidenceCheck));
            }
        } else if (requirement.status === "native-validated") {
            await readFile(new URL(`../${requirement.implementation}`, import.meta.url));
            const evidence = JSON.parse(await readFile(new URL(`../${requirement.evidence}`, import.meta.url), "utf8"));
            assert.equal(evidence.native.ok, true);
            assert.equal(evidence.generated.ok, true);
            assert.equal(evidence.native.binding, NODE_GTK_RUNTIME_DEPENDENCY.version);
            assert.ok(evidence.native.checks.includes("synchronous-close-link-key-return"));
            assert.ok(evidence.notValidated.length > 0);
        } else {
            assert.equal(requirement.status, "deferred");
            assert.ok(requirement.blocks.every(block => block > 1 && block <= 14));
            assert.ok(requirement.reason.length > 0);
        }
    }
});
