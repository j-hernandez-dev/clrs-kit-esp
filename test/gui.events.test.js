import test from "node:test";
import assert from "node:assert/strict";
import { GUI_COMPONENTS } from "../src/standard-library/gui/GuiComponentCatalog.js";
import { isGuiValueInDomain } from "../src/standard-library/gui/GuiContractValidation.js";
import { GuiContractError } from "../src/standard-library/gui/GuiErrors.js";
import { createGuiEventsAdapter } from "../src/runtime/gui/GuiEventsAdapter.js";
import { createGuiEventLoop } from "../src/runtime/gui/GuiEventLoop.js";
import { createGuiResponses } from "../src/runtime/gui/GuiResponses.js";
import { createGuiCallbackReference, invokeGuiCallback } from "../src/compiler/gui/GuiCallbackBridge.js";
import { fakeGtk } from "./fixtures/gui/FakeGtk.js";
import { getGuiRuntimeFactorySource } from "../src/runtime/gui/GuiRuntimeSource.js";

class Signals {
    listeners = new Map();
    connect(name, callback) {
        const token = Symbol(); this.listeners.set(token, { name, callback }); return token;
    }
    disconnect(token) { this.listeners.delete(token); }
    emit(name, ...args) {
        let value;
        for (const entry of [...this.listeners.values()]) {
            if (entry.name === name) { value = entry.callback(...args); if (value === true) { break; } }
        }
        return value;
    }
    controllers = [];
    addController(controller) { this.controllers.push(controller); }
    removeController(controller) { this.controllers.splice(this.controllers.indexOf(controller), 1); }
    setButton(button) { this.button = button; }
    getCurrentButton() { return 3; }
    getBuffer() { return this.buffer ??= new Signals(); }
    getModel() { return this.model ??= new Signals(); }
}
function infrastructure() {
    const results = [], failures = [], connected = [];
    const Gtk = { EventControllerMotion: Signals, GestureClick: Signals, EventControllerKey: Signals,
        PositionType: { LEFT: 0, RIGHT: 1, TOP: 2, BOTTOM: 3 } };
    const Gdk = { keyvalName: key => key === 97 ? "a" : null, ModifierType: { SHIFT_MASK: 1, CONTROL_MASK: 4, ALT_MASK: 8 } };
    const adapter = createGuiEventsAdapter({ Gtk, gi: { require: () => Gdk },
        connect(object, signal, callback) {
            const token = object.connect(signal, callback); connected.push({ object, signal });
            return () => object.disconnect(token);
        },
        observe(record, member, callback) {
            const token = record.native.connect(member, callback); connected.push({ object: record.native, signal: member });
            return () => record.native.disconnect(token);
        },
        turnOf: record => record.turn ?? null,
        read: (record, name) => record.values[name],
        fail: code => { throw new GuiContractError(code); },
        dispatch(_reference, record, args, immediate) { results.push([record.id, ...args]); return immediate; },
        reportFailure: error => failures.push(error), isGuiValueInDomain
    });
    const record = type => ({ type, id: "original", native: new Signals(), live: true,
        values: { texto: "Hola", activo: false, valor: type === "TimePicker" ? [9, 5] : 5, opciones: ["Uno", "Dos"], uri: "https://example.invalid", fecha: [2024, 2, 29],
            seleccion: ["DropDown", "ComboBox", "Tabs", "Accordion"].includes(type) ? -1 : [0, 2], datos: [[1, "a"], [false, null]] } });
    const on = (r, name, sync = true, callback = () => {}) =>
        adapter.connect(r, createGuiCallbackReference(callback, sync), GUI_COMPONENTS[r.type].events[name]);
    return { adapter, results, failures, connected, record, on };
}

test("GUI eventos: todos los eventos del catálogo tienen conexión implementada y limpieza", () => {
    for (const [type, component] of Object.entries(GUI_COMPONENTS)) {
        for (const name of Object.keys(component.events)) {
            const { adapter, on, record, failures, connected } = infrastructure();
            const r = record(type);
            on(r, name);
            assert.ok(connected.length > 0, `${type}.${name}`);
            assert.deepEqual(failures, []);
            adapter.dispose();
            assert.equal(r.native.controllers.length, 0);
            for (const { object } of connected) { assert.equal(object.listeners.size, 0, `${type}.${name}`); }
        }
    }
});

