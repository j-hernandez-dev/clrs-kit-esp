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
    call("Entrada", "e"); on("e", "cambio"); call("Establecer", "e", "texto", "España");
    call("Calendario", "c"); on("c", "fecha_cambiada"); call("Establecer", "c", "fecha", [2024, 2, 29]);
    call("ListaDesplegable", "d", ["A", "B"]); on("d", "seleccion_cambiada"); call("Establecer", "d", "seleccion", -1);
    call("VistaColumnas", "t", ["Letra"]); call("Establecer", "t", "datos", [["A"], ["B"]]);
    on("t", "seleccion_cambiada"); call("Establecer", "t", "modo_seleccion", "multiple");
    call("Establecer", "t", "seleccion", [0, 1]);
    await pause();
    assert.ok(observed.some(row => JSON.stringify(row) === JSON.stringify(["seleccion_cambiada", "d", -1, null])));
    assert.ok(observed.some(row => JSON.stringify(row) === JSON.stringify(["seleccion_cambiada", "t", [0, 1]])));
    assert.ok(observed.some(row => JSON.stringify(row) === JSON.stringify(["fecha_cambiada", "c", [2024, 2, 29]])));
    // Conectar cada evento catalogado contra su tipo GTK real, no sólo contra dobles.
    const inputs = {
        Window: ["General"], ApplicationWindow: ["Aplicación"], Label: ["Etiqueta"], Entry: [], PasswordEntry: [],
        TextView: [], Button: ["Botón"], CheckButton: ["Casilla"], ToggleButton: ["Alternar"],
        LinkButton: ["https://example.invalid", "Enlace"], SpinButton: [0, 10, 1], Scale: ["horizontal", 0, 10, 1],
        ProgressBar: [], Spinner: [], DropDown: [["A", "B"]], Calendar: [], Image: [""],
        Box: ["vertical", 0], Grid: [], ScrolledWindow: [], ListBox: [], ColumnView: [["A"]]
    };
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
    for (const [label, body, status, output] of [
        ["event-success", '    escribir texto\n    Cerrar("v")', 0, /CALLBACK_GENERATED_OK/],
        ["event-failure", '    LanzarError("Fallo localizado del callback")', 70, /Fallo localizado del callback/]
    ]) {
        const source = `incluir "clrs.lib.std"\nincluir "clrs.lib.gui"\nAL_CAMBIO(id, texto)\n${body}\nPrincipal()\n    VentanaAplicacion("v", "Ensayo generado")\n    Entrada("e")\n    Contener("v", "e")\n    Conectar("e", "cambio", AL_CAMBIO)\n    Mostrar("v")\n    Establecer("e", "texto", "CALLBACK_GENERATED_OK")`;
        // La resolución por nombre es la misma que usa el JS autónomo; sólo se
        // reutiliza la instalación privada ya existente para no descargar paquetes.
        const generated = new JavaScriptGenerator().generate(parseSource(source).ast, {
            runtimeContext: { gui: { moduleUrl: "node-gtk", factorySource: getGuiRuntimeFactorySource() } }
        });
        const child = spawnSync(process.execPath, ["--input-type=module"], {
            cwd: fileURLToPath(new URL("../../../", process.argv[2])), input: generated.generatedCode,
            encoding: "utf8", windowsHide: true, timeout: 10000
        });
        assert.equal(child.error, undefined, child.error?.message);
        assert.equal(child.status, status, child.stderr);
        assert.match(child.stdout + child.stderr, output);
        assert.doesNotMatch(child.stderr, /UnhandledPromiseRejection/);
        generatedChecks.push(label);
    }
    console.log(JSON.stringify({ ok: true, gtk: [Gtk.getMajorVersion(), Gtk.getMinorVersion(), Gtk.getMicroVersion()],
        node: process.versions.node, platform: process.platform, arch: process.arch,
        checks: ["all-181-catalogued-event-connections", "async-callback-node-io-and-timers", "motion-and-immediate-key",
            "text-calendar-and-selection-snapshots", "dialog-properties-and-filters", "native-alert-button-choice",
            hasFileDialogResources ? "five-file-dialog-cancellations" : "file-dialog-missing-resources-controlled-error",
            "application-window-parent-close-cancels-dialog", "dispose-drains-native-dialog-cancellations",
            "standalone-generated-event-success-and-localized-failure"],
        observed, connectedEvents, hasFileDialogResources, generatedChecks }));
} finally { await session.dispose(); }
