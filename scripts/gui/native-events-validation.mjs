import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getGuiRuntimeFactorySource } from "../../src/runtime/gui/GuiRuntimeSource.js";
import { invokeGuiCallback, createGuiCallbackReference } from "../../src/compiler/gui/GuiCallbackBridge.js";
import { GUI_COMPONENTS } from "../../src/standard-library/gui/GuiComponentCatalog.js";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { JavaScriptGenerator } from "../../src/compiler/JavaScriptGenerator.js";

const binding = await import(process.argv[2]);
const gi = binding.default;
const Gtk = gi.require("Gtk", "4.0");
const Gio = gi.require("Gio", "2.0");
const Gdk = gi.require("Gdk", "4.0");
const observed = [];
const hasFileDialogResources = !!Gio.SettingsSchemaSource.getDefault()?.lookup("org.gtk.gtk4.Settings.FileChooser", true);
const generatedChecks = [];
// Antes de abrir ventanas: `spawnSync` detiene este proceso, y Windows puede fallar
// dentro de su selector de archivos si se le detiene justo después de cancelarlo.
for (const [label, body, status, output] of [
    ["event-success", '    escribir texto\n    Cerrar("v")', 0, /CALLBACK_GENERATED_OK/],
    ["event-failure", '    LanzarError("Fallo localizado del callback")', 70, /Fallo localizado del callback/]
]) {
    const source = `incluir "clrs.lib.std"\nincluir "clrs.lib.gui"\nAL_CAMBIO(id, texto)\n${body}\nPrincipal()\n    VentanaAplicacion("v", "Ensayo generado")\n    CampoEntrada("e")\n    Contener("v", "e")\n    Conectar("e", "cambio", AL_CAMBIO)\n    Mostrar("v")\n    Establecer("e", "texto", "CALLBACK_GENERATED_OK")`;
    // La resolución por nombre es la misma que usa el JS autónomo; sólo se
    // reutiliza la instalación privada ya existente para no descargar paquetes.
    const generated = new JavaScriptGenerator().generate(parseSource(source).ast, {
        runtimeContext: { gui: { moduleUrl: "node-gtk", factorySource: getGuiRuntimeFactorySource() } }
    });
    const child = spawnSync(process.execPath, ["--input-type=module"], {
        cwd: fileURLToPath(new URL("../../../", process.argv[2])), input: generated.generatedCode,
        encoding: "utf8", windowsHide: true, timeout: 30000
    });
    assert.equal(child.error, undefined, child.error?.message);
    assert.equal(child.status, status, child.stderr);
    assert.match(child.stdout + child.stderr, output);
    assert.doesNotMatch(child.stderr, /UnhandledPromiseRejection/);
    generatedChecks.push(label);
}
// Captura únicamente de ensayo; el runtime público nunca entrega estas referencias.
const nativeObjects = [];
const runtimeSource = getGuiRuntimeFactorySource();
const session = await Function(`return (${runtimeSource})`)()({ default: {
    ...gi,
    require(name, version) {
        const namespace = gi.require(name, version);
        if (name !== "Gtk" && name !== "Gio") { return namespace; }
        return new Proxy(namespace, { get(target, property) {
            const value = target[property];
            if (typeof value !== "function" || !/^[A-Z]/.test(property)) { return value; }
            return new Proxy(value, { construct(Type, args) { const instance = new Type(...args); nativeObjects.push(instance); return instance; } });
        } });
    }
} }, { invokeCallback: invokeGuiCallback });
const call = (name, ...args) => session.invoke(name, args);
const on = (id, event, callback = (...args) => observed.push([event, ...args]), sync = false) =>
    call("Conectar", id, event, createGuiCallbackReference(callback, sync, { line: 7, column: 1 }));