test("GUI eventos: la opción elegida llega con su texto, o con NULO si no hay ninguna", () => {
    const { record, on, results, failures } = infrastructure();
    const r = record("ComboBox");
    on(r, "seleccion_cambiada");
    r.native.emit("selection"); // El estado inicial no es un cambio.
    r.values.seleccion = 1; r.native.emit("selection"); r.native.emit("selection");
    r.values.seleccion = -1; r.native.emit("selection");
    assert.deepEqual(results, [["original", 1, "Dos"], ["original", -1, null]]);
    assert.deepEqual(failures, []);
});

test("GUI eventos: otra página con el mismo índice también es un cambio de selección", () => {
    const { record, on, results, failures } = infrastructure();
    const r = record("Tabs");
    on(r, "seleccion_cambiada");
    r.values.seleccion = 0; r.native.emit("selection"); r.native.emit("selection");
    r.turn = 1; r.native.emit("selection"); r.native.emit("selection");
    assert.deepEqual(results, [["original", 0], ["original", 0]]);
    assert.deepEqual(failures, []);
});

test("GUI eventos: una opción de menú o un elemento de una ruta llega con su índice y su texto, aunque se elija otra vez la misma", () => {
    for (const [type, event] of [["Menu", "opcion_activada"], ["ContextMenu", "opcion_activada"], ["Breadcrumbs", "elemento_activado"]]) {
        const { record, on, results, failures, adapter } = infrastructure();
        const r = record(type);
        on(r, event);
        r.native.emit("activate", 1, "Dos"); r.native.emit("activate", 1, "Dos"); r.native.emit("activate", 0, "Dos");
        assert.deepEqual(results, [["original", 1, "Dos"], ["original", 1, "Dos"], ["original", 0, "Dos"]], type);
        adapter.dispose(); r.native.emit("activate", 0, "Uno");
        assert.deepEqual([results.length, failures], [3, []]);
    }
});

test("GUI eventos: una lista jerárquica avisa si cambian sus ramas abiertas o su selección, y siempre que se activa un elemento", () => {
    const { record, on, results, failures } = infrastructure();
    const r = record("Tree"); r.values.expandidos = ["a"]; r.values.seleccion = null;
    for (const event of ["expansion_cambiada", "seleccion_cambiada", "elemento_activado"]) { on(r, event); }
    r.values.expandidos = ["a"]; r.native.emit("expansion"); r.native.emit("selection"); assert.deepEqual(results, [], "otro arreglo con las mismas claves no es un cambio");
    r.values.expandidos = ["a", "b"]; r.values.seleccion = "b"; r.native.emit("expansion"); r.native.emit("selection");
    r.values.seleccion = null; r.native.emit("selection"); r.native.emit("activate", "b", "Texto"); r.native.emit("activate", "b", "Texto");
    assert.deepEqual(results, [["original", ["a", "b"]], ["original", "b"], ["original", null], ["original", "b", "Texto"], ["original", "b", "Texto"]]);
    assert.deepEqual(failures, []);
});

test("GUI eventos: normaliza puntero, gestos, teclas y bordes sin entregar objetos GTK", () => {
    const { record, on, results, failures } = infrastructure();
    const r = record("ScrolledWindow");
    on(r, "puntero_entro"); on(r, "presionado"); on(r, "tecla_presionada"); on(r, "borde_alcanzado");
    assert.equal(r.native.controllers[0].emit("enter", 1.5, 2), undefined);
    assert.equal(r.native.controllers[1].button, 0);
    assert.equal(r.native.controllers[1].emit("pressed", 2, 4, 5), undefined);
    assert.equal(r.native.controllers[2].emit("key-pressed", 97, 38, 5), true);
    r.native.emit("edge-reached", 3);
    assert.deepEqual(results, [["original", 1.5, 2], ["original", 2, 4, 5, 3],
        ["original", "a", 38, ["shift", "control"]], ["original", "abajo"]]);
    assert.deepEqual(failures, []);
});

test("GUI eventos: una función con más parámetros que los valores del evento no se conecta", () => {
    // El mismo evento da tres valores en una lista desplegable y dos en las pestañas.
    for (const [type, isAccepted] of [["DropDown", true], ["Tabs", false]]) {
        const { record, on, connected } = infrastructure();
        const connect = () => on(record(type), "seleccion_cambiada", true, (id, index, value) => [id, index, value]);

        if (isAccepted) { connect(); } else { assert.throws(connect, { code: "CLRS_GUI_CALLBACK_PARAMETERS" }); }
        assert.equal(connected.length > 0, isAccepted);
    }
});

