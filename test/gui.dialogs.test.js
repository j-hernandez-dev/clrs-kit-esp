import test from "node:test";
import assert from "node:assert/strict";
import { fakeDialogs } from "./fixtures/gui/FakeDialogs.js";
import { fakeGtk } from "./fixtures/gui/FakeGtk.js";
import { getGuiRuntimeFactorySource } from "../src/runtime/gui/GuiRuntimeSource.js";
import { invokeGuiCallback, createGuiCallbackReference } from "../src/compiler/gui/GuiCallbackBridge.js";

async function setup(t) {
    const native = fakeGtk();
    const dialogs = fakeDialogs();
    Object.assign(native.Gtk, dialogs.Gtk);
    Object.assign(native.binding.default.require("Gio"), dialogs.Gio);
    native.binding.default.getGType = dialogs.gi.getGType;
    const session = await Function(`return (${getGuiRuntimeFactorySource()})`)()(native.binding, { invokeCallback: invokeGuiCallback });
    t.after(() => session.dispose());
    return { ...dialogs, native, session, call: (name, ...args) => session.invoke(name, args) };
}

test("GUI diálogos: configuración, copias, índices y padre de misma sesión", async t => {
    const { call, operations } = await setup(t);
    call("DialogoAlerta", "a", "Mensaje"); call("DialogoArchivo", "f");
    assert.throws(() => call("Mostrar", "a"), { code: "CLRS_GUI_ACTION_NOT_SUPPORTED" });
    assert.throws(() => call("Obtener", "f", "visible"), { code: "CLRS_GUI_PROPERTY_NOT_FOUND" });
    assert.throws(() => call("Establecer", "a", "boton_cancelar", 0), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    const buttons = ["No", "Sí"];
    call("Establecer", "a", "botones", buttons); buttons[0] = "Alterado";
    call("Establecer", "a", "boton_cancelar", 1);
    assert.throws(() => call("Establecer", "a", "botones", []), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    assert.deepEqual(call("Obtener", "a", "botones"), ["No", "Sí"]);
    call("Establecer", "f", "filtros", [["Texto", ["*.txt"]]]);
    call("Establecer", "f", "filtro_predeterminado", 0);
    const filters = call("Obtener", "f", "filtros"); filters[0][1].push("*");
    assert.deepEqual(call("Obtener", "f", "filtros"), [["Texto", ["*.txt"]]]);
    assert.throws(() => call("AbrirArchivo", "f", "ajena"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
    assert.throws(() => call("AbrirArchivo", "f", "a"), { code: "CLRS_GUI_WRONG_COMPONENT_TYPE" });
    assert.equal(operations.length, 0);
});

for (const [action, method, multiple, empty] of [
    ["AbrirArchivo", "open", false, null], ["AbrirArchivos", "openMultiple", true, []],
    ["GuardarArchivo", "save", false, null], ["ElegirCarpeta", "selectFolder", false, null],
    ["ElegirCarpetas", "selectMultipleFolders", true, []]
]) {
    test(`GUI diálogos: ${action} devuelve rutas/cancelación y rechaza recursos remotos`, async t => {
        const { call, operations, file, list } = await setup(t);
        call("DialogoArchivo", "f");
        const selected = call(action, "f", null);
        assert.equal(operations.at(-1).method, method);
        operations.at(-1).complete(null, multiple ? list([file("C:/á/a.txt"), file("/b")]) : file("/a"));
        assert.deepEqual(await selected, multiple ? ["C:/á/a.txt", "/b"] : "/a");
        for (const error of [new Error("Dismissed by user"), Object.assign(new Error("Traducido"), { domain: 10, code: 2 })]) {
            const dismissed = call(action, "f", null); operations.at(-1).complete(error);
            assert.deepEqual(await dismissed, empty);
        }
        const remote = call(action, "f", null);
        operations.at(-1).complete(null, multiple ? list([file(null)]) : file(null));
        await assert.rejects(remote, { code: "CLRS_GUI_FILE_NOT_LOCAL" });
        const failure = call(action, "f", null);
        operations.at(-1).complete(new Error("Failed to cancel private-uri"));
        await assert.rejects(failure, error => error.code === "CLRS_GUI_NATIVE_OPERATION_FAILED" && !error.message.includes("private"));
    });
}

test("GUI diálogos: los filtros son para archivos, y no se usan al elegir carpetas", async t => {
    const { call, operations } = await setup(t);
    call("DialogoArchivo", "f");
    call("Establecer", "f", "titulo", "Elige");
    call("Establecer", "f", "filtros", [["Texto", ["*.txt"]]]); call("Establecer", "f", "filtro_predeterminado", 0);
    for (const [action, filtered] of [["AbrirArchivo", true], ["GuardarArchivo", true], ["ElegirCarpeta", false], ["ElegirCarpetas", false]]) {
        call(action, "f", null);
        const { native } = operations.at(-1);
        assert.deepEqual([native.Title, native.Filters !== undefined, native.DefaultFilter !== undefined], ["Elige", filtered, filtered], action);
    }
    assert.deepEqual(call("Obtener", "f", "filtros"), [["Texto", ["*.txt"]]]);
});

test("GUI diálogos: alertas esperan elección; Mostrar no espera pero conserva vida sin ventanas", async t => {
    const { call, session, operations } = await setup(t);
    call("DialogoAlerta", "a", "Mensaje");
    call("Establecer", "a", "botones", ["No", "Sí"]);
    const selected = call("ElegirAlerta", "a", null);
    operations.at(-1).complete(null, 1); assert.equal(await selected, 1);
    const cancel = call("ElegirAlerta", "a", null);
    operations.at(-1).complete(new Error("Dismissed by user")); assert.equal(await cancel, -1);
    assert.equal(call("MostrarAlerta", "a", null), undefined);
    let finished = false;
    const idle = session.waitForIdle().then(() => { finished = true; });
    await Promise.resolve(); assert.equal(finished, false);
    operations.at(-1).complete(null, 0);
    await idle; assert.equal(finished, true);
});

test("GUI diálogos: operaciones concurrentes aisladas y cancelación al destruir padre", async t => {
    const { call, session, operations } = await setup(t);
    call("Ventana", "v", "Padre"); call("DialogoAlerta", "a", "Original");
    const first = call("ElegirAlerta", "a", "v");
    call("Establecer", "a", "mensaje", "Modificado");
    const second = call("ElegirAlerta", "a", "v");
    assert.notEqual(operations[0].native, operations[1].native);
    assert.equal(operations[0].native.Message, "Original");
    assert.equal(operations[1].native.Message, "Modificado");
    call("Cerrar", "v");
    assert.deepEqual(await Promise.all([first, second]), [-1, -1]);
    await session.waitForIdle();
    assert.ok(operations.every(operation => operation.cancellable.cancelled && operation.completed));
});

test("GUI diálogos: un Dialogo puede ser la ventana de una alerta y de un selector de archivos", async t => {
    const { call, session, operations } = await setup(t);
    call("Ventana", "v", "Principal"); call("Dialogo", "d", "Datos", "v");
    call("DialogoAlerta", "a", "¿Guardar?"); call("DialogoArchivo", "f");
    call("Mostrar", "v"); call("Mostrar", "d");
    const choice = call("ElegirAlerta", "a", "d"), path = call("AbrirArchivo", "f", "d");
    assert.equal(operations.length, 2);
    call("Cerrar", "v"); // El diálogo se cierra con su ventana y cancela lo que esperaba.
    assert.deepEqual(await Promise.all([choice, path]), [-1, null]);
    await session.waitForIdle();
});

test("GUI diálogos: dispose cancela pendientes y los errores de alertas sin espera se observan", async t => {
    const { call, session, operations } = await setup(t);
    call("DialogoAlerta", "a", "Mensaje"); call("MostrarAlerta", "a", null);
    operations.at(-1).complete(new Error("private native error"));
    await assert.rejects(session.waitForIdle(), { code: "CLRS_GUI_NATIVE_OPERATION_FAILED" });
    const other = await setup(t);
    other.call("DialogoArchivo", "f");
    const result = other.call("AbrirArchivos", "f", null);
    await other.session.dispose(); await other.session.dispose();
    assert.deepEqual(await result, []);
    assert.ok(other.operations.every(operation => operation.cancellable.cancelled));
});

test("GUI diálogos: esquemas GTK ausentes fallan antes de abrir, sin afectar alertas ni controles", async t => {
    const { call, native, operations } = await setup(t);
    native.binding.default.require("Gio").SettingsSchemaSource.getDefault = () => null;
    call("Ventana", "v", "Título"); call("DialogoArchivo", "f"); call("DialogoAlerta", "a", "Mensaje");
    for (const action of ["AbrirArchivo", "AbrirArchivos", "GuardarArchivo", "ElegirCarpeta", "ElegirCarpetas"]) {
        assert.throws(() => call(action, "f", null), { code: "CLRS_GUI_DIALOG_RESOURCES_UNAVAILABLE" });
    }
    assert.equal(operations.length, 0);
    const result = call("ElegirAlerta", "a", "v");
    operations.at(-1).complete(null, 0); assert.equal(await result, 0);
});

test("GUI diálogos: fallo de callback desbloquea la espera principal y conserva el primer error", async t => {
    const { call, native, session } = await setup(t);
    native.Gtk.Button = class extends native.Gtk.Box {};
    call("Ventana", "v", "Título"); call("Boton", "b", "Falla"); call("DialogoAlerta", "a", "Mensaje");
    const error = new Error("Fallo del usuario");
    call("Conectar", "b", "clic", createGuiCallbackReference(async () => { throw error; }, false));
    const awaited = call("ElegirAlerta", "a", "v");
    native.all[1].emit("clicked");
    assert.equal(await awaited, -1);
    await assert.rejects(session.waitForIdle(), thrown => thrown === error);
    assert.throws(() => call("ObtenerTema"), thrown => thrown === error);
});
