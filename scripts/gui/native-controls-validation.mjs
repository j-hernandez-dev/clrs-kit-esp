import assert from "node:assert/strict";
import { getGuiRuntimeFactorySource } from "../../src/runtime/gui/GuiRuntimeSource.js";
import { GUI_COMPONENTS } from "../../src/standard-library/gui/GuiComponentCatalog.js";
import { invokeGuiCallback } from "../../src/compiler/gui/GuiCallbackBridge.js";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { JavaScriptGenerator } from "../../src/compiler/JavaScriptGenerator.js";

const watchdog = setTimeout(() => { console.error("Controles: tiempo agotado"); process.exit(1); }, 20000);
// La preparación de fixtures no es código CLRS; la E/S con GTK activo se prueba en validate-events.
const temporary = await mkdtemp(path.join(tmpdir(), "clrs-gui-controls-"));
const imagePath = path.join(temporary, "imagen.png");
await writeFile(imagePath, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"));
const binding = await import(process.argv[2]);
const Gtk = binding.default.require("Gtk", "4.0");
const factory = Function(`return (${getGuiRuntimeFactorySource()})`)();
if (process.env.CLRS_GUI_VALIDATION_TRACE === "1") { console.error("before-factory"); }
const session = await factory(binding, { programKey: "controls-native-validation", invokeCallback: invokeGuiCallback });
if (process.env.CLRS_GUI_VALIDATION_TRACE === "1") { console.error("after-factory"); }
const call = (name, ...args) => session.invoke(name, args);
const checks = [];
const recordCheck = name => { checks.push(name); if (process.env.CLRS_GUI_VALIDATION_TRACE === "1") { console.error(name); } };
try {
    const inputs = {
        Label: ["<b>Texto literal</b>"], Entry: [], PasswordEntry: [], TextView: [], Button: ["Aceptar"], CheckButton: ["Opción"],
        ToggleButton: ["Alternar"], LinkButton: ["https://example.invalid", "Enlace"], SpinButton: [0, 100, 1], Scale: ["horizontal", 0, 100, 1],
        ProgressBar: [], Spinner: [], DropDown: [["Uno", "Dos"]], Calendar: [], Image: [imagePath],
        ListBox: [], ColumnView: [["Nombre", "Edad", "Activo"]],
        RadioButton: ["Opción", "grupo"], Switch: [],
        Group: ["Grupo"], Expander: ["Más"], Separator: ["horizontal"], Heading: ["<b>Título</b>"], Badge: ["3"],
        TimePicker: [], ComboBox: [["Uno", "Dos", "Uno"]], Tabs: [], Accordion: [],
        Breadcrumbs: [["Inicio", "Aquí"]], Scrollbar: ["horizontal"], Tree: []
    };
    const elsewhere = ["Window", "ApplicationWindow", "Box", "Grid", "ScrolledWindow", "Dialog", "MenuBar", "Toolbar"];
    assert.deepEqual([...Object.keys(inputs), ...elsewhere].sort(), Object.values(GUI_COMPONENTS)
        .filter(component => component.profile !== "resource").map(component => component.type).sort(),
    "Un control nuevo debe entrar en este ensayo");
    for (const [type, args] of Object.entries(inputs)) {
        if (process.env.CLRS_GUI_VALIDATION_TRACE === "1") { console.error("create:" + type); }
        call(GUI_COMPONENTS[type].factory.name, type, ...args);
        for (const [name, descriptor] of Object.entries(GUI_COMPONENTS[type].properties)) {
            if (!descriptor.read) { continue; }
            call("Obtener", type, name);
        }
    }
    recordCheck("native-controls-and-readable-properties");
    const values = {
        Label: { texto: "<i>Literal</i>", seleccionable: true, modo_ajuste: "palabra_caracter", justificacion: "derecha", elipsis: "fin", ancho_caracteres: 10 },
        Entry: { texto: "Entrada ñ", marcador: "Pista", editable: false, longitud_maxima: 50, ancho_caracteres: 20, alineacion_texto: 0.5, marco: false },
        PasswordEntry: { texto: "dato-local-de-ensayo", marcador: "Clave", editable: true, mostrar_revelar: true, activar_predeterminado: true },
        TextView: { texto: "Línea 1\nLínea ñ", editable: false, modo_ajuste: "palabra", monoespaciado: true, acepta_tabulador: false, cursor_visible: false, sobrescritura: true },
        Button: { texto: "Nuevo", marco: false }, CheckButton: { texto: "Nueva", activo: true, indeterminado: true },
        ToggleButton: { texto: "Nuevo", marco: false, activo: true }, LinkButton: { texto: "Sin abrir", uri: "https://example.invalid/test", visitado: true, marco: false },
        SpinButton: { minimo: -10, maximo: 150, paso: 2, valor: 12, decimales: 2, solo_numeros: true, ajustar_saltos: false, ciclico: true },
        Scale: { minimo: -10, maximo: 150, paso: 2, valor: 12, decimales: 2, orientacion: "vertical", mostrar_valor: true,
            posicion_valor: "arriba", mostrar_origen: false, invertido: true },
        ProgressBar: { orientacion: "vertical", progreso: 0.5, texto: "Mitad", mostrar_texto: true, invertido: true, paso_pulso: 0.2 },
        DropDown: { busqueda: true, mostrar_flecha: false }, Calendar: { mostrar_dias_semana: false, mostrar_encabezado: false, mostrar_numeros_semana: true },
        Image: { tamano_pixel: 30 },
        ListBox: { activar_un_clic: false, separadores: true },
        ColumnView: { reordenable: false, separadores_filas: true, separadores_columnas: true, activar_un_clic: true, seleccion_arrastre: true },
        RadioButton: { texto: "Nueva", activo: true }, Switch: { activo: true },
        Group: { titulo: "" }, Expander: { titulo: "_Otro <b>", expandido: true }, Separator: { orientacion: "vertical" },
        Heading: { texto: "<i>Literal</i>", nivel: 3 }, Badge: { texto: "", posicion: "inicio" },
        TimePicker: { valor: [23, 59, 58] }, ComboBox: { marcador: "Pista", texto: "Texto <b>libre</b>", seleccion: 2 },
        Breadcrumbs: { ruta: ["Inicio", "Datos_1 <b>", "Datos_1 <b>"] },
        Scrollbar: { minimo: -10, maximo: 150, paso: 2, pagina: 25, valor: 150, orientacion: "vertical" },
        Tree: { datos: [["a", null, "Uno_1 <b>"], ["b", "a", "Dos"], ["c", "b", "Dos"], ["d", null, ""]], expandidos: ["b"], seleccion: "a" }
    };
    for (const [type, properties] of Object.entries(values)) {
        for (const [name, value] of Object.entries(properties)) {
            call("Establecer", type, name, value);
            assert.deepEqual(call("Obtener", type, name), value, `${type}.${name}`);
        }
    }
    for (const [id, property] of [["PasswordEntry", "marcador"], ["Entry", "marcador"], ["ComboBox", "marcador"], ["ProgressBar", "texto"],
        ["Button", "icono"], ["ToggleButton", "icono"], ["LinkButton", "icono"], ["Image", "icono"]]) {
        call("Establecer", id, property, null);
        assert.equal(call("Obtener", id, property), null);
    }
    recordCheck("curated-properties-text-buffers-enums-and-null");
    call("Establecer", "TimePicker", "valor", [9, 5]);
    assert.deepEqual(call("Obtener", "TimePicker", "valor"), [9, 5]);
    assert.throws(() => call("Establecer", "TimePicker", "valor", [24, 0]), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    assert.deepEqual(["texto", "seleccion"].map(name => call("Obtener", "ComboBox", name)), ["Uno", 2]);
    call("Establecer", "ComboBox", "opciones", ["Tres", "Uno"]); assert.equal(call("Obtener", "ComboBox", "seleccion"), 1);
    call("Establecer", "ComboBox", "opciones", []);
    assert.deepEqual(["texto", "seleccion", "opciones"].map(name => call("Obtener", "ComboBox", name)), ["Uno", -1, []]);
    recordCheck("time-shape-and-combo-text-selection-agreement");
    call("LimpiarImagen", "Image");
    call("Establecer", "Image", "archivo", imagePath);
    call("Establecer", "Image", "tamano_pixel", 32);
    assert.equal(call("Obtener", "Image", "tamano_pixel"), 32);
    recordCheck("image-file-clear-reload-without-media");
    call("Establecer", "DropDown", "seleccion", 1);
    call("Establecer", "DropDown", "opciones", ["Primera", "Segunda", "Tercera"]);
    assert.equal(call("Obtener", "DropDown", "valor"), "Segunda");
    call("Establecer", "DropDown", "opciones", ["Única"]);
    assert.equal(call("Obtener", "DropDown", "seleccion"), -1);
    assert.equal(call("Obtener", "DropDown", "valor"), null);
    call("Establecer", "DropDown", "opciones", []);
    assert.deepEqual(call("Obtener", "DropDown", "opciones"), []);
    call("Establecer", "ColumnView", "datos", [["Ana", 24, true], ["Luis", null, false]]);
    for (const id of ["Label", "Button", "Entry"]) { call("Anexar", "ListBox", id); }
    for (const id of ["ListBox", "ColumnView"]) {
        for (const [mode, selection] of [["unica", 1], ["multiple", [0, 1]], ["explorar", 0], ["explorar", -1]]) {
            call("Establecer", id, "modo_seleccion", mode); call("Establecer", id, "seleccion", selection);
            assert.deepEqual(call("Obtener", id, "seleccion"), selection, `${id}:${mode}`);
        }
        call("Establecer", id, "modo_seleccion", "ninguno");
        assert.equal(call("Obtener", id, "seleccion"), null);
    }
    call("Quitar", "ListBox", "Button"); call("Preponer", "ListBox", "Button");
    call("Establecer", "ColumnView", "columnas", ["Persona", "Años", "Estado"]);
    call("AnexarFila", "ColumnView", ["Eva", 19, null]); call("QuitarFila", "ColumnView", 0);
    assert.deepEqual(call("Obtener", "ColumnView", "datos"), [["Luis", null, false], ["Eva", 19, null]]);
    assert.throws(() => call("Establecer", "ColumnView", "columnas", ["No compatible"]), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    recordCheck("real-string-models-selection-modes-row-width-and-listbox-wrapper");
    call("BotonAlternable", "otherToggle", "Otro");
    call("Establecer", "otherToggle", "grupo", "ToggleButton");
    call("Establecer", "otherToggle", "activo", true);
    assert.equal(call("Obtener", "ToggleButton", "activo"), false);
    call("Establecer", "otherToggle", "grupo", null);
    assert.equal(call("Obtener", "otherToggle", "grupo"), null);
    // Dos grupos independientes; RadioButton ya pertenece a "grupo" y está activo.
    call("BotonRadio", "sameGroup", "Misma", "grupo"); call("BotonRadio", "otherGroup", "Otra", "otro");
    call("Establecer", "otherGroup", "activo", true); assert.equal(call("Obtener", "RadioButton", "activo"), true);
    call("Establecer", "sameGroup", "activo", true);
    assert.deepEqual(["RadioButton", "sameGroup", "otherGroup"].map(id => call("Obtener", id, "activo")), [false, true, true]);
    call("Establecer", "sameGroup", "activo", false);
    assert.deepEqual(["RadioButton", "sameGroup", "otherGroup"].map(id => call("Obtener", id, "activo")), [false, false, true]);
    recordCheck("radio-groups-exclude-only-their-members");
    for (const type of Object.keys(inputs)) {
        assert.equal(call("Obtener", type, "cursor"), null);
        for (const cursor of ["normal", "puntero", "texto", "espera", "cruz", "mover", "prohibido", null]) {
            call("Establecer", type, "cursor", cursor); assert.equal(call("Obtener", type, "cursor"), cursor);
        }
    }
    recordCheck("curated-cursor-on-every-control");
    // Un expansor cerrado saca a su hijo del árbol de GTK, pero no de CLRS.
    call("Ventana", "pieces", "CLRS · composición (cierre automático)"); call("Caja", "column", "vertical", 4);
    call("Contener", "pieces", "column");
    call("Grupo", "group", ""); call("Expandible", "section", "Más"); call("Insignia", "badge", "3");
    call("Caja", "inside", "vertical", 0); call("CampoEntrada", "kept"); call("Boton", "inbox", "Mensajes");
    for (const id of ["group", "section", "badge"]) { call("Anexar", "column", id); }
    call("Contener", "group", "inside"); call("Contener", "section", "kept"); call("Contener", "badge", "inbox");
    call("Establecer", "kept", "texto", "Se conserva"); call("Mostrar", "pieces");
    for (const open of [true, false, true]) {
        call("Establecer", "section", "expandido", open);
        await new Promise(resolve => setTimeout(resolve, 20));
        assert.equal(call("Obtener", "kept", "texto"), "Se conserva");
        assert.throws(() => call("Anexar", "inside", "kept"), { code: "CLRS_GUI_PARENT_CONFLICT" });
    }
    call("Establecer", "section", "expandido", false);
    call("Quitar", "section", "kept"); call("Anexar", "inside", "kept");
    call("Quitar", "badge", "inbox"); call("Anexar", "inside", "inbox"); call("Contener", "section", "Heading");
    recordCheck("group-expander-and-badge-own-one-child");
    // Sus índices se ajustan al quitar secciones, y ocultar un contenido no retira la suya.
    for (const [type, first, middle] of [["Tabs", 0, 1], ["Accordion", -1, -1]]) {
        const id = name => `${type}-${name}`, state = () => ["cantidad", "seleccion"].map(name => call("Obtener", type, name));
        call("Anexar", "column", type);
        for (const name of ["a", "b", "c"]) { call("Etiqueta", id(name), name); call("AgregarSeccion", type, `_${name} <b>`, id(name)); }
        assert.deepEqual(state(), [3, first], type);
        call("Establecer", type, "seleccion", 2); assert.deepEqual(state(), [3, 2]);
        call("Ocultar", id("c")); assert.deepEqual(state(), [3, 2]);
        call("Quitar", type, id("a")); assert.deepEqual(state(), [2, 1]);
        call("AgregarSeccion", type, "Otra vez", id("a")); assert.deepEqual(state(), [3, 1]);
        call("Quitar", type, id("c")); assert.deepEqual(state(), [2, middle], type);
        assert.throws(() => call("Establecer", type, "seleccion", 2), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.throws(() => call("Establecer", "Tabs", "seleccion", -1), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    recordCheck("tabs-and-accordion-sections-and-indices");
    call("AyudaEmergente", "hint", "kept", "Texto <b>literal</b>");
    call("AyudaEmergente", "linkHint", "LinkButton", "En lugar de la dirección");
    call("AyudaEmergente", "windowHint", "pieces", "Ventana");
    call("Establecer", "hint", "habilitado", false); call("Establecer", "hint", "texto", "Otro");
    assert.deepEqual(["destino", "texto", "habilitado"].map(name => call("Obtener", "hint", name)), ["kept", "Otro", false]);
    assert.throws(() => call("AyudaEmergente", "second", "kept", "x"), { code: "CLRS_GUI_TARGET_CONFLICT" });
    call("Cerrar", "pieces");
    for (const id of ["hint", "windowHint", "kept"]) {
        assert.throws(() => call("Obtener", id, "texto"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
    }
    assert.equal(call("Obtener", "linkHint", "habilitado"), true);
    recordCheck("tooltips-follow-their-target");
    // Los menús no son widgets: la barra los asocia y un destino los ancla.
    call("Ventana", "menus", "CLRS · menús (cierre automático)"); call("Caja", "stack", "vertical", 4); call("Contener", "menus", "stack");
    call("BarraMenu", "bar"); call("Anexar", "stack", "bar");
    for (const [id, title] of [["file", "Archivo_1 <b>"], ["view", "Ver"]]) { call("Menu", id, title, ["Uno", "Uno", "_Dos <b>"]); call("Anexar", "bar", id); }
    call("Quitar", "bar", "file"); call("Establecer", "file", "titulo", "Otro"); call("Preponer", "bar", "file");
    assert.deepEqual([call("Obtener", "bar", "cantidad"), call("Obtener", "file", "titulo"), call("Obtener", "file", "opciones")], [2, "Otro", ["Uno", "Uno", "_Dos <b>"]]);
    for (const [id, options, enabled] of [["file", [], true], ["file", ["Tres"], false], ["view", ["Tres"], true]]) {
        call("Establecer", id, "opciones", options); call("Establecer", id, "habilitado", enabled);
        assert.deepEqual([call("Obtener", id, "opciones"), call("Obtener", id, "habilitado")], [options, enabled]);
    }
    assert.throws(() => call("Anexar", "stack", "file"), { code: "CLRS_GUI_WRONG_COMPONENT_TYPE" });
    assert.throws(() => call("Preponer", "bar", "file"), { code: "CLRS_GUI_PARENT_CONFLICT" });
    const targets = { menuButton: ["Boton", "Uno"], menuEntry: ["CampoEntrada"], menuSecret: ["CampoContrasena"], menuArea: ["AreaTexto"], menuNumber: ["CampoNumerico", 0, 9, 1],
        menuTime: ["SelectorHora"], menuCombo: ["CuadroCombinado", ["Uno"]], menuLabel: ["Etiqueta", "Texto"], menuLink: ["Enlace", "https://example.invalid", "Enlace"] };
    for (const [id, [name, ...args]] of Object.entries(targets)) {
        call(name, id, ...args); call("Anexar", "stack", id); call("MenuContextual", id + "Menu", id, ["Copiar"]);
        call("Establecer", id + "Menu", "opciones", []); call("Establecer", id + "Menu", "opciones", ["Copiar", "Copiar"]);
        assert.throws(() => call("MenuContextual", "second", id, []), { code: "CLRS_GUI_TARGET_CONFLICT" });
    }
    call("MenuContextual", "windowMenu", "menus", ["Cerrar"]); call("Menu", "free", "Libre", []);
    call("Mostrar", "menus"); await new Promise(resolve => setTimeout(resolve, 100));
    call("Cerrar", "menus");
    for (const id of ["bar", "file", "view", "windowMenu", ...Object.keys(targets).map(id => id + "Menu")]) {
        assert.throws(() => call("Establecer", id, "habilitado", true), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" }, id);
    }
    assert.equal(call("Obtener", "free", "titulo"), "Libre");
    recordCheck("menus-follow-their-bar-or-target");
    assert.equal(call("Obtener", "Breadcrumbs", "actual"), "Datos_1 <b>");
    call("Establecer", "Breadcrumbs", "ruta", []); assert.equal(call("Obtener", "Breadcrumbs", "actual"), null);
    call("BarraHerramientas", "tools");
    assert.deepEqual(["orientacion", "separacion"].map(name => call("Obtener", "tools", name)), ["horizontal", 4]);
    call("Boton", "toolButton", "Abrir"); call("BotonAlternable", "toolToggle", "Negrita"); call("Enlace", "toolLink", "https://example.invalid", "Ayuda"); call("Separador", "toolLine", "vertical");
    for (const id of ["toolButton", "toolLine", "toolToggle"]) { call("Anexar", "tools", id); } call("Preponer", "tools", "toolLink");
    call("Quitar", "tools", "toolLine"); call("Anexar", "tools", "toolLine");
    call("Etiqueta", "notTool", "Texto"); assert.throws(() => call("Anexar", "tools", "notTool"), { code: "CLRS_GUI_WRONG_COMPONENT_TYPE" });
    call("Establecer", "tools", "orientacion", "vertical"); call("Establecer", "tools", "separacion", 9);
    assert.deepEqual(["orientacion", "separacion"].map(name => call("Obtener", "tools", name)), ["vertical", 9]);
    recordCheck("breadcrumb-route-and-toolbar-children");
    const branches = () => ["seleccion", "expandidos"].map(name => call("Obtener", "Tree", name));
    call("Establecer", "Tree", "seleccion", "c"); assert.deepEqual(branches(), ["c", ["a", "b"]]);
    call("Establecer", "Tree", "expandidos", ["b"]); assert.deepEqual(branches(), ["a", ["b"]], "la rama interna sigue anotada");
    for (const [name, value] of [["datos", [["x", "y", "X"], ["y", null, "Y"]]], ["seleccion", "x"], ["expandidos", ["d"]], ["expandidos", ["a", "a"]]]) {
        assert.throws(() => call("Establecer", "Tree", name, value), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    }
    assert.deepEqual(branches(), ["a", ["b"]]);
    call("Establecer", "Tree", "datos", [["b", null, "Dos"], ["a", "b", "Uno"]]); assert.deepEqual(branches(), ["a", ["b"]]);
    call("Establecer", "Tree", "datos", []); assert.deepEqual(branches(), [null, []]);
    recordCheck("tree-model-selection-and-open-branches");
    call("Establecer", "Calendar", "fecha", [2024, 2, 29]);
    assert.deepEqual(call("Obtener", "Calendar", "fecha"), [2024, 2, 29]);
    call("MarcarDia", "Calendar", 29); call("DesmarcarDia", "Calendar", 29); call("LimpiarMarcas", "Calendar");
    call("Iniciar", "Spinner"); assert.equal(call("Obtener", "Spinner", "activo"), true);
    call("Parar", "Spinner"); assert.equal(call("Obtener", "Spinner", "activo"), false);
    call("PulsarProgreso", "ProgressBar");
    call("Deslizador", "equalRange", "horizontal", 5, 5, 1);
    assert.equal(call("Obtener", "equalRange", "minimo"), 5);
    call("CampoNumerico", "equalSpin", 5, 5, 1);
    assert.equal(call("Obtener", "equalSpin", "maximo"), 5);
    recordCheck("groups-calendar-actions-and-equal-range");
    call("CampoNumerico", "spinRange", 0, 10, 1); call("Deslizador", "scaleRange", "horizontal", 0, 10, 1);
    call("BarraDesplazamiento", "barRange", "horizontal"); call("Establecer", "barRange", "maximo", 10);
    for (const id of ["spinRange", "scaleRange", "barRange"]) {
        for (const limit of [0, 10]) {
            call("Establecer", id, "valor", limit); assert.equal(call("Obtener", id, "valor"), limit);
        }
        for (const outside of [-1, 10.5, 999]) {
            assert.throws(() => call("Establecer", id, "valor", outside), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
            assert.equal(call("Obtener", id, "valor"), 10);
        }
        call("Establecer", id, "maximo", 4); assert.equal(call("Obtener", id, "valor"), 4);
    }
    recordCheck("out-of-range-values-rejected-and-limits-adjust-current-value");
    call("Ventana", "window", "CLRS · controles y modelos (cierre automático)");
    call("Caja", "root", "vertical", 4); call("Contener", "window", "root");
    call("Anexar", "root", "ColumnView"); call("Anexar", "root", "ListBox");
    call("Mostrar", "window");
    await new Promise(resolve => setTimeout(resolve, 100));
    const rendered = [];
    const visit = widget => {
        if (widget.constructor.name === "GtkLabel") { rendered.push(widget.getText()); }
        for (let child = widget.getFirstChild(); child; child = child.getNextSibling()) { visit(child); }
    };
    const windows = Gtk.Window.getToplevels();
    for (let index = 0; index < windows.getNItems(); index++) { visit(windows.getItem(index)); }
    for (const text of ["Luis", "Eva", "NULO", "FALSO", "19"]) { assert.ok(rendered.includes(text), `Celda nativa: ${text}`); }
    recordCheck("native-column-factories-render-and-node-timer");
    call("Cerrar", "window"); await session.waitForIdle();
} finally {
    await session.dispose(); clearTimeout(watchdog);
    await rm(temporary, { recursive: true, force: true });
}
const source = ['incluir "clrs.lib.gui"', "Principal()", '    ListaDesplegable("opciones", ["Manzana", "Pera"])',
    '    Establecer("opciones", "seleccion", 1)', '    escribir Obtener("opciones", "valor")',
    '    Tabla("tabla", ["Nombre", "Edad"])', '    AnexarFila("tabla", ["Ana", 24])',
    '    Establecer("tabla", "seleccion", 0)', '    escribir Obtener("tabla", "seleccion")',
    '    AreaTexto("editor")', '    Establecer("editor", "texto", "GUI_GENERATED_CONTROLS_OK")',
    '    escribir Obtener("editor", "texto")'].join("\n");
const generated = new JavaScriptGenerator().generate(parseSource(source).ast, {
    runtimeContext: { gui: { moduleUrl: process.argv[2], factorySource: getGuiRuntimeFactorySource() } }
});
const child = spawnSync(process.execPath, ["--input-type=module"], { input: generated.generatedCode,
    encoding: "utf8", windowsHide: true, timeout: 10000 });
assert.equal(child.error, undefined, child.error?.message); assert.equal(child.status, 0, child.stderr);
assert.match(child.stdout, /Pera/u); assert.match(child.stdout, /GUI_GENERATED_CONTROLS_OK/u);
recordCheck("generated-clrs-dropdown-table-and-textview");
console.log(JSON.stringify({ ok: true, node: process.versions.node, platform: process.platform, arch: process.arch,
    gtk: [Gtk.getMajorVersion(), Gtk.getMinorVersion(), Gtk.getMicroVersion()],
    checks }, null, 2));