const pause = () => new Promise(resolve => setTimeout(resolve, 40));
// El ciclo de GTK puede retrasar la E/S de Node: se espera el hecho, no un tiempo fijo.
const waitForObserved = async (event, timeoutMs = 5000) => {
    const deadline = performance.now() + timeoutMs;
    while (!observed.some(row => row[0] === event)) {
        assert.ok(performance.now() < deadline, `No se observó ${event} en ${timeoutMs} ms.`);
        await pause();
    }
};
try {
    call("VentanaAplicacion", "v", "CLRS: ensayo automático de eventos");
    const testApp = nativeObjects.find(object => object instanceof Gtk.Application);
    assert.equal(testApp.getWindows().length, 1);
    assert.ok(nativeObjects.find(object => object instanceof Gtk.ApplicationWindow).getApplication());
    call("Caja", "box", "vertical", 2); call("Contener", "v", "box");
    call("Boton", "b", "Acción"); call("Anexar", "box", "b");
    call("Mostrar", "v");
    const button = nativeObjects.find(object => object instanceof Gtk.Button);
    on("b", "clic", async id => {
        assert.equal(id, "b");
        assert.match(await readFile(new URL(import.meta.url), "utf8"), /readFile/);
        await pause(); observed.push(["io-completed"]);
    });
    button.emit("clicked"); await waitForObserved("io-completed");
    on("b", "puntero_entro"); on("b", "presionado");
    on("b", "tecla_presionada", (id, key, code, modifiers) => {
        assert.equal(key, "a"); assert.equal(code, 38); assert.deepEqual(modifiers, ["shift", "control"]); return true;
    }, true);
    const motion = nativeObjects.find(object => object instanceof Gtk.EventControllerMotion);
    motion.emit("enter", 1.5, 2.5);
    const key = nativeObjects.find(object => object instanceof Gtk.EventControllerKey);
    assert.equal(key.emit("key-pressed", Gdk.KEY_a, 38, Gdk.ModifierType.SHIFT_MASK | Gdk.ModifierType.CONTROL_MASK), true);
    call("CampoEntrada", "e"); on("e", "cambio"); call("Establecer", "e", "texto", "España");
    call("SelectorFecha", "c"); on("c", "fecha_cambiada"); call("Establecer", "c", "fecha", [2024, 2, 29]);
    call("ListaDesplegable", "d", ["A", "B"]); on("d", "seleccion_cambiada"); call("Establecer", "d", "seleccion", -1);
    call("Tabla", "t", ["Letra"]); call("Establecer", "t", "datos", [["A"], ["B"]]);
    on("t", "seleccion_cambiada"); call("Establecer", "t", "modo_seleccion", "multiple");
    call("Establecer", "t", "seleccion", [0, 1]);
    await pause();
    assert.ok(observed.some(row => JSON.stringify(row) === JSON.stringify(["seleccion_cambiada", "d", -1, null])));
    assert.ok(observed.some(row => JSON.stringify(row) === JSON.stringify(["seleccion_cambiada", "t", [0, 1]])));
    assert.ok(observed.some(row => JSON.stringify(row) === JSON.stringify(["fecha_cambiada", "c", [2024, 2, 29]])));
    // Activar con el teclado o el ratón emite "activate": repetirlo no apaga el radio.
    call("BotonRadio", "r1", "Uno", "ensayo"); const [firstRadio] = nativeObjects.filter(object => object instanceof Gtk.CheckButton);
    call("BotonRadio", "r2", "Dos", "ensayo");
    for (const id of ["r1", "r2"]) {
        on(id, "alternado", (source, active) => observed.push(["radio", source, active, call("Obtener", "r1", "activo"), call("Obtener", "r2", "activo")]));
    }
    firstRadio.emit("activate"); firstRadio.emit("activate"); await pause();
    call("Establecer", "r2", "activo", true); await pause();
    assert.deepEqual(observed.filter(([kind]) => kind === "radio"),
        [["radio", "r1", true, true, false], ["radio", "r1", false, false, true], ["radio", "r2", true, false, true]]);
    call("Expandible", "x", "Más"); on("x", "alternado", (source, open) => observed.push(["section", source, open]));
    for (const open of [true, true, false]) { call("Establecer", "x", "expandido", open); }
    await pause();
    assert.deepEqual(observed.filter(([kind]) => kind === "section"), [["section", "x", true], ["section", "x", false]]);
    // Campos de varias piezas: un solo aviso por cambio y siempre en el mismo orden.
    const piecesOf = box => { const pieces = []; for (let item = box.getFirstChild(); item; item = item.getNextSibling()) { pieces.push(item); } return pieces; };
    const pick = kind => (...args) => observed.push([kind, ...args]), only = (...kinds) => observed.filter(([kind]) => kinds.includes(kind));
    call("Ventana", "fields", "CLRS · campos (cierre automático)"); call("Caja", "row", "vertical", 4); call("Contener", "fields", "row");
    call("SelectorHora", "time"); call("Anexar", "row", "time");
    const timePieces = piecesOf(nativeObjects.filter(object => object instanceof Gtk.Box).at(-1)).filter(item => item instanceof Gtk.SpinButton);
    on("time", "valor_cambiado", pick("time"));
    call("Establecer", "time", "valor", [9, 5, 7]); await pause();
    assert.deepEqual(timePieces.map(item => item.getText()), ["09", "05", "07"]);
    timePieces[0].spin(Gtk.SpinType.HOME, 0); call("Establecer", "time", "valor", [0, 5]); await pause();
    assert.deepEqual(only("time"), [["time", "time", [9, 5, 7]], ["time", "time", [0, 5, 7]], ["time", "time", [0, 5]]]);
    call("CuadroCombinado", "combo", ["Cuba", "México", "Cuba"]); call("Anexar", "row", "combo");
    const latest = type => nativeObjects.filter(object => object instanceof type).at(-1);
    const comboEntry = latest(Gtk.Entry), comboArrow = latest(Gtk.Button), comboPopover = latest(Gtk.Popover), comboList = latest(Gtk.ListBox);
    for (const [event, kind] of [["activar", "activate"], ["seleccion_cambiada", "selection"], ["cambio", "text"]]) { on("combo", event, pick(kind)); }
    call("Mostrar", "fields"); await pause();
    const labels = () => Array.from({ length: 3 }, (_, index) => comboList.getRowAtIndex(index)).filter(row => row.getVisible()).map(row => row.getChild().getLabel());
    comboEntry.setText("méx"); await pause();
    assert.equal(comboPopover.getMapped(), true); assert.deepEqual(labels(), ["México"]);
    comboArrow.emit("clicked"); assert.equal(comboPopover.getVisible(), false);
    comboArrow.emit("clicked"); await pause(); assert.equal(labels().length, 3);
    comboList.emit("row-activated", comboList.getRowAtIndex(2)); await pause();
    assert.equal(comboPopover.getVisible(), false);
    call("Establecer", "combo", "seleccion", 0); await pause();
    comboEntry.emit("activate"); await pause();
    assert.deepEqual(only("text", "selection", "activate"), [["text", "combo", "méx"], ["text", "combo", "Cuba"], ["selection", "combo", 2, "Cuba"],
        ["activate", "combo", "Cuba"], ["selection", "combo", 0, "Cuba"], ["activate", "combo", "Cuba"]]);
    comboArrow.emit("clicked"); await pause(); call("Cerrar", "fields"); await pause();
    assert.equal(comboPopover.getParent(), null, "cerrar con la lista abierta la retira");
    // Secciones: un aviso por cambio, también cuando otra página ocupa el mismo índice.
    call("Ventana", "book", "CLRS · secciones (cierre automático)"); call("Caja", "shelf", "vertical", 4); call("Contener", "book", "shelf");
    for (const [type, id] of [["Pestanas", "tabs"], ["Acordeon", "folds"]]) {
        call(type, id); call("Anexar", "shelf", id); on(id, "seleccion_cambiada", pick(id));
        for (const name of ["a", "b", "c"]) { call("CampoEntrada", id + name); call("AgregarSeccion", id, name, id + name); }
    }
    call("Mostrar", "book"); await pause();
    call("Establecer", "tabs", "seleccion", 1); await pause();
    call("Quitar", "tabs", "tabsb"); await pause();
    latest(Gtk.Notebook).prevPage(); await pause();
    assert.deepEqual(only("tabs"), [["tabs", "tabs", 0], ["tabs", "tabs", 1], ["tabs", "tabs", 1], ["tabs", "tabs", 0]]);
    const headers = nativeObjects.filter(object => object instanceof Gtk.Expander).slice(-3), shelfWindow = headers[0].getRoot();
    call("Establecer", "folds", "seleccion", 0); await pause(); call("Enfocar", "foldsa");
    call("Establecer", "folds", "seleccion", 2); await pause();
    assert.deepEqual([headers.map(item => item.getExpanded()), shelfWindow.getFocus()], [[false, false, true], headers[2]], "el foco pasa a la cabecera");
    headers[1].emit("activate"); await pause(); headers[1].emit("activate"); await pause();
    assert.deepEqual(only("folds"), [["folds", "folds", 0], ["folds", "folds", 2], ["folds", "folds", 1], ["folds", "folds", -1]]);
    call("Cerrar", "book"); await pause();
    // Menús: un aviso por opción elegida, también después de cambiar las opciones y el título.
    call("Ventana", "menus", "CLRS · menús (cierre automático)"); call("Caja", "stack", "vertical", 4); call("Contener", "menus", "stack");
    call("BarraMenu", "bar"); call("Anexar", "stack", "bar");
    for (const id of ["file", "view"]) { call("Menu", id, id, ["Uno", "Dos_1"]); call("Anexar", "bar", id); on(id, "opcion_activada", pick("menu")); }
    call("Boton", "target", "Destino"); call("Anexar", "stack", "target");
    call("MenuContextual", "context", "target", ["Copiar", "Copiar"]); on("context", "opcion_activada", pick("menu"));
    call("Mostrar", "menus"); await pause();
    const within = (widget, type) => [...(widget.constructor.name === type ? [widget] : []), ...piecesOf(widget).flatMap(item => within(item, type))];
    const target = latest(Gtk.Button), menusWindow = target.getRoot();
    const titles = () => within(menusWindow, "GtkPopoverMenuBarItem").map(item => [within(item, "GtkLabel")[0].getText(), item.getSensitive()]);
    const choose = async (root, index) => { within(root, "GtkModelButton")[index].activate(); await pause(); };
    const [fileTitle] = within(menusWindow, "GtkPopoverMenuBarItem");
    fileTitle.activate(); await pause(); await choose(fileTitle, 1);
    call("Establecer", "file", "opciones", ["Tres"]); call("Establecer", "file", "titulo", "Otro_título"); call("Establecer", "view", "habilitado", false);
    assert.deepEqual(titles(), [["Otro_título", true], ["view", false]], "un guion bajo no es un atajo");
    const [renamed] = within(menusWindow, "GtkPopoverMenuBarItem");
    renamed.activate(); await pause(); await choose(renamed, 0);
    const menuKeys = nativeObjects.filter(object => object instanceof Gtk.EventControllerKey).at(-1);
    const popovers = () => within(target, "GtkPopoverMenu");
    assert.equal(menuKeys.emit("key-pressed", Gdk.KEY_F10, 0, 0), false);
    for (const [index, keyval, modifiers] of [[1, Gdk.KEY_Menu, 0], [0, Gdk.KEY_F10, Gdk.ModifierType.SHIFT_MASK]]) {
        assert.equal(menuKeys.emit("key-pressed", keyval, 0, modifiers), true); await pause();
        await choose(popovers()[0], index); assert.equal(popovers().length, 0, "la lista se retira al cerrarse");
    }
    menuKeys.emit("key-pressed", Gdk.KEY_Menu, 0, 0); await pause(); popovers()[0].popdown(); await pause();
    call("Establecer", "context", "habilitado", false); assert.equal(menuKeys.emit("key-pressed", Gdk.KEY_Menu, 0, 0), false);
    assert.deepEqual(only("menu"), [["menu", "file", 1, "Dos_1"], ["menu", "file", 0, "Tres"], ["menu", "context", 1, "Copiar"], ["menu", "context", 0, "Copiar"]]);
    call("Establecer", "context", "habilitado", true); menuKeys.emit("key-pressed", Gdk.KEY_Menu, 0, 0); await pause();
    call("Cerrar", "menus"); await pause();
    assert.equal(popovers().length, 0, "cerrar con la lista abierta la retira");
    // Ruta y barra de desplazamiento: un aviso por elección o por valor nuevo, y el foco visible dentro de cada una.
    call("Ventana", "places", "CLRS · navegación (cierre automático)"); call("Caja", "lane", "vertical", 4); call("Contener", "places", "lane");
    call("MigasPan", "crumbs", ["Inicio", "Datos_1", "Datos_1", "Aquí"]); call("Anexar", "lane", "crumbs"); on("crumbs", "elemento_activado", pick("place"));
    call("BarraDesplazamiento", "slide", "horizontal"); call("Anexar", "lane", "slide"); on("slide", "valor_cambiado", pick("place"));
    call("Mostrar", "places"); await pause();
    const placesWindow = latest(Gtk.Window), lane = placesWindow.getChild();
    const crumbs = () => within(lane, "GtkButton");
    assert.deepEqual(crumbs().map(item => item.getLabel()), ["Inicio", "Datos_1", "Datos_1"], "un guion bajo no es un atajo");
    crumbs()[2].emit("clicked"); await pause();
    crumbs()[2].grabFocus(); call("Establecer", "crumbs", "ruta", ["Inicio", "Datos_1"]); await pause();
    assert.equal(placesWindow.getFocus().getLabel(), "Inicio", "el foco sigue en la ruta");
    const [bar] = within(lane, "GtkScrollbar"), [slider] = within(lane, "GtkRange");
    const barKeys = nativeObjects.filter(object => object instanceof Gtk.EventControllerKey).at(-1), press = key => barKeys.emit("key-pressed", Gdk["KEY_" + key], 0, 0);
    assert.equal(call("Enfocar", "slide"), true); assert.equal(placesWindow.getFocus(), slider);
    assert.deepEqual(["Right", "Page_Down", "End", "Tab"].map(press), [true, true, true, false]); await pause();
    call("Establecer", "slide", "maximo", 40); call("Establecer", "slide", "pagina", 20); await pause();
    assert.deepEqual([bar.getAdjustment().getUpper(), call("Obtener", "slide", "maximo")], [60, 40]);
    assert.deepEqual(only("place"), [["place", "crumbs", 2, "Datos_1"], ...[1, 11, 100, 40].map(value => ["place", "slide", value])]);
    call("Cerrar", "places"); await pause();
    // Lista jerárquica: filas, teclado y selección reales, y la expansión siempre antes que la selección.
    call("Ventana", "trees", "CLRS · jerarquía (cierre automático)"); call("ListaJerarquica", "tree"); call("Contener", "trees", "tree");
    call("Establecer", "tree", "datos", [["a", null, "Uno_1 <b>"], ["b", "a", "Dos"], ["c", "b", "Tres"], ["d", null, "Cuatro"]]);
    for (const event of ["seleccion_cambiada", "elemento_activado", "expansion_cambiada"]) { on("tree", event, (...args) => observed.push(["tree", event.split("_")[0], ...args.slice(1)])); }
    call("Mostrar", "trees"); await pause();
    const treesWindow = latest(Gtk.Window), listView = treesWindow.getChild();
    const treeRows = () => within(listView, "GtkTreeExpander").map(item => item.getChild().getText()), focusedText = () => treesWindow.getFocus().getChild().getText();
    const treeKeys = nativeObjects.filter(object => object instanceof Gtk.EventControllerKey).at(-1), move = key => treeKeys.emit("key-pressed", Gdk["KEY_" + key], 0, 0);
    call("Establecer", "tree", "seleccion", "c"); await pause(); assert.deepEqual(treeRows(), ["Uno_1 <b>", "Dos", "Tres", "Cuatro"]);
    assert.equal(call("Enfocar", "tree"), true); await pause(); assert.equal(focusedText(), "Tres");
    within(listView, "GtkTreeExpander")[0].getListRow().setExpanded(false); await pause();
    assert.deepEqual([treeRows(), focusedText()], [["Uno_1 <b>", "Cuatro"], "Uno_1 <b>"]);
    assert.deepEqual(["Right", "Right", "Left", "Tab"].map(move), [true, true, true, false]); await pause();
    assert.deepEqual([treeRows(), focusedText()], [["Uno_1 <b>", "Dos", "Cuatro"], "Dos"]);
    listView.emit("activate", 2); await pause();
    assert.deepEqual(only("tree"), [["tree", "expansion", ["a", "b"]], ["tree", "seleccion", "c"], ["tree", "expansion", ["b"]], ["tree", "seleccion", "a"],
        ["tree", "expansion", ["a", "b"]], ["tree", "seleccion", "b"], ["tree", "expansion", ["a"]], ["tree", "elemento", "d", "Cuatro"]]);
    call("Cerrar", "trees"); await pause();
    // Conectar cada evento catalogado contra su tipo GTK real, no sólo contra dobles.
    const inputs = {
        Window: ["General"], ApplicationWindow: ["Aplicación"], Label: ["Etiqueta"], Entry: [], PasswordEntry: [],
        TextView: [], Button: ["Botón"], CheckButton: ["Casilla"], ToggleButton: ["Alternar"],
        LinkButton: ["https://example.invalid", "Enlace"], SpinButton: [0, 10, 1], Scale: ["horizontal", 0, 10, 1],
        ProgressBar: [], Spinner: [], DropDown: [["A", "B"]], Calendar: [], Image: [""],
        Box: ["vertical", 0], Grid: [], ScrolledWindow: [], ListBox: [], ColumnView: [["A"]],
        RadioButton: ["Opción", "grupo"], Switch: [],
        Group: ["Grupo"], Expander: ["Más"], Separator: ["horizontal"], Heading: ["Título"], Badge: ["3"],
        TimePicker: [], ComboBox: [["Uno", "Dos"]], Tabs: [], Accordion: [], Dialog: ["Datos", null],
        Menu: ["Archivo", ["Uno"]], MenuBar: [], ContextMenu: ["all-Button", ["Uno"]],
        Breadcrumbs: [["Inicio", "Aquí"]], Toolbar: [], Scrollbar: ["horizontal"], Tree: []
    };
    assert.deepEqual(Object.keys(inputs).sort(), Object.values(GUI_COMPONENTS)
        .filter(component => Object.keys(component.events).length).map(component => component.type).sort(),
    "Un componente nuevo con eventos debe entrar en este ensayo");
    let connectedEvents = 0;
    for (const [type, args] of Object.entries(inputs)) {
        call(GUI_COMPONENTS[type].factory.name, "all-" + type, ...args);
        for (const event of Object.keys(GUI_COMPONENTS[type].events)) {
            try { on("all-" + type, event, () => true, true); connectedEvents++; }
            catch (error) { console.error("Evento no conectado:", type, event); throw error; }
        }
    }
    call("DialogoAlerta", "alert", "Elección");
    call("Establecer", "alert", "botones", ["No", "Sí"]);
    call("Establecer", "alert", "boton_cancelar", 0);
    assert.deepEqual(call("Obtener", "alert", "botones"), ["No", "Sí"]);
    const acceptedAlert = call("ElegirAlerta", "alert", "v");
    await pause();
    const toplevels = Gtk.Window.getToplevels();
    const alertWindow = Array.from({ length: toplevels.getNItems() }, (_, i) => toplevels.getItem(i))
        .find(window => window instanceof Gtk.Dialog && window.getTransientFor() !== null);
    assert.ok(alertWindow, "Gtk.AlertDialog debe crear un diálogo nativo para el ensayo de elección");
    alertWindow.response(1);
    assert.equal(await acceptedAlert, 1);
    call("DialogoArchivo", "files");
    call("Establecer", "files", "filtros", [["Texto", ["*.txt", "*.clrs"]]]);
    call("Establecer", "files", "filtro_predeterminado", 0);
    assert.deepEqual(call("Obtener", "files", "filtros"), [["Texto", ["*.txt", "*.clrs"]]]);
    for (const [property, value] of [["detalle", "Información"], ["detalle", null], ["modal", false]]) {
        call("Establecer", "alert", property, value); assert.deepEqual(call("Obtener", "alert", property), value);
    }
    for (const [property, value] of [["titulo", "Selecciona un archivo"], ["titulo", null],
        ["archivo_inicial", process.execPath], ["carpeta_inicial", process.cwd()], ["nombre_inicial", "ensayo.txt"],
        ["etiqueta_aceptar", "Seleccionar"], ["etiqueta_aceptar", null]]) {
        call("Establecer", "files", property, value); assert.deepEqual(call("Obtener", "files", property), value);
    }
    for (const [action, empty] of [["AbrirArchivo", null], ["AbrirArchivos", []], ["GuardarArchivo", null],
        ["ElegirCarpeta", null], ["ElegirCarpetas", []]]) {
        if (!hasFileDialogResources) {
            assert.throws(() => call(action, "files", "v"), { code: "CLRS_GUI_DIALOG_RESOURCES_UNAVAILABLE" });
            continue;
        }
        const result = call(action, "files", "v");
        const cancel = nativeObjects.filter(object => object instanceof Gio.Cancellable).at(-1);
        setTimeout(() => cancel.cancel(), 80);
        assert.deepEqual(await result, empty, action);
    }
    const choice = call("ElegirAlerta", "alert", "v");
    await pause();
    call("Cerrar", "v");
    assert.equal(await choice, -1);
    // Cerrar las dos ventanas auxiliares; sus callbacks estaban vetando el cierre.
    for (const window of testApp.getWindows()) { window.destroy(); }
    await session.waitForIdle();
    call("MostrarAlerta", "alert", null);
    const pendingOpen = hasFileDialogResources ? call("AbrirArchivos", "files", null) : null;
    await pause();
    await session.dispose();
    if (pendingOpen) { assert.deepEqual(await pendingOpen, []); }
    console.log(JSON.stringify({ ok: true, gtk: [Gtk.getMajorVersion(), Gtk.getMinorVersion(), Gtk.getMicroVersion()],
        node: process.versions.node, platform: process.platform, arch: process.arch,
        checks: ["all-catalogued-event-connections", "async-callback-node-io-and-timers", "motion-and-immediate-key",
            "text-calendar-and-selection-snapshots", "time-and-combo-single-ordered-notifications", "section-changes-and-focus-kept-visible", "menu-options-reported-once-by-keyboard-and-activation", "breadcrumb-and-scrollbar-report-once-and-keep-focus", "dialog-properties-and-filters", "native-alert-button-choice",
            hasFileDialogResources ? "five-file-dialog-cancellations" : "file-dialog-missing-resources-controlled-error",
            "application-window-parent-close-cancels-dialog", "dispose-drains-native-dialog-cancellations",
            "standalone-generated-event-success-and-localized-failure"],
        observed, connectedEvents, hasFileDialogResources, generatedChecks }));
} finally { await session.dispose(); }