test("GUI eventos: los tres eventos inmediatos rechazan callbacks async antes de conectar", () => {
    for (const [type, event] of [["Window", "cerrar"], ["LinkButton", "activar_enlace"], ["Entry", "tecla_presionada"]]) {
        const { record, on, connected } = infrastructure();
        assert.throws(() => on(record(type), event, false), { code: "CLRS_GUI_CALLBACK_REQUIRES_SYNC" });
        assert.equal(connected.length, 0);
    }
});

test("GUI eventos: modelo, buffer, fecha y filas producen instantáneas y eliminan avisos duplicados", () => {
    const { record, on, results, adapter, failures } = infrastructure();
    const text = record("TextView"); on(text, "cambio");
    text.values.texto = "Nuevo"; text.native.getBuffer().emit("changed");
    const calendar = record("Calendar"); on(calendar, "fecha_cambiada");
    calendar.values.fecha = [2025, 1, 1]; calendar.native.emit("next-year"); calendar.native.emit("day-selected");
    calendar.values.fecha[0] = 9999;
    const list = record("ListBox"); on(list, "seleccion_cambiada"); on(list, "fila_activada");
    adapter.begin(); list.values.seleccion = []; list.native.emit("row-selected", null);
    list.values.seleccion = [1]; list.native.emit("selected-rows-changed"); adapter.end();
    list.native.emit("row-activated", { getIndex: () => 1 });
    const table = record("ColumnView"); on(table, "fila_activada"); on(table, "seleccion_cambiada");
    table.native.emit("activate", 1); table.values.datos[1][0] = true;
    const previous = table.native.getModel(); table.native.model = new Signals();
    table.values.seleccion = []; table.native.emit("notify::model");
    assert.equal(previous.listeners.size, 0);
    table.values.seleccion = [1]; table.native.model.emit("selection-changed", 0, 2);
    assert.deepEqual(results, [["original", "Nuevo"], ["original", [2025, 1, 1]], ["original", [1]],
        ["original", 1], ["original", 1, [false, null]], ["original", []], ["original", [1]]]);
    assert.deepEqual(failures, []);
});

// GTK no avisa de todo lo que cambia una operación: aquí ninguna señal cuenta el cambio completo.
test("GUI eventos: una operación avisa una vez de cada estado que cambia, aunque GTK no lo diga", async t => {
    const session = await Function(`return (${getGuiRuntimeFactorySource()})`)()(fakeGtk().binding, { invokeCallback: invokeGuiCallback });
    t.after(() => session.dispose());
    const notices = [];
    const call = (name, ...args) => session.invoke(name, args);
    const on = (id, event) => call("Conectar", id, event, createGuiCallbackReference((...args) => { notices.push(args); }, true));
    const after = async (...operation) => { call(...operation); await session.settle(); return notices.splice(0); };

    call("SelectorFecha", "fecha"); call("Establecer", "fecha", "fecha", [2026, 1, 15]); on("fecha", "fecha_cambiada");
    assert.deepEqual(await after("Establecer", "fecha", "fecha", [2026, 3, 15]), [["fecha", [2026, 3, 15]]], "otro mes, el mismo día");
    assert.deepEqual(await after("Establecer", "fecha", "fecha", [2027, 3, 15]), [["fecha", [2027, 3, 15]]], "otro año");
    assert.deepEqual(await after("Establecer", "fecha", "fecha", [2027, 3, 15]), []);

    call("ListaDesplegable", "opcion", ["Uno", "Dos"]); on("opcion", "seleccion_cambiada");
    assert.deepEqual(await after("Establecer", "opcion", "opciones", ["Tres", "Dos"]), [["opcion", 0, "Tres"]], "otro texto en el mismo lugar");
    assert.deepEqual(await after("Establecer", "opcion", "opciones", ["Tres", "Cuatro"]), []);

    call("CuadroLista", "lista"); for (const id of ["a", "b", "c"]) { call("Etiqueta", id, id); }
    call("Anexar", "lista", "a"); call("Anexar", "lista", "b"); call("Establecer", "lista", "seleccion", 0); on("lista", "seleccion_cambiada");
    assert.deepEqual(await after("Preponer", "lista", "c"), [["lista", 1]], "la fila elegida baja un lugar");
    assert.deepEqual(await after("Establecer", "lista", "modo_seleccion", "multiple"), [["lista", [1]]]);
    assert.deepEqual(await after("Quitar", "lista", "c"), [["lista", [0]]]);
    assert.deepEqual(await after("Establecer", "lista", "modo_seleccion", "ninguno"), [["lista", null]]);

    call("Tabla", "tabla", ["N"]); call("Establecer", "tabla", "datos", [[1], [2], [3]]);
    call("Establecer", "tabla", "seleccion", 1); on("tabla", "seleccion_cambiada");
    assert.deepEqual(await after("AnexarFila", "tabla", [4]), []);
    assert.deepEqual(await after("QuitarFila", "tabla", 0), [["tabla", 0]], "la fila elegida sube un lugar");
    assert.deepEqual(await after("LimpiarFilas", "tabla"), [["tabla", -1]]);
});

test("GUI callbacks: vida pendiente tras cerrar ventana, errores localizados y sin unhandledRejection", async t => {
    const native = fakeGtk();
    native.Gtk.Button = class extends native.Gtk.Box { getLabel() { return this.label; } };
    const session = await Function(`return (${getGuiRuntimeFactorySource()})`)()(native.binding, { invokeCallback: invokeGuiCallback });
    t.after(() => session.dispose());
    const call = (name, ...args) => session.invoke(name, args);
    call("Ventana", "v", ""); call("Boton", "b", "Acción"); call("Contener", "v", "b");
    let resume, entered;
    const started = new Promise(resolve => { entered = resolve; });
    const gate = new Promise(resolve => { resume = resolve; });
    const error = new Error("Fallo del programa");
    const location = { line: 17, column: 3 };
    call("Conectar", "b", "clic", createGuiCallbackReference(async () => { entered(); await gate; throw error; }, false, location));
    native.all[1].emit("clicked"); await started;
    call("Cerrar", "v");
    let ended = false;
    const idle = session.waitForIdle(); idle.then(() => { ended = true; }, () => { ended = true; });
    await Promise.resolve(); assert.equal(ended, false);
    resume(); await assert.rejects(idle, thrown => thrown === error && thrown.location === location);
    assert.equal(native.all[1].signals.size, 0);
});

test("GUI respuestas: van en orden y de una en una, salvo mientras una espera a una persona", async () => {
    const log = [], alive = { id: "c", live: true }, closed = { id: "x", live: false };
    const responses = createGuiResponses({ canAnswer: record => record.live, track: promise => promise,
        invokeCallback: (reference, id, args, immediate) => immediate ? args[0] : Promise.resolve().then(() => reference.callback(id, ...args)) });
    const steps = async (name, pause) => { log.push(name + "1"); await (pause ? responses.whileWaiting(pause) : null); log.push(name + "2"); await null; log.push(name + "3"); };
    let answered;
    const person = new Promise(resolve => { answered = resolve; });
    const send = (callback, synchronous, record = alive) => responses.dispatch({ callback, synchronous }, record, [], false);

    send(() => steps("a"), false); send(() => steps("b", person), false); send(() => { log.push("c"); }, true); send(() => steps("d"), false);
    send(() => { log.push("no"); }, true, closed);
    assert.equal(responses.dispatch({ callback() {} }, alive, [true], true), true, "una respuesta inmediata no espera turno");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(log, ["a1", "a2", "a3", "b1", "c", "d1", "d2", "d3"]);

    // Al volver, la que esperaba tampoco interrumpe a la que esté en marcha.
    send(() => steps("e"), false); answered();
    await responses.settle();
    assert.deepEqual(log.slice(8), ["e1", "e2", "e3", "b2", "b3"]);

    // Una que falla deja libre el turno, y la siguiente ya encuentra cerrado el componente.
    const failing = createGuiResponses({ canAnswer: record => record.live, track: promise => promise.catch(() => {}),
        invokeCallback: async reference => reference.callback() });
    failing.dispatch({ callback() { alive.live = false; throw new Error("fallo"); } }, alive, [], false);
    failing.dispatch({ callback() { log.push("tarde"); } }, alive, [], false);
    await failing.settle();
    assert.equal(log.includes("tarde"), false);
});

test("GUI loop: iteración no bloqueante acotada y sin fuentes después de detener", async () => {
    let iterations = 0;
    const stop = createGuiEventLoop({ MainContext: { default: () => ({ iteration(block) {
        assert.equal(block, false); iterations++; return true;
    } }) } }, assert.fail);
    await new Promise(resolve => setTimeout(resolve, 3));
    stop();
    assert.ok(iterations > 0 && iterations <= 32);
    const count = iterations;
    await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(iterations, count);
});
