import test from "node:test";
import assert from "node:assert/strict";
import { fakeGtk } from "./fixtures/gui/FakeGtk.js";
import { getGuiRuntimeFactorySource } from "../src/runtime/gui/GuiRuntimeSource.js";
import { GuiRuntimePreparation } from "../src/compiler/gui/GuiRuntimePreparation.js";
import { createGuiCallbackReference, invokeGuiCallback } from "../src/compiler/gui/GuiCallbackBridge.js";
import { build } from "esbuild";
import { fakeModels } from "./fixtures/gui/FakeModels.js";
import { fakeDialogs } from "./fixtures/gui/FakeDialogs.js";

const factory = Function(`return (${getGuiRuntimeFactorySource()})`)();
async function setup(t) {
    const native = fakeGtk();
    const session = await factory(native.binding, { programKey: "private", invokeCallback: invokeGuiCallback });
    t.after(() => session.dispose());
    return { ...native, native, session, call: (name, ...args) => session.invoke(name, args) };
}

test("GUI base: fábrica autocontenida también después del bundling del Host", async () => {
    const result = await build({ entryPoints: ["src/runtime/gui/GuiRuntimeSource.js"],
        bundle: true, platform: "node", format: "esm", target: "node22", minifySyntax: true, write: false });
    const bundled = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
    const native = fakeGtk();
    const models = fakeModels();
    const dialogs = fakeDialogs();
    Object.assign(native.Gtk, dialogs.Gtk);
    Object.assign(native.binding.default.require("Gio"), dialogs.Gio);
    native.binding.default.getGType = dialogs.gi.getGType;
    native.Gtk.DropDown = models.Gtk.DropDown; native.Gtk.StringList = models.Gtk.StringList;
    const session = await Function(`return (${bundled.getGuiRuntimeFactorySource()})`)()(native.binding, { invokeCallback: invokeGuiCallback });
    try {
        session.invoke("Ventana", ["v", "Título"]);
        assert.equal(session.invoke("Obtener", ["v", "titulo"]), "Título");
        session.invoke("ListaDesplegable", ["d", ["Uno", "Dos"]]);
        session.invoke("Establecer", ["d", "seleccion", 1]);
        assert.equal(session.invoke("Obtener", ["d", "valor"]), "Dos");
        assert.throws(() => session.invoke("Ventana", ["v", ""]), { code: "CLRS_GUI_DUPLICATE_ID" });
        session.invoke("DialogoAlerta", ["a", "Mensaje"]);
        session.invoke("Establecer", ["a", "botones", ["No", "Sí"]]);
        const chosen = session.invoke("ElegirAlerta", ["a", "v"]);
        dialogs.operations.at(-1).complete(null, 1);
        assert.equal(await chosen, 1);
        session.invoke("Conectar", ["v", "cerrar", createGuiCallbackReference(() => false, true)]);
        session.invoke("Cerrar", ["v"]);
    } finally { await session.dispose(); }
});

test("GUI base: fuente canónica disponible por defecto sin cargar GTK en el Host", async () => {
    const preparation = new GuiRuntimePreparation({ dependencyManager: { ensure: async () => ({ entryUrl: "file:///gtk.mjs" }) } });
    assert.deepEqual(await preparation.prepare({ semanticModel: {} }), {});
    const context = await preparation.prepare({ semanticModel: { gui: { usage: { requiresGui: true } } } });
    assert.equal(context.gui.factorySource, getGuiRuntimeFactorySource());
});

test("GUI base: dos clases de ventana, IDs únicos y registro privado por sesión", async t => {
    const { call, session, apps, Gtk } = await setup(t);
    call("Ventana", "v", "General"); call("VentanaAplicacion", "app", "Integrada");
    assert.ok(apps[0].windows[0] instanceof Gtk.Window);
    assert.ok(apps[0].windows[1] instanceof Gtk.ApplicationWindow);
    assert.throws(() => call("Caja", "v", "vertical", 0), { code: "CLRS_GUI_DUPLICATE_ID" });
    assert.deepEqual(Object.keys(session).sort(), ["dispose", "invoke", "settle", "waitForIdle", "whileWaiting"]);
    const other = await setup(t);
    assert.throws(() => other.call("Mostrar", "v"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
    other.call("Ventana", "v", "Otro proceso");
    call("Cerrar", "v");
    assert.throws(() => call("Mostrar", "v"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
    assert.throws(() => call("Ventana", "v", "Reuso"), { code: "CLRS_GUI_DUPLICATE_ID" });
});

test("GUI base: propiedades curadas, dominios, enums y tamaño solicitado", async t => {
    const { call, apps } = await setup(t);
    call("Ventana", "v", "Título");
    call("Establecer", "v", "ancho", 320);
    call("Establecer", "v", "alto", 240);
    assert.deepEqual(apps[0].windows[0].requestedSize, [320, 240]);
    assert.equal(call("Obtener", "v", "ancho"), 320);
    call("Establecer", "v", "alineacion_horizontal", "rellenar");
    assert.equal(apps[0].windows[0].halign, 0);
    assert.equal(call("Obtener", "v", "alineacion_horizontal"), "rellenar");
    assert.throws(() => call("Establecer", "v", "activa", false), { code: "CLRS_GUI_PROPERTY_READ_ONLY" });
    assert.throws(() => call("Establecer", "v", "opacidad", 2), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    assert.throws(() => call("Establecer", "v", "ancho", 2 ** 40), { code: "CLRS_GUI_INVALID_ARGUMENT" });
    for (const name of ["__proto__", "constructor", "application"]) {
        assert.throws(() => call("Obtener", "v", name), { code: "CLRS_GUI_PROPERTY_NOT_FOUND" });
    }
    assert.equal(call("Enfocar", "v"), true);
    call("Maximizar", "v"); call("PantallaCompleta", "v"); call("Minimizar", "v");
    assert.equal(call("Obtener", "v", "maximizada"), true);
    call("Restaurar", "v");
    assert.equal(call("Obtener", "v", "maximizada"), false);
    assert.equal(call("Obtener", "v", "pantalla_completa"), false);
});

test("GUI base: se lee el número que se escribió, aunque GTK lo guarde con menos precisión", async t => {
    const { call, all } = await setup(t);
    call("CampoEntrada", "e");
    const [entry] = all;
    for (const value of [0, 0.042, 1 / 3, 0.5, 1]) {
        for (const name of ["opacidad", "alineacion_texto"]) {
            call("Establecer", "e", name, value);
            assert.equal(call("Obtener", "e", name), value, name);
        }
    }
    assert.equal(entry.getAlignment(), 1);
    // Si cambia por otra vía, manda lo que tiene GTK.
    call("Establecer", "e", "opacidad", 0.5); entry.opacity = 0.2;
    assert.equal(call("Obtener", "e", "opacidad"), 0.2);
});

test("GUI base: quitar un icono que no hay conserva el texto o la imagen", async t => {
    const { call, all } = await setup(t);
    call("Boton", "b", "Guardar"); call("BotonAlternable", "a", "Fijar"); call("Enlace", "e", "https://example.invalid", "Ayuda");
    for (const [id, text] of [["b", "Guardar"], ["a", "Fijar"], ["e", "Ayuda"]]) {
        call("Establecer", id, "icono", null);
        assert.deepEqual([call("Obtener", id, "texto"), call("Obtener", id, "icono")], [text, null], id);
        call("Establecer", id, "icono", "document-save");
        assert.deepEqual([call("Obtener", id, "texto"), call("Obtener", id, "icono")], ["", "document-save"], id);
        call("Establecer", id, "icono", null);
        assert.deepEqual([call("Obtener", id, "texto"), call("Obtener", id, "icono")], ["", null], id);
    }
    call("Imagen", "i", "foto.png");
    call("Establecer", "i", "icono", null);
    assert.equal(all.at(-1).file, "foto.png");
});

test("GUI base: Imagen cambia de fuente y se limpia; IndicadorCarga empieza y para", async t => {
    const { call, all } = await setup(t);
    call("Imagen", "i", "foto.png");
    const [image] = all;
    call("Establecer", "i", "icono", "edit-copy"); assert.deepEqual([image.file, call("Obtener", "i", "icono")], [null, "edit-copy"]);
    call("Establecer", "i", "archivo", "otra.png"); assert.deepEqual([image.file, call("Obtener", "i", "icono")], ["otra.png", null]);
    call("LimpiarImagen", "i"); assert.equal(image.file, null);
    call("Establecer", "i", "tamano_pixel", 24); assert.equal(call("Obtener", "i", "tamano_pixel"), 24);
    call("IndicadorCarga", "c"); assert.equal(call("Obtener", "c", "activo"), false);
    call("Iniciar", "c"); assert.equal(call("Obtener", "c", "activo"), true);
    call("Parar", "c"); assert.equal(call("Obtener", "c", "activo"), false);
});

test("GUI base: lo que GTK no puede guardar se rechaza, en lugar de perderse", async t => {
    const { call } = await setup(t);
    call("CampoEntrada", "e"); call("Cuadricula", "g");
    for (const [id, name, limit] of [["e", "margen_superior", 32767], ["e", "margen_fin", 32767],
        ["g", "separacion_filas", 32767], ["g", "separacion_columnas", 32767], ["e", "longitud_maxima", 65535]]) {
        call("Establecer", id, name, limit);
        assert.throws(() => call("Establecer", id, name, limit + 1), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" }, name);
        assert.equal(call("Obtener", id, name), limit, name);
    }
    // Un texto de GTK termina en el carácter nulo: lo que sigue desaparecería.
    assert.throws(() => call("Establecer", "e", "texto", "a\0b"), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    assert.throws(() => call("Etiqueta", "t", "a\0b"), { code: "CLRS_GUI_INVALID_ARGUMENT" });
});

test("GUI base: contención única/múltiple, orden, cuadrícula, ciclos y retiro explícito", async t => {
    const { call, all } = await setup(t);
    call("Ventana", "v", ""); call("Caja", "a", "vertical", 1);
    call("Caja", "b", "horizontal", 0); call("Cuadricula", "g");
    call("ContenedorDesplazable", "s");
    call("Contener", "v", "a"); call("Anexar", "a", "b"); call("Preponer", "a", "g");
    assert.deepEqual(all[1].children, [all[3], all[2]]);
    assert.throws(() => call("Contener", "v", "s"), { code: "CLRS_GUI_PARENT_CONFLICT" });
    assert.throws(() => call("Anexar", "b", "a"), { code: "CLRS_GUI_PARENT_CONFLICT" });
    assert.throws(() => call("Anexar", "b", "b"), { code: "CLRS_GUI_PARENT_CONFLICT" });
    assert.throws(() => call("Contener", "s", "v"), { code: "CLRS_GUI_WRONG_COMPONENT_TYPE" });
    assert.throws(() => call("Quitar", "s", "b"), { code: "CLRS_GUI_CHILD_NOT_FOUND" });
    call("Quitar", "a", "b");
    assert.throws(() => call("Colocar", "g", "b", -1, 2, 3, 4), { code: "CLRS_GUI_INVALID_ARGUMENT" });
    call("Colocar", "g", "b", 1, 2, 3, 4);
    assert.deepEqual(all[2].position, [1, 2, 3, 4]);
    call("Quitar", "g", "b"); call("Contener", "s", "b");
    call("Quitar", "s", "b"); call("Anexar", "a", "b");
    call("Cerrar", "v");
    assert.throws(() => call("Mostrar", "b"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
});

test("GUI base: no impone tema; modo sistema restaura preferencia sin sustituir tema elegido", async t => {
    const { call, native, session } = await setup(t);
    assert.equal(native.writes, 0);
    assert.equal(call("ObtenerTema"), "Tema inicial");
    assert.equal(call("ObtenerModoTema"), "sistema");
    call("EstablecerModoTema", "oscuro"); call("EstablecerTema", "Tema elegido");
    call("EstablecerModoTema", "claro"); call("EstablecerModoTema", "sistema");
    assert.equal(native.theme.gtkApplicationPreferDarkTheme, false);
    assert.equal(call("ObtenerTema"), "Tema elegido");
    assert.throws(() => call("EstablecerTema", ""), { code: "CLRS_GUI_INVALID_THEME_NAME" });
    assert.throws(() => call("EstablecerModoTema", "auto"), { code: "CLRS_GUI_INVALID_THEME_MODE" });
    await session.waitForIdle(); await session.dispose();
    assert.equal(native.theme.gtkThemeName, "Tema inicial");
});

test("GUI base: ocultar no destruye y sólo la última ventana permite terminar", async t => {
    const { call, session, apps } = await setup(t);
    call("Ventana", "a", "A"); call("Ventana", "b", "B");
    call("Mostrar", "a"); call("Ocultar", "a");
    let ended = false;
    const idle = session.waitForIdle().then(() => { ended = true; });
    await Promise.resolve(); assert.equal(ended, false);
    call("Cerrar", "b"); await Promise.resolve(); assert.equal(ended, false);
    call("Establecer", "a", "ocultar_al_cerrar", true); call("Cerrar", "a");
    assert.equal(apps[0].getWindows().length, 1);
    call("Establecer", "a", "ocultar_al_cerrar", false); call("Cerrar", "a");
    await idle; assert.equal(ended, true);
});

test("GUI base: una ventana retirada por GTK fuera de Cerrar invalida también sus hijos", async t => {
    const { call, apps, session } = await setup(t);
    call("VentanaAplicacion", "v", ""); call("Caja", "c", "vertical", 0); call("Contener", "v", "c");
    apps[0].windows[0].destroy();
    await session.waitForIdle();
    assert.throws(() => call("Mostrar", "c"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
});

test("GUI base: callback cerrar inmediato, rechazo de async y propagación del fallo", async t => {
    const { call, session, apps } = await setup(t);
    call("Ventana", "v", "");
    assert.throws(() => call("Conectar", "v", "cerrar", createGuiCallbackReference(async () => false, false)),
        { code: "CLRS_GUI_CALLBACK_REQUIRES_SYNC" });
    let veto = true;
    const failure = new Error("Fallo de usuario");
    call("Conectar", "v", "cerrar", createGuiCallbackReference(id => {
        assert.equal(id, "v"); if (veto) { return true; } throw failure;
    }, true));
    call("Cerrar", "v"); assert.equal(apps[0].windows.length, 1);
    veto = false; call("Cerrar", "v");
    await assert.rejects(session.waitForIdle(), error => error === failure);
    await session.dispose();
    assert.equal(apps[0].windows.length, 0);
});

test("GUI base: limpieza idempotente sin tocar tema no modificado y sin señales retenidas", async t => {
    const { call, session, native } = await setup(t);
    call("Ventana", "v", ""); call("Caja", "b", "vertical", 0); call("Contener", "v", "b");
    call("Conectar", "v", "cerrar", createGuiCallbackReference(() => true, true));
    await session.dispose(); await session.dispose(); await session.waitForIdle();
    assert.equal(native.writes, 0);
    assert.equal(native.apps[0].holds, 0);
    assert.equal(native.apps[0].signals.size, 0);
    assert.ok(native.all.every(widget => widget.signals.size === 0));
    assert.equal(native.apps[0].quitCalled, true);
    assert.throws(() => call("ObtenerTema"), { code: "CLRS_GUI_RUNTIME_CLOSED" });
});

test("GUI base: errores nativos sin filtrar objetos", async t => {
    const { call, apps } = await setup(t);
    call("Ventana", "v", "");
    apps[0].windows[0].present = () => { throw new Error("private native details"); };
    assert.throws(() => call("Mostrar", "v"), error => error.code === "CLRS_GUI_NATIVE_OPERATION_FAILED"
        && !error.message.includes("private"));
});

test("GUI base: restricciones GTK se validan antes de modificar contención o tamaño", async t => {
    const { call } = await setup(t);
    call("ContenedorDesplazable", "s"); call("Cuadricula", "g"); call("Caja", "c", "vertical", 0);
    call("Establecer", "s", "ancho_contenido_maximo", 100);
    assert.throws(() => call("Establecer", "s", "ancho_contenido_minimo", 200), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    assert.equal(call("Obtener", "s", "ancho_contenido_minimo"), -1);
    call("Establecer", "s", "ancho_contenido_minimo", 50);
    assert.throws(() => call("Establecer", "s", "ancho_contenido_maximo", 30), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    call("Establecer", "s", "ancho_contenido_maximo", -1);
    assert.throws(() => call("Colocar", "g", "c", 2147483647, 0, 1, 1), { code: "CLRS_GUI_INVALID_ARGUMENT" });
    call("Contener", "s", "c"); // El rechazo previo no dejó un padre lógico fantasma.
});

test("GUI base: fallo de bootstrap usa el canal público sin exponer el binding", async () => {
    await assert.rejects(factory({ default: { require() { throw new Error("binding-private-location"); } } }, {}),
        error => error.name === "CLRSUserError" && error.code === "CLRS_GUI_NATIVE_OPERATION_FAILED"
            && !error.message.includes("private"));
});

test("GUI base: cursor conserva el propio de GTK, cubre el widget interno y se repone", async t => {
    const { call, Gtk, all } = await setup(t);
    Gtk.Entry = class extends Gtk.Box {
        inner = new Gtk.Box();
        constructor() { super(); this.inner.cursorName = "text"; }
        getDelegate() { return this.inner; }
    };
    call("Ventana", "v", ""); call("CampoEntrada", "e"); call("Contener", "v", "e");
    const window = all.find(item => item instanceof Gtk.Window), entry = all.find(item => item instanceof Gtk.Entry);
    assert.equal(call("Obtener", "e", "cursor"), null);
    for (const [name, native] of Object.entries({ normal: "default", puntero: "pointer", texto: "text", espera: "wait",
        cruz: "crosshair", mover: "move", prohibido: "not-allowed" })) {
        for (const [id, widget] of [["v", window], ["e", entry]]) {
            call("Establecer", id, "cursor", name);
            assert.equal(call("Obtener", id, "cursor"), name); assert.equal(widget.cursorName, native);
        }
        assert.equal(entry.inner.cursorName, native);
    }
    call("Establecer", "e", "cursor", "espera");
    entry.inner.setCursorFromName("none"); assert.equal(entry.inner.cursorName, "none", "GTK oculta el puntero al escribir");
    entry.inner.setCursorFromName("text"); assert.equal(entry.inner.cursorName, "wait", "y no recupera el suyo");
    call("Establecer", "e", "cursor", null);
    assert.equal(call("Obtener", "e", "cursor"), null);
    assert.deepEqual([entry.cursorName ?? null, entry.inner.cursorName], [null, "text"]);
    for (const invalid of ["wait", "url(x.png)", "", 1, false]) {
        assert.throws(() => call("Establecer", "e", "cursor", invalid), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    }
    call("Establecer", "e", "cursor", "cruz"); call("Cerrar", "v");
    assert.equal([...entry.inner.signals.values()].length, 0, "cerrar retira la vigilancia del cursor");
});

test("GUI base: BotonRadio excluye sólo en su grupo y avisa cuando el grupo es estable", async t => {
    const { call, Gtk, all } = await setup(t);
    const seen = [];
    call("Ventana", "v", ""); call("Caja", "c", "vertical", 0); call("Contener", "v", "c");
    for (const [id, group] of [["a", "uno"], ["x", "dos"], ["b", "uno"], ["d", "uno"]]) {
        call("BotonRadio", id, id.toUpperCase(), group); call("Anexar", "c", id);
        call("Conectar", id, "alternado", createGuiCallbackReference((source, active) =>
            seen.push([source, active, ["a", "b", "d", "x"].filter(other => call("Obtener", other, "activo")).join()]), false));
    }
    const settle = () => new Promise(resolve => setImmediate(resolve));
    const active = () => ["a", "b", "d", "x"].map(id => call("Obtener", id, "activo"));
    assert.deepEqual(active(), [false, false, false, false]);
    assert.equal(call("Obtener", "b", "grupo"), "uno");
    assert.throws(() => call("Establecer", "b", "grupo", "dos"), { code: "CLRS_GUI_PROPERTY_READ_ONLY" });
    call("Establecer", "x", "activo", true); call("Establecer", "a", "activo", true); await settle();
    assert.deepEqual(active(), [true, false, false, true]);
    seen.length = 0;
    call("Establecer", "b", "activo", true); await settle();
    assert.deepEqual(seen, [["a", false, "b,x"], ["b", true, "b,x"]], "primero el que se apaga, con el grupo ya estable");
    seen.length = 0;
    call("Establecer", "b", "activo", true); await settle();
    assert.deepEqual(seen, [], "activar el activo no avisa");
    call("Establecer", "b", "activo", false); await settle();
    assert.deepEqual(seen, [["b", false, "x"]], "el grupo puede quedar sin selección");
    assert.equal(all.filter(item => item instanceof Gtk.CheckButton).length, 6, "un botón interno por grupo");
    // Sin el primero que se creó, los demás siguen siendo excluyentes.
    call("Quitar", "c", "a"); call("Establecer", "a", "activo", true); call("Establecer", "d", "activo", true);
    assert.deepEqual(active(), [false, false, true, true]);
});

test("GUI base: al cerrar su ventana un radio deja el grupo y el nombre se puede reutilizar", async t => {
    const { call, Gtk, all } = await setup(t);
    call("Ventana", "v", ""); call("Ventana", "w", "");
    call("BotonRadio", "a", "A", "g"); call("Contener", "v", "a");
    call("BotonRadio", "b", "B", "g"); call("Contener", "w", "b");
    const [first, anchor, second] = all.filter(item => item instanceof Gtk.CheckButton);
    assert.equal(first.group, anchor.group);
    call("Establecer", "a", "activo", true); call("Cerrar", "v");
    assert.deepEqual([...anchor.group], [anchor, second]);
    assert.equal(call("Obtener", "b", "activo"), false);
    call("Cerrar", "w");
    assert.deepEqual([...anchor.group], [anchor]);
    call("BotonRadio", "c", "C", "g");
    assert.notEqual(all.at(-2).group, anchor.group, "el grupo vacío no se conserva");
});

test("GUI base: Interruptor avisa una vez por cambio", async t => {
    const { call } = await setup(t);
    const seen = [];
    call("Interruptor", "i"); assert.equal(call("Obtener", "i", "activo"), false);
    assert.equal(call("Obtener", "i", "alineacion_horizontal"), "inicio", "rellenar deforma el interruptor");
    assert.equal(call("Obtener", "i", "alineacion_vertical"), "centro");
    call("Conectar", "i", "alternado", createGuiCallbackReference((id, active) => seen.push([id, active]), false));
    for (const value of [true, true, false]) { call("Establecer", "i", "activo", value); }
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(seen, [["i", true], ["i", false]]);
    for (const name of ["texto", "grupo", "indeterminado"]) {
        assert.throws(() => call("Obtener", "i", name), { code: "CLRS_GUI_PROPERTY_NOT_FOUND" });
    }
    assert.throws(() => call("Establecer", "i", "activo", 1), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
});

test("GUI base: Grupo, Expandible e Insignia contienen un solo hijo y lo devuelven sin padre", async t => {
    const { call } = await setup(t);
    call("Caja", "fuera", "vertical", 0);
    for (const [name, id] of [["Grupo", "g"], ["Expandible", "x"], ["Insignia", "i"]]) {
        const [first, second] = [id + "1", id + "2"];
        call(name, id, "Texto"); call("Caja", first, "vertical", 0); call("Caja", second, "vertical", 0);
        call("Contener", id, first);
        assert.throws(() => call("Contener", id, second), { code: "CLRS_GUI_PARENT_CONFLICT" }, name);
        assert.throws(() => call("Anexar", first, id), { code: "CLRS_GUI_PARENT_CONFLICT" }, `${name}: un ciclo`);
        assert.throws(() => call("Anexar", "fuera", first), { code: "CLRS_GUI_PARENT_CONFLICT" }, name);
        assert.throws(() => call("Quitar", id, second), { code: "CLRS_GUI_CHILD_NOT_FOUND" }, name);
        assert.throws(() => call("Anexar", id, second), { code: "CLRS_GUI_ACTION_NOT_SUPPORTED" }, name);
        call("Quitar", id, first); call("Anexar", "fuera", first); call("Contener", id, second);
        call("Anexar", "fuera", id);
    }
});

test("GUI base: un título vacío quita la leyenda de Grupo y se lee como cadena", async t => {
    const { call, Gtk, all } = await setup(t);
    call("Grupo", "a", "Datos"); call("Grupo", "b", "");
    const [first, second] = all.filter(item => item instanceof Gtk.Frame);
    assert.deepEqual([first.label, second.label], ["Datos", null]);
    assert.deepEqual([call("Obtener", "a", "titulo"), call("Obtener", "b", "titulo")], ["Datos", ""]);
    call("Establecer", "a", "titulo", ""); call("Establecer", "b", "titulo", "Más");
    assert.deepEqual([first.label, second.label], [null, "Más"]);
    assert.throws(() => call("Establecer", "a", "titulo", null), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
});

test("GUI base: Expandible conserva a su hijo al cerrarse y avisa una vez por cambio", async t => {
    const { call } = await setup(t);
    const seen = [];
    call("Ventana", "v", ""); call("Expandible", "x", "Más"); call("Contener", "v", "x");
    call("Caja", "c", "vertical", 4); call("Contener", "x", "c");
    assert.equal(call("Obtener", "x", "expandido"), false);
    call("Conectar", "x", "alternado", createGuiCallbackReference((id, open) => seen.push([id, open]), false));
    for (const value of [true, true, false]) { call("Establecer", "x", "expandido", value); }
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(seen, [["x", true], ["x", false]]);
    assert.equal(call("Obtener", "c", "separacion"), 4);
    assert.throws(() => call("Contener", "v", "c"), { code: "CLRS_GUI_PARENT_CONFLICT" }, "cerrado sigue siendo su padre");
    call("Quitar", "x", "c"); call("Contener", "x", "c");
    call("Cerrar", "v");
    assert.throws(() => call("Obtener", "c", "separacion"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
});

test("GUI base: Separador y Encabezado; el estilo interno se carga una vez y termina con la sesión", async t => {
    const { call, session, styles, Gtk, all } = await setup(t);
    call("Separador", "s", "horizontal"); call("Establecer", "s", "orientacion", "vertical");
    assert.equal(call("Obtener", "s", "orientacion"), "vertical");
    assert.throws(() => call("Separador", "t", "diagonal"), { code: "CLRS_GUI_INVALID_ARGUMENT" });
    assert.equal(styles.length, 0, "un programa sin estas piezas no agrega estilo");
    call("Encabezado", "a", "Datos <b>"); call("Encabezado", "b", "Otro");
    const [heading] = all.filter(item => item instanceof Gtk.Label);
    assert.deepEqual([styles.length, styles[0][2], heading.accessibleRole], [1, 600, 19]);
    assert.deepEqual([call("Obtener", "a", "texto"), call("Obtener", "a", "nivel")], ["Datos <b>", 1]);
    for (const level of [2, 3, 1]) {
        call("Establecer", "a", "nivel", level);
        assert.equal(call("Obtener", "a", "nivel"), level);
        assert.deepEqual([...heading.cssClasses], ["clrs-encabezado-" + level]);
        assert.deepEqual(heading.accessible, [5, level], "también lo anuncia");
    }
    assert.throws(() => call("Establecer", "a", "nivel", 4), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    call("Establecer", "a", "texto", ""); assert.equal(call("Obtener", "a", "texto"), "");
    await session.dispose();
    assert.equal(styles.length, 0);
});

test("GUI base: Insignia reserva la esquina de su control y sólo oculta el distintivo", async t => {
    const { call, Gtk, all } = await setup(t);
    call("Insignia", "i", "3"); call("Caja", "c", "vertical", 0);
    const badge = all.find(item => item instanceof Gtk.Overlay), [label] = badge.overlays;
    const place = () => [label.halign, label.valign, ...badge.cssClasses];
    const { START, CENTER, END } = Gtk.Align;
    assert.deepEqual([label.canTarget, label.canFocus, badge.measured.has(label)], [false, false, true]);
    assert.deepEqual(place(), [CENTER, CENTER], "sola va centrada");
    call("Contener", "i", "c"); assert.deepEqual(place(), [END, START, "clrs-insignia-fin"]);
    call("Establecer", "i", "posicion", "inicio"); assert.deepEqual(place(), [START, START, "clrs-insignia-inicio"]);
    call("Establecer", "i", "texto", ""); assert.equal(label.visible, false);
    assert.deepEqual(place(), [START, START, "clrs-insignia-inicio"], "el control no se mueve al vaciarla");
    call("Establecer", "i", "texto", "12"); assert.deepEqual([label.visible, call("Obtener", "i", "texto")], [true, "12"]);
    call("Quitar", "i", "c"); assert.deepEqual(place(), [CENTER, CENTER]);
    assert.equal(call("Obtener", "i", "posicion"), "inicio", "conserva la posición para el siguiente control");
    call("Insignia", "vacia", ""); assert.equal(all.at(-1).overlays[0].visible, false);
});

test("GUI base: AyudaEmergente tiene un destino y dura lo mismo que él", async t => {
    const { call, all, Gtk } = await setup(t);
    call("Ventana", "v", ""); call("Ventana", "w", ""); call("Caja", "c", "vertical", 0); call("Contener", "v", "c");
    const box = all.find(item => item.orientation === Gtk.Orientation.VERTICAL);
    const shown = () => [box.tooltipText, box.hasTooltip];
    call("AyudaEmergente", "a", "c", "Guarda <todo>"); assert.deepEqual(shown(), ["Guarda <todo>", true]);
    assert.deepEqual(["destino", "texto", "habilitado"].map(name => call("Obtener", "a", name)), ["c", "Guarda <todo>", true]);
    call("Establecer", "a", "habilitado", false); assert.equal(box.hasTooltip, false);
    call("Establecer", "a", "texto", "Otra"); assert.deepEqual(shown(), ["Otra", false], "deshabilitada no reaparece");
    call("Establecer", "a", "habilitado", true); assert.deepEqual(shown(), ["Otra", true]);
    call("Establecer", "a", "texto", ""); assert.equal(box.hasTooltip, false);
    assert.equal(call("Obtener", "a", "habilitado"), true);

    assert.throws(() => call("AyudaEmergente", "b", "c", "x"), { code: "CLRS_GUI_TARGET_CONFLICT" });
    assert.throws(() => call("AyudaEmergente", "b", "nadie", "x"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
    assert.throws(() => call("AyudaEmergente", "b", "b", "x"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
    assert.throws(() => call("AyudaEmergente", "b", "a", "x"), { code: "CLRS_GUI_WRONG_COMPONENT_TYPE" });
    call("AyudaEmergente", "b", "v", "También una ventana"); // Los intentos fallidos no gastaron el ID.
    assert.throws(() => call("Establecer", "a", "destino", "v"), { code: "CLRS_GUI_PROPERTY_READ_ONLY" });
    assert.throws(() => call("Anexar", "c", "a"), { code: "CLRS_GUI_WRONG_COMPONENT_TYPE" });
    assert.throws(() => call("Mostrar", "a"), { code: "CLRS_GUI_ACTION_NOT_SUPPORTED" });

    call("AyudaEmergente", "d", "w", "Sigue abierta");
    call("Cerrar", "v");
    for (const id of ["a", "b"]) { assert.throws(() => call("Obtener", id, "texto"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" }); }
    assert.equal(call("Obtener", "d", "texto"), "Sigue abierta");
});

const settled = () => new Promise(resolve => setImmediate(resolve));
const recorder = (call, id, names) => {
    const seen = [];
    for (const name of names) { call("Conectar", id, name, createGuiCallbackReference((...args) => seen.push([name, ...args]), false)); }
    return seen;
};

test("GUI base: SelectorHora conserva la forma escrita, muestra dos cifras y avisa una vez por cambio", async t => {
    const { call, Gtk, all } = await setup(t);
    call("Ventana", "v", ""); call("SelectorHora", "h"); call("Contener", "v", "h");
    const fields = all.filter(item => item instanceof Gtk.SpinButton), seconds = fields[2];
    const texts = () => fields.map(field => field.text);
    assert.deepEqual(call("Obtener", "h", "valor"), [0, 0]);
    assert.deepEqual([texts(), seconds.visible], [["00", "00", "00"], false]);
    assert.deepEqual(fields.map(field => field.accessible[1]), ["Hora", "Minuto", "Segundo"]);

    const seen = recorder(call, "h", ["valor_cambiado"]);
    call("Establecer", "h", "valor", [14, 30]); await settled();
    call("Establecer", "h", "valor", [9, 5, 7]); await settled();
    assert.deepEqual([texts(), seconds.visible], [["09", "05", "07"], true]);
    call("Establecer", "h", "valor", [9, 5, 7]); await settled();
    call("Establecer", "h", "valor", [9, 5]); await settled();
    assert.deepEqual([call("Obtener", "h", "valor"), seconds.visible], [[9, 5], false]);
    fields[0].setValue(10); await settled(); // Un cambio hecho por la persona.
    assert.deepEqual(seen.map(([, , value]) => value), [[14, 30], [9, 5, 7], [9, 5], [10, 5]]);

    for (const invalid of [[24, 0], [0, 60], [-1, 0], [1.5, 0], [1], [1, 2, 3, 4], ["1", 2], "09:05", null]) {
        assert.throws(() => call("Establecer", "h", "valor", invalid), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    }
    assert.deepEqual(call("Obtener", "h", "valor"), [10, 5], "un valor inválido no cambia nada");
    call("Obtener", "h", "valor")[0] = 3;
    assert.deepEqual(call("Obtener", "h", "valor"), [10, 5]);

    assert.equal(call("Enfocar", "h"), true);
    assert.equal(all.find(item => item instanceof Gtk.Window).focused, fields[0], "el foco va a la hora");
    call("Establecer", "h", "enfocable", false); assert.equal(call("Obtener", "h", "enfocable"), false);
    call("Cerrar", "v");
    for (const field of fields) { assert.equal(field.signals.size, 0, "no quedan señales conectadas"); }
});

async function comboBox(t, options) {
    const native = await setup(t), { call, Gtk, all } = native;
    call("Ventana", "v", ""); call("Caja", "c", "vertical", 0); call("Contener", "v", "c");
    call("CuadroCombinado", "p", options); call("Anexar", "c", "p"); call("Mostrar", "v");
    const find = type => all.find(item => item instanceof type);
    const window = find(Gtk.Window), entry = find(Gtk.Entry), arrow = find(Gtk.Button), popover = find(Gtk.Popover), list = find(Gtk.ListBox);
    const box = entry.parent, scroller = list.parent;
    // La propia ventana descarta las pulsaciones hechas en otra; aquí cuentan las del cuadro.
    const [guard] = window.controllers;
    const watchers = () => [...window.controllers].filter(item => item !== guard);
    const controller = (widget, type) => [...widget.controllers].find(item => item !== guard && item instanceof type);
    return { ...native, window, entry, arrow, popover, list, box, scroller, controller, watchers,
        get: name => call("Obtener", "p", name), set: (name, value) => call("Establecer", "p", name, value),
        key: name => controller(entry, Gtk.EventControllerKey).emit("key-pressed", native.Gdk["KEY_" + name]),
        shown: () => popover.opened ? list.children.filter(row => row.visible).map(row => row.children[0].label) : null,
        chosen: () => list.selected ? list.selected.getIndex() : -1 };
}

test("GUI base: CuadroCombinado mantiene de acuerdo su texto, sus opciones y su selección", async t => {
    const { get, set, entry } = await comboBox(t, ["Rojo", "Verde", "Rojo", ""]);
    const state = () => [get("texto"), get("seleccion")];
    assert.deepEqual([...state(), get("marcador"), get("opciones")], ["", -1, null, ["Rojo", "Verde", "Rojo", ""]]);
    for (const value of ["Color", "", null]) { set("marcador", value); assert.equal(get("marcador"), value); }
    set("texto", "Rojo"); assert.deepEqual(state(), ["Rojo", 0], "la primera copia");
    set("seleccion", 2); set("texto", "Rojo"); assert.deepEqual(state(), ["Rojo", 2], "conserva la copia elegida");
    set("texto", "rojo"); assert.deepEqual(state(), ["rojo", -1], "la coincidencia es exacta");
    set("seleccion", 1); set("seleccion", -1); assert.deepEqual(state(), ["Verde", -1], "deseleccionar no borra el texto");
    entry.type("Verde"); assert.deepEqual(state(), ["Verde", 1]);
    set("opciones", ["Verde", "Azul"]); assert.deepEqual(state(), ["Verde", 0]);
    set("opciones", []); assert.deepEqual([...state(), get("opciones")], ["Verde", -1, []]);
    assert.throws(() => set("seleccion", 0), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    set("opciones", ["Azul"]);
    for (const [name, value] of [["seleccion", 1], ["seleccion", -2], ["seleccion", 0.5], ["texto", 5], ["texto", null], ["opciones", [1]], ["opciones", null]]) {
        assert.throws(() => set(name, value), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" }, `${name}: ${value}`);
    }
    assert.deepEqual([...state(), get("opciones")], ["Verde", -1, ["Azul"]], "un valor inválido no cambia nada");
    set("seleccion", 0); assert.deepEqual(state(), ["Azul", 0]);
});

test("GUI base: CuadroCombinado avisa en orden, una vez y sin repetir, y sólo activa al confirmar", async t => {
    const { call, get, set, entry, key } = await comboBox(t, ["Cuba", "México", "Cuba"]);
    // El orden no depende del de conexión.
    const seen = recorder(call, "p", ["activar", "seleccion_cambiada", "cambio"]);
    const events = async () => { await settled(); return seen.splice(0); };
    set("seleccion", 1); assert.deepEqual(await events(), [["cambio", "p", "México"], ["seleccion_cambiada", "p", 1, "México"]]);
    set("texto", "México"); set("seleccion", 1); assert.deepEqual(await events(), [], "una asignación sin cambios no avisa ni activa");
    set("seleccion", 0); await events();
    set("seleccion", 2); assert.deepEqual(await events(), [["seleccion_cambiada", "p", 2, "Cuba"]], "otra copia del mismo texto");
    set("seleccion", -1); assert.deepEqual(await events(), [["seleccion_cambiada", "p", -1, null]]);
    set("opciones", ["Perú", "Cuba"]); assert.deepEqual(await events(), [["seleccion_cambiada", "p", 1, "Cuba"]]);
    entry.type("Per"); assert.deepEqual(await events(), [["cambio", "p", "Per"], ["seleccion_cambiada", "p", -1, null]]);
    entry.emit("activate"); assert.deepEqual(await events(), [["activar", "p", "Per"]], "confirma un texto libre");
    for (let step = 0; step < 3; step++) { key("Down"); } // La primera abre la lista.
    entry.emit("activate");
    assert.deepEqual(await events(), [["cambio", "p", "Cuba"], ["seleccion_cambiada", "p", 1, "Cuba"], ["activar", "p", "Cuba"]]);
    assert.equal(get("texto"), "Cuba");
});

test("GUI base: CuadroCombinado filtra, se recorre con el teclado y conserva los índices originales", async t => {
    const { get, set, entry, arrow, list, key, shown, chosen, scroller, box } = await comboBox(t, ["Cuba", "El Salvador", "MÉXICO", "Nicaragua", "<b>"]);
    assert.equal(list.children.length, 0, "las filas se crean al abrir la lista");
    entry.type("a"); assert.deepEqual([shown(), chosen()], [["Cuba", "El Salvador", "Nicaragua"], -1]);
    assert.equal(key("Down"), true); assert.equal(chosen(), 0);
    key("Down"); key("KP_Down"); assert.equal(chosen(), 3, "salta las que no coinciden");
    key("Down"); assert.equal(chosen(), 3, "no pasa de la última");
    entry.emit("activate"); assert.deepEqual([get("texto"), get("seleccion"), shown(), entry.position], ["Nicaragua", 3, null, -1]);

    entry.type("méx"); assert.deepEqual(shown(), ["MÉXICO"], "sin distinguir mayúsculas");
    key("Down"); key("Up"); assert.equal(chosen(), -1, "subir desde la primera quita la sugerencia");
    key("Down"); assert.equal(key("Escape"), true);
    assert.deepEqual([shown(), get("texto"), get("seleccion")], [null, "méx", -1], "Escape no acepta la señalada");
    assert.equal(key("Escape"), false, "sin lista, Escape sigue su camino");
    entry.type("zzz"); assert.equal(shown(), null);
    entry.type("<"); assert.deepEqual(shown(), ["<b>"], "los textos son literales");
    entry.type(""); assert.equal(shown(), null);

    set("seleccion", 3); arrow.emit("clicked");
    assert.deepEqual([shown().length, chosen()], [5, 3], "el botón muestra todas y señala la elegida");
    assert.deepEqual([scroller.sizeRequest, box.getRoot().focused], [[200, -1], entry], "la lista mide lo mismo que el campo, que conserva el foco");
    arrow.emit("clicked"); assert.equal(shown(), null);
    key("Down"); set("opciones", ["Perú"]); assert.deepEqual([shown(), list.children.length], [null, 0], "reemplazar las opciones cierra la lista");
    key("Down"); assert.deepEqual(shown(), ["Perú"]);
    set("texto", "x"); assert.equal(shown(), null, "asignar el texto no deja abierta la lista");
    set("opciones", []); key("Down"); arrow.emit("clicked"); assert.equal(shown(), null, "sin opciones no hay lista");
});

test("GUI base: la lista de CuadroCombinado muestra la opción señalada y se desplaza con la rueda", async t => {
    const { key, scroller, window, controller, Gtk } = await comboBox(t, Array.from({ length: 20 }, (_, index) => String(index)));
    const { adjustment } = scroller; Object.assign(adjustment, { upper: 400, pageSize: 100 });
    key("Down"); for (let step = 0; step < 8; step++) { key("Down"); }
    assert.equal(adjustment.value, 60, "baja lo justo para mostrar la octava");
    for (let step = 0; step < 6; step++) { key("Up"); }
    assert.equal(adjustment.value, 20);
    const wheel = controller(window, Gtk.EventControllerScroll);
    assert.equal(wheel.emit("scroll", 0, 2), true, "no desplaza lo que hay detrás");
    assert.ok(adjustment.value > 20);
    const { value } = adjustment; wheel.unit = 1; wheel.emit("scroll", 0, 7); assert.equal(adjustment.value, value + 7);
});

test("GUI base: la lista de CuadroCombinado elige con el puntero y se cierra al salir de ella", async t => {
    const { call, get, key, shown, list, popover, window, box, controller, watchers, Gtk } = await comboBox(t, ["Uno", "Dos", "Dos"]);
    const seen = recorder(call, "p", ["cambio", "seleccion_cambiada", "activar"]);
    key("Down"); list.emit("row-activated", list.children[2]); await settled();
    assert.deepEqual(seen.splice(0), [["cambio", "p", "Dos"], ["seleccion_cambiada", "p", 2, "Dos"], ["activar", "p", "Dos"]]);
    assert.equal(shown(), null);

    // Al tocar la pantalla, GTK entrega a la ventana una pulsación de la lista. Su origen es la esquina de la sombra.
    const press = (...args) => { const click = controller(window, Gtk.GestureClick); click.press(...args); return click.state; };
    key("Down"); assert.equal(press(popover.surface, 30, 5 + 25), 1, "no llega a lo que hay detrás");
    await settled(); assert.deepEqual([get("seleccion"), shown()], [1, null]);
    key("Down"); press(popover.surface, 30, 500); await settled(); assert.notEqual(shown(), null, "un borde de la lista no elige ni cierra");
    press(popover.surface, 30, 5 + 45, 3); await settled(); assert.deepEqual([get("seleccion"), shown()?.length], [1, 3], "el botón derecho no elige");
    press({}); await settled(); assert.equal(shown(), null, "pulsar fuera la cierra");

    key("Down"); press({}); controller(box, Gtk.GestureClick).press({}); await settled();
    assert.notEqual(shown(), null, "pulsar en el propio campo no la cierra");
    const pause = () => new Promise(resolve => setTimeout(resolve, 150));
    window.setActive(false); window.setActive(true); await pause(); assert.notEqual(shown(), null, "elegir desactiva la ventana un instante");
    window.setActive(false); await pause(); assert.equal(shown(), null); window.setActive(true);

    key("Down"); const focus = controller(box, Gtk.EventControllerFocus);
    call("Enfocar", "p"); focus.emit("leave"); assert.notEqual(shown(), null);
    call("Enfocar", "c"); focus.emit("leave"); assert.equal(shown(), null, "pasar a otro componente la cierra");
    const watching = [...window.signals.values()].filter(([name]) => name === "notify::is-active");
    assert.deepEqual([watchers().length, watching.length, get("seleccion")], [0, 0, 1], "cerrada no vigila la ventana");
});

test("GUI base: cerrar o terminar la sesión libera las piezas de CuadroCombinado y SelectorHora", async t => {
    const { call, session, entry, popover, list, watchers, key } = await comboBox(t, ["Uno"]);
    call("Establecer", "p", "cursor", "espera"); assert.equal(call("Enfocar", "p"), true);
    key("Down"); call("Cerrar", "v");
    assert.deepEqual([popover.opened, popover.parent, entry.signals.size, list.signals.size, watchers().length], [false, null, 0, 0, 0]);
    assert.throws(() => call("Obtener", "p", "texto"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
    call("CuadroCombinado", "q", []); call("SelectorHora", "h");
    await session.dispose();
});

async function sections(t, type) {
    const native = await setup(t), { call, Gtk, all } = native;
    call("Ventana", "v", ""); call(type, "s"); call("Contener", "v", "s");
    const seen = recorder(call, "s", ["seleccion_cambiada"]);
    return { ...native, window: all.find(item => item instanceof Gtk.Window),
        add(...ids) { for (const id of ids) { call("CampoEntrada", id); call("AgregarSeccion", "s", "Sección " + id, id); } },
        set: value => call("Establecer", "s", "seleccion", value),
        state: () => [call("Obtener", "s", "cantidad"), call("Obtener", "s", "seleccion")],
        events: async () => { await settled(); return seen.splice(0).map(([, id, index]) => { assert.equal(id, "s"); return index; }); } };
}

test("GUI base: Pestanas tiene siempre una página elegida y avisa si cambia el índice o la página", async t => {
    const { call, add, set, state, events, all, Gtk } = await sections(t, "Pestanas");
    assert.deepEqual(state(), [0, -1]); set(-1);
    assert.throws(() => set(0), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    add("a", "b", "c", "d"); assert.deepEqual([state(), await events()], [[4, 0], [0]], "la primera queda elegida");
    set(2); set(2); assert.deepEqual([state(), await events()], [[4, 2], [2]]);
    for (const invalid of [-1, 4, -2, 0.5, "0", null]) {
        assert.throws(() => set(invalid), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" }, String(invalid));
    }
    assert.deepEqual([state(), await events()], [[4, 2], []], "un valor inválido no cambia nada");

    call("Quitar", "s", "a"); assert.deepEqual([state(), await events()], [[3, 1], [1]], "quitar una anterior ajusta el índice");
    call("Quitar", "s", "c"); assert.deepEqual([state(), await events()], [[2, 1], [1]], "otra página ocupa el mismo índice");
    call("Quitar", "s", "d"); assert.deepEqual([state(), await events()], [[1, 0], [0]], "si era la última, pasa la anterior");
    const notebook = all.find(item => item instanceof Gtk.Notebook);
    call("Ocultar", "b"); assert.deepEqual([state(), notebook.pages[0].child.visible, notebook.pages[0].label.label], [[1, 0], false, "Sección b"]);
    assert.notEqual(notebook.pages[0].child, all.find(item => item.parent === notebook.pages[0].child), "el contenido va dentro de otra pieza");
    call("Quitar", "s", "b"); assert.deepEqual([state(), await events()], [[0, -1], [-1]]);
    call("Caja", "libre", "vertical", 0); call("Anexar", "libre", "b"); // El contenido se puede volver a usar.
    notebook.appendPage(new Gtk.Overlay()); notebook.appendPage(new Gtk.Overlay()); await events();
    notebook.setCurrentPage(1); assert.deepEqual(await events(), [1], "elegida por la persona");
});

test("GUI base: Acordeon mantiene una sección abierta como máximo y avisa una vez por cambio", async t => {
    const { call, add, set, state, events, all, window, Gtk } = await sections(t, "Acordeon");
    assert.deepEqual(state(), [0, -1]); set(-1);
    assert.throws(() => set(0), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" });
    add("a", "b", "c", "d"); assert.deepEqual([state(), await events()], [[4, -1], []], "todas empiezan cerradas");
    const expanders = all.filter(item => item instanceof Gtk.Expander), open = () => expanders.map(item => item.expanded);
    set(2); set(0); set(0); assert.deepEqual([open(), await events()], [[true, false, false, false], [2, 0]], "cambiar de sección es un solo aviso");
    expanders[3].setExpanded(true); assert.deepEqual([open(), state(), await events()], [[false, false, false, true], [4, 3], [3]], "abierta por la persona");
    for (const invalid of [4, -2, 0.5, null]) { assert.throws(() => set(invalid), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" }); }

    call("Quitar", "s", "b"); assert.deepEqual([state(), await events()], [[3, 2], [2]], "quitar una anterior ajusta el índice");
    add("e"); assert.deepEqual([state(), await events()], [[4, 2], []], "agregar no cambia la abierta");
    call("Quitar", "s", "d"); assert.deepEqual([state(), await events()], [[3, -1], [-1]]);
    set(1); await events(); expanders[2].setExpanded(false); assert.deepEqual([state(), await events()], [[3, -1], [-1]]);

    // El foco nunca se queda en un contenido que deja de verse.
    set(0); call("Enfocar", "a"); set(1); assert.equal(window.focused, expanders[2]);
    call("Enfocar", "c"); set(-1); assert.equal(window.focused, expanders[2]);
    set(1); window.focused = null; set(0); assert.equal(window.focused, null, "si estaba en otra parte, no se mueve");
    call("Cerrar", "v"); for (const expander of expanders) { assert.equal(expander.signals.size, 0); }
});

test("GUI base: AgregarSeccion y Quitar rechazan usos incorrectos sin cambiar el contenedor", async t => {
    for (const type of ["Pestanas", "Acordeon"]) {
        const { call, add, state } = await sections(t, type);
        add("a"); call("Caja", "c", "vertical", 0); call("AyudaEmergente", "f", "v", "Ayuda"); call("Etiqueta", "libre", "Texto");
        const before = state();
        const cases = [["CLRS_GUI_INVALID_ARGUMENT", "AgregarSeccion", "s", "", "libre"], ["CLRS_GUI_INVALID_ARGUMENT", "AgregarSeccion", "s", "Título"],
            ["CLRS_GUI_COMPONENT_NOT_FOUND", "AgregarSeccion", "s", "Título", "nadie"], ["CLRS_GUI_PARENT_CONFLICT", "AgregarSeccion", "s", "Otra", "a"],
            ["CLRS_GUI_PARENT_CONFLICT", "AgregarSeccion", "s", "Ella", "s"], ["CLRS_GUI_WRONG_COMPONENT_TYPE", "AgregarSeccion", "s", "Ventana", "v"],
            ["CLRS_GUI_WRONG_COMPONENT_TYPE", "AgregarSeccion", "s", "Ayuda", "f"], ["CLRS_GUI_ACTION_NOT_SUPPORTED", "AgregarSeccion", "c", "Título", "libre"],
            ["CLRS_GUI_ACTION_NOT_SUPPORTED", "Anexar", "s", "libre"], ["CLRS_GUI_ACTION_NOT_SUPPORTED", "Contener", "s", "libre"],
            ["CLRS_GUI_PARENT_CONFLICT", "Anexar", "c", "a"], ["CLRS_GUI_CHILD_NOT_FOUND", "Quitar", "s", "libre"], ["CLRS_GUI_PROPERTY_READ_ONLY", "Establecer", "s", "cantidad", 3]];
        for (const [code, ...step] of cases) { assert.throws(() => call(...step), { code }, `${type}: ${step.join(" ")}`); }
        assert.deepEqual(state(), before);
        call("AgregarSeccion", "s", "Libre", "libre"); assert.equal(state()[0], 2);
        call(type, "interno"); call("AgregarSeccion", "interno", "Caja", "c"); call("AgregarSeccion", "s", "Anidado", "interno");
        call("Quitar", "s", "interno");
        assert.throws(() => call("Anexar", "c", "interno"), { code: "CLRS_GUI_PARENT_CONFLICT" }, "no puede contener a quien lo contiene");
    }
});

async function menuBar(t) {
    const native = await setup(t), { call, Gtk, all } = native;
    call("Ventana", "v", ""); call("BarraMenu", "b"); call("Contener", "v", "b");
    call("Menu", "m", "Archivo", ["Abrir", "Guardar_como"]); call("Menu", "n", "Ver", ["Grupo"]); call("Anexar", "b", "m"); call("Anexar", "b", "n");
    const bar = all.find(item => item instanceof Gtk.PopoverMenuBar);
    const seen = ["m", "n"].map(id => recorder(call, id, ["opcion_activada"]));
    return { ...native, bar, window: all.find(item => item instanceof Gtk.Window),
        set: (id, name, value) => call("Establecer", id, name, value), get: (id, name) => call("Obtener", id, name),
        // Cada título con su estado y sus opciones, como se ven.
        shown: () => bar.children.map(({ item, sensitive }) => [item.label, sensitive, item.submenu.items.map(option => option.label)]),
        events: async () => { await settled(); return seen.flatMap(list => list.splice(0)).map(([, ...args]) => args); } };
}

test("GUI base: Menu y BarraMenu muestran textos literales y avisan una vez por opción elegida", async t => {
    const { call, bar, shown, set, get, events } = await menuBar(t);
    assert.deepEqual(shown(), [["Archivo", true, ["Abrir", "Guardar__como"]], ["Ver", true, ["Grupo"]]], "un guion bajo no es un atajo");
    assert.deepEqual([get("b", "cantidad"), get("m", "titulo"), get("m", "opciones"), get("m", "habilitado")], [2, "Archivo", ["Abrir", "Guardar_como"], true]);
    bar.choose(0, 1); bar.choose(0, 1); bar.choose(1, 0);
    assert.deepEqual(await events(), [["m", 1, "Guardar_como"], ["m", 1, "Guardar_como"], ["n", 0, "Grupo"]]);

    const options = ["Uno", "Uno", "Dos"]; set("m", "opciones", options); options[0] = "Cambio externo";
    get("m", "opciones")[1] = "Mutación devuelta";
    assert.deepEqual([get("m", "opciones"), await events()], [["Uno", "Uno", "Dos"], []], "asignar no es elegir");
    bar.choose(0, 1); bar.choose(0, 0); assert.deepEqual(await events(), [["m", 1, "Uno"], ["m", 0, "Uno"]], "el índice distingue textos repetidos");

    // Sin opciones o deshabilitado no se puede elegir, aunque se abra con el teclado.
    set("m", "habilitado", false); bar.choose(0, 0); assert.deepEqual([shown()[0][1], await events()], [false, []]);
    set("m", "opciones", []); set("m", "habilitado", true); assert.equal(shown()[0][1], false);
    set("m", "opciones", ["Abrir"]); assert.equal(shown()[0][1], true); bar.choose(0, 0); assert.deepEqual(await events(), [["m", 0, "Abrir"]]);
    call("Menu", "vacio", "", []); call("Preponer", "b", "vacio"); assert.deepEqual(shown().map(([title, sensitive]) => [title, sensitive]), [["", false], ["Archivo", true], ["Ver", true]]);
});

test("GUI base: BarraMenu ordena, suelta y vuelve a recibir sus menús sin perder su estado", async t => {
    const { call, bar, shown, set, get, events, window, all, Gtk } = await menuBar(t);
    const titles = () => shown().map(([title]) => title);
    call("Quitar", "b", "m"); assert.deepEqual([titles(), get("b", "cantidad"), bar.actionGroups.size], [["Ver"], 1, 1]);
    set("m", "titulo", "Edición"); set("m", "opciones", ["Copiar"]); set("m", "habilitado", false); assert.deepEqual(titles(), ["Ver"], "suelto no cambia la barra");
    call("Preponer", "b", "m"); assert.deepEqual(shown()[0], ["Edición", false, ["Copiar"]]);
    call("Quitar", "b", "m"); set("m", "habilitado", true); call("Anexar", "b", "m"); bar.choose(1, 0);
    assert.deepEqual([titles(), await events()], [["Ver", "Edición"], [["m", 0, "Copiar"]]]);

    // La barra enfoca un título que se pueda abrir y lo conserva al cambiar su texto.
    set("n", "habilitado", false); assert.equal(call("Enfocar", "b"), true); assert.equal(window.focused, bar.children[1]);
    set("m", "titulo", "Edición_2"); assert.deepEqual([titles(), window.focused === bar.children[1]], [["Ver", "Edición__2"], true]);
    window.focused = null; set("m", "titulo", "Otro"); assert.equal(window.focused, null, "si no tenía el foco, no lo toma");
    const same = bar.children[1]; set("m", "titulo", "Otro"); assert.equal(bar.children[1], same);
    set("b", "enfocable", false); assert.deepEqual([get("b", "enfocable"), bar.canFocus], [false, false]);

    call("BarraMenu", "c"); call("Quitar", "b", "m"); call("Anexar", "c", "m"); const other = all.filter(item => item instanceof Gtk.PopoverMenuBar)[1];
    other.choose(0, 0); assert.deepEqual([bar.actionGroups.size, await events()], [1, [["m", 0, "Copiar"]]]);
    const [action] = bar.actionGroups.values().map(group => group.actions.get("elegir"));
    call("Cerrar", "v"); assert.deepEqual([action.signals.size, bar.actionGroups.size, get("m", "titulo")], [0, 0, "Otro"]);
    for (const id of ["b", "n"]) { assert.throws(() => call("Quitar", id, "m"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" }, id); }
});

test("GUI base: los menús rechazan padres, hijos, valores y acciones que no les corresponden", async t => {
    const { call, shown } = await menuBar(t);
    call("Caja", "c", "vertical", 0); call("Boton", "x", "Uno"); call("BarraMenu", "otra"); call("Menu", "libre", "Libre", []); call("MenuContextual", "k", "x", ["Uno"]);
    const before = shown();
    const cases = [["CLRS_GUI_PARENT_CONFLICT", "Anexar", "otra", "m"], ["CLRS_GUI_PARENT_CONFLICT", "Preponer", "b", "m"],
        ["CLRS_GUI_WRONG_COMPONENT_TYPE", "Anexar", "b", "x"], ["CLRS_GUI_WRONG_COMPONENT_TYPE", "Anexar", "b", "otra"], ["CLRS_GUI_WRONG_COMPONENT_TYPE", "Anexar", "b", "k"],
        ["CLRS_GUI_WRONG_COMPONENT_TYPE", "Anexar", "c", "libre"], ["CLRS_GUI_WRONG_COMPONENT_TYPE", "Contener", "v", "libre"], ["CLRS_GUI_COMPONENT_NOT_FOUND", "Anexar", "b", "nadie"],
        ["CLRS_GUI_CHILD_NOT_FOUND", "Quitar", "otra", "m"], ["CLRS_GUI_CHILD_NOT_FOUND", "Quitar", "b", "libre"], ["CLRS_GUI_ACTION_NOT_SUPPORTED", "Contener", "b", "libre"],
        ["CLRS_GUI_ACTION_NOT_SUPPORTED", "Mostrar", "m"], ["CLRS_GUI_ACTION_NOT_SUPPORTED", "Enfocar", "k"], ["CLRS_GUI_ACTION_NOT_SUPPORTED", "Anexar", "m", "libre"],
        ["CLRS_GUI_INVALID_PROPERTY_VALUE", "Establecer", "m", "opciones", ["Abrir", ""]], ["CLRS_GUI_INVALID_PROPERTY_VALUE", "Establecer", "k", "opciones", [1]],
        ["CLRS_GUI_PROPERTY_READ_ONLY", "Establecer", "b", "cantidad", 0], ["CLRS_GUI_PROPERTY_NOT_FOUND", "Establecer", "m", "visible", false],
        ["CLRS_GUI_INVALID_ARGUMENT", "Menu", "y", "Título", [""]], ["CLRS_GUI_INVALID_ARGUMENT", "Menu", "y", "Título"], ["CLRS_GUI_DUPLICATE_ID", "Menu", "m", "Otro", []]];
    for (const [code, ...step] of cases) { assert.throws(() => call(...step), { code }, step.join(" ")); }
    assert.throws(() => call("Conectar", "b", "opcion_activada", createGuiCallbackReference(() => {}, false)), { code: "CLRS_GUI_EVENT_NOT_FOUND" });
    assert.deepEqual(shown(), before);
    call("Menu", "y", "Título", []); // Un intento fallido no reserva el identificador.
});

async function contextMenu(t, create, options = ["Copiar", "Quitar"]) {
    const native = await setup(t), { call, Gtk, Gdk, all } = native;
    call("Ventana", "v", ""); call("Caja", "c", "vertical", 0); call("Contener", "v", "c"); create(call); call("Anexar", "c", "x");
    const window = all.find(item => item instanceof Gtk.Window), target = window.children[0].children[0];
    const plain = target.controllers.size; call("MenuContextual", "k", "x", options);
    const seen = recorder(call, "k", ["opcion_activada"]);
    const controller = type => [...target.controllers].find(item => item instanceof type);
    const opened = () => all.filter(item => item instanceof Gtk.PopoverMenu && item.parent).at(-1) ?? null;
    return { ...native, window, target, plain, opened, controller,
        press: (surface = window.surface, button = 3) => { controller(Gtk.GestureClick).press(surface, 7, 9, button); return opened(); },
        key: (code, modifiers = 0) => [controller(Gtk.EventControllerKey).emit("key-pressed", code, 0, modifiers), opened()?.point ?? null], ...Gdk,
        events: async () => { await settled(); return seen.splice(0).map(([, ...args]) => args); } };
}

test("GUI base: MenuContextual se abre con el puntero, el teclado o una pulsación larga y avisa una vez", async t => {
    const { call, window, target, opened, press, key, controller, events, Gtk, KEY_Menu, KEY_F10 } = await contextMenu(t, call => call("Boton", "x", "Uno"));
    assert.deepEqual(["destino", "opciones", "habilitado"].map(name => call("Obtener", "k", name)), ["x", ["Copiar", "Quitar"], true]);
    assert.equal(press(window.surface, 1), null, "el botón izquierdo no lo abre");
    assert.equal(press({}), null, "ni una pulsación de otra superficie, como la de la propia lista");
    const popover = press(); assert.deepEqual([popover.opened, popover.point], [true, [7, 9]]);
    popover.choose(1); assert.deepEqual([await events(), opened(), popover.signals.size], [[["k", 1, "Quitar"]], null, 0], "se retira después de avisar");
    press().popdown(); assert.deepEqual([await events(), opened()], [[], null], "cerrarlo sin elegir no avisa");
    const first = press(); assert.notEqual(press(), first); assert.equal(first.parent, null, "sólo hay uno abierto"); opened().popdown(); await settled();

    assert.deepEqual([key(KEY_F10), key(97)], [[false, null], [false, null]]);
    for (const [code, modifiers] of [[KEY_Menu, 0], [KEY_F10, 1]]) {
        assert.deepEqual(key(code, modifiers), [true, [100, 10]]); opened().choose(0); assert.deepEqual(await events(), [["k", 0, "Copiar"]]);
    }
    const hold = controller(Gtk.GestureLongPress); hold.emit("pressed", 3, 4);
    assert.deepEqual([hold.touchOnly, hold.state, opened().point], [true, Gtk.EventSequenceState.CLAIMED, [3, 4]]);

    // Al quedar sin opciones se cierra; al cambiarlas abierto, sigue mostrando las vigentes.
    call("Establecer", "k", "opciones", ["Uno", "Uno"]); opened().choose(1); assert.deepEqual(await events(), [["k", 1, "Uno"]]);
    press(); call("Establecer", "k", "opciones", []); assert.deepEqual([opened(), press(), key(KEY_Menu)], [null, null, [false, null]]);
    call("Establecer", "k", "opciones", ["Dos"]); press(); call("Establecer", "k", "habilitado", false); assert.deepEqual([opened(), press()], [null, null]);
    call("Establecer", "k", "habilitado", true); assert.notEqual(press(), null);
    assert.equal(target.children.length, 0, "no es un hijo del destino");
});

test("GUI base: MenuContextual tiene un destino, y dura lo mismo que él", async t => {
    const { call, target, plain, opened, press } = await contextMenu(t, call => call("Boton", "x", "Uno"));
    call("AyudaEmergente", "a", "x", "Otra clase de recurso sí cabe"); call("Menu", "m", "Archivo", []);
    const cases = [["CLRS_GUI_TARGET_CONFLICT", "x"], ["CLRS_GUI_COMPONENT_NOT_FOUND", "nadie"], ["CLRS_GUI_COMPONENT_NOT_FOUND", "z"],
        ["CLRS_GUI_WRONG_COMPONENT_TYPE", "a"], ["CLRS_GUI_WRONG_COMPONENT_TYPE", "k"], ["CLRS_GUI_WRONG_COMPONENT_TYPE", "m"]];
    for (const [code, id] of cases) { assert.throws(() => call("MenuContextual", "z", id, ["Uno"]), { code }, id); }
    assert.equal(target.controllers.size, plain + 3, "un intento rechazado no deja nada en el destino");
    assert.throws(() => call("Establecer", "k", "destino", "c"), { code: "CLRS_GUI_PROPERTY_READ_ONLY" });
    assert.throws(() => call("Quitar", "c", "k"), { code: "CLRS_GUI_CHILD_NOT_FOUND" });
    call("MenuContextual", "z", "v", ["También una ventana"]); assert.deepEqual(call("Obtener", "k", "opciones"), ["Copiar", "Quitar"]);

    press(); call("Quitar", "c", "x"); call("Anexar", "c", "x"); assert.equal(call("Obtener", "k", "destino"), "x", "sigue a su destino");
    press(); call("Cerrar", "v"); assert.deepEqual([opened(), target.controllers.size, target.actionGroups.size], [null, plain, 0]);
    for (const id of ["k", "z", "a"]) { assert.throws(() => call("Obtener", id, "destino"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" }, id); }
    assert.equal(call("Obtener", "m", "titulo"), "Archivo");
});

test("GUI base: MenuContextual se suma al menú de edición y sustituye al de un enlace", async t => {
    const field = await contextMenu(t, call => call("CampoEntrada", "x")), { extraMenu } = field.target;
    const sections = () => extraMenu.items.map(({ section }) => section.items.map(({ label }) => label));
    assert.deepEqual(sections(), [["Copiar", "Quitar"]], "lo abre el propio campo, al final de sus opciones");
    field.call("Establecer", "k", "opciones", ["Traducir"]); assert.deepEqual(sections(), [["Traducir"]]);
    field.call("Establecer", "k", "habilitado", false); assert.deepEqual(sections(), [], "el de edición queda solo");
    field.call("Establecer", "k", "habilitado", true); assert.deepEqual(sections(), [["Traducir"]]);
    field.call("Cerrar", "v"); assert.deepEqual(sections(), []);

    const label = await contextMenu(t, call => call("Etiqueta", "x", "Texto"));
    assert.notEqual(label.press(), null); label.opened().popdown(); await settled();
    label.call("Establecer", "x", "seleccionable", true); assert.equal(label.press(), null);
    assert.equal(label.target.extraMenu.items.length, 1);

    const combo = await contextMenu(t, call => call("CuadroCombinado", "x", []));
    assert.equal(combo.all.find(item => item instanceof combo.Gtk.Entry).extraMenu.items.length, 1);
    assert.notEqual(combo.press(), null, "fuera del texto se abre como en cualquier componente");

    const link = await contextMenu(t, call => call("Enlace", "x", "https://example.invalid", "Enlace")), { NONE, BUBBLE } = link.Gtk.PropagationPhase;
    assert.equal(link.target.own.phase, NONE); assert.notEqual(link.press(), null);
    link.call("Establecer", "k", "habilitado", false); assert.equal(link.target.own.phase, BUBBLE, "vuelve el suyo");
    link.call("Establecer", "k", "habilitado", true); link.call("Cerrar", "v"); assert.equal(link.target.own.phase, BUBBLE);
});

async function breadcrumbs(t, route) {
    const native = await setup(t), { call, Gtk, all } = native;
    call("Ventana", "v", ""); call("Caja", "c", "vertical", 0); call("Contener", "v", "c"); call("MigasPan", "m", route); call("Anexar", "c", "m");
    const box = all.find(item => item.accessibleRole === Gtk.AccessibleRole.NAVIGATION), seen = recorder(call, "m", ["elemento_activado"]);
    const buttons = () => box.children.filter(item => item instanceof Gtk.Button);
    return { ...native, box, buttons, window: all.find(item => item instanceof Gtk.Window),
        set: (name, value) => call("Establecer", "m", name, value), get: name => call("Obtener", "m", name),
        // Los textos en orden; entre corchetes, los que se pueden elegir.
        shown: () => box.children.filter(item => !(item instanceof Gtk.Image)).map(item => item instanceof Gtk.Button ? [item.label] : item.label),
        events: async () => { await settled(); return seen.splice(0).map(([, ...args]) => args); } };
}

test("GUI base: MigasPan muestra textos literales, informa el último y avisa una vez por elemento elegido", async t => {
    const { shown, buttons, box, set, get, events, Gtk } = await breadcrumbs(t, ["Inicio", "Datos_1 <b>", "Datos_1 <b>", "Árboles"]);
    assert.deepEqual(shown(), [["Inicio"], ["Datos_1 <b>"], ["Datos_1 <b>"], "Árboles"]);
    assert.equal(box.children.filter(item => item instanceof Gtk.Image).length, 3, "una marca entre cada dos elementos");
    const old = buttons(); old[2].emit("clicked"); old[1].emit("clicked"); old[1].emit("clicked");
    assert.deepEqual(await events(), [["m", 2, "Datos_1 <b>"], ["m", 1, "Datos_1 <b>"], ["m", 1, "Datos_1 <b>"]], "el índice distingue textos repetidos");
    assert.deepEqual([shown().length, get("actual")], [4, "Árboles"], "elegir no cambia la ruta");

    const route = ["Uno", "Dos"]; set("ruta", route); route[0] = "Cambio externo"; get("ruta")[1] = "Mutación devuelta";
    assert.deepEqual([shown(), get("ruta"), get("actual"), await events()], [[["Uno"], "Dos"], ["Uno", "Dos"], "Dos", []], "asignar no es navegar");
    old[0].emit("clicked"); assert.deepEqual([await events(), old.map(item => item.signals.size)], [[], [0, 0, 0]], "la ruta anterior ya no avisa");
    set("ruta", ["Raíz"]); assert.deepEqual([shown(), get("actual")], [["Raíz"], "Raíz"]);
    set("ruta", []); assert.deepEqual([box.children, get("ruta"), get("actual")], [[], [], null]);
    set("ruta", ["A", "B"]);
    for (const value of [["A", ""], ["A", 1], "A", null]) { assert.throws(() => set("ruta", value), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" }); }
    assert.throws(() => set("actual", "A"), { code: "CLRS_GUI_PROPERTY_READ_ONLY" }); assert.deepEqual(get("ruta"), ["A", "B"]);
});

test("GUI base: MigasPan conserva el foco dentro de la ruta y se libera con su ventana", async t => {
    const { call, buttons, set, get, window, events, box } = await breadcrumbs(t, ["A", "B", "C", "D"]);
    const focused = () => buttons().indexOf(window.focused);
    set("ruta", ["A", "B"]); assert.equal(window.focused, null, "si no tenía el foco, no lo toma"); set("ruta", ["A", "B", "C", "D"]);
    assert.equal(call("Enfocar", "m"), true); assert.equal(focused(), 0);
    buttons()[2].grabFocus(); set("ruta", ["A", "B", "Otro", "D", "E"]); assert.equal(focused(), 2);
    set("ruta", ["A", "B"]); assert.equal(focused(), 0, "pasa al último que se puede elegir");
    set("ruta", ["A"]); assert.equal(window.focused, null, "no queda ninguno");
    set("enfocable", false); assert.deepEqual([get("enfocable"), box.canFocus], [false, false]);
    set("ruta", ["A", "B"]); const [button] = buttons(); button.emit("clicked");
    call("Cerrar", "v"); assert.deepEqual([button.signals.size, await events()], [0, []], "un aviso pendiente no llega tras el cierre");
    assert.throws(() => get("ruta"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
});

test("GUI base: BarraHerramientas ordena botones, enlaces y separadores, y rechaza lo demás", async t => {
    const { call, all, Gtk } = await setup(t);
    call("Ventana", "v", ""); call("BarraHerramientas", "h"); call("Contener", "v", "h");
    const bar = all.find(item => item.accessibleRole === Gtk.AccessibleRole.TOOLBAR);
    assert.deepEqual([bar.cssClasses.has("toolbar"), bar.spacing, call("Obtener", "h", "separacion")], [true, 4, 4]);
    call("Boton", "a", "Abrir"); call("BotonAlternable", "n", "Negrita"); call("Enlace", "e", "https://example.invalid", "Ayuda"); call("Separador", "s", "vertical");
    for (const id of ["a", "s", "n"]) { call("Anexar", "h", id); } call("Preponer", "h", "e");
    const kinds = () => bar.children.map(item => item.constructor.name), all4 = kinds();
    assert.deepEqual(all4, ["LinkButton", "Button", "Separator", "ToggleButton"]);
    const clicks = recorder(call, "a", ["clic"]); bar.children[1].emit("clicked"); await settled(); assert.deepEqual(clicks, [["clic", "a"]]);

    call("Etiqueta", "t", "Texto"); call("Caja", "c", "vertical", 0); call("Boton", "x", "Otro"); call("Anexar", "c", "x"); call("BarraHerramientas", "k"); call("Menu", "m", "Ver", []);
    for (const id of ["t", "c", "k", "m", "v"]) { for (const add of ["Anexar", "Preponer"]) { assert.throws(() => call(add, "h", id), { code: "CLRS_GUI_WRONG_COMPONENT_TYPE" }, id); } }
    for (const id of ["a", "x"]) { assert.throws(() => call("Anexar", "h", id), { code: "CLRS_GUI_PARENT_CONFLICT" }, id); }
    assert.throws(() => call("Contener", "h", "t"), { code: "CLRS_GUI_ACTION_NOT_SUPPORTED" }); assert.throws(() => call("Quitar", "h", "x"), { code: "CLRS_GUI_CHILD_NOT_FOUND" });
    assert.deepEqual(kinds(), all4, "un intento rechazado no cambia la barra");

    call("Establecer", "h", "orientacion", "vertical"); call("Establecer", "h", "separacion", 0);
    assert.deepEqual([bar.orientation, call("Obtener", "h", "orientacion"), bar.spacing], [Gtk.Orientation.VERTICAL, "vertical", 0]);
    for (const [name, value] of [["separacion", -1], ["separacion", 1.5], ["orientacion", "diagonal"]]) { assert.throws(() => call("Establecer", "h", name, value), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" }); }
    call("Quitar", "h", "s"); call("Quitar", "h", "a"); call("Anexar", "c", "a"); assert.deepEqual(kinds(), ["LinkButton", "ToggleButton"]);
    call("Cerrar", "v"); assert.throws(() => call("Mostrar", "n"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" }); assert.equal(call("Obtener", "s", "orientacion"), "vertical");
});

async function scrollbar(t) {
    const native = await setup(t), { call, Gtk, all } = native;
    call("Ventana", "v", ""); call("BarraDesplazamiento", "b", "horizontal"); call("Contener", "v", "b");
    const bar = all.find(item => item instanceof Gtk.Scrollbar), [range] = bar.children, seen = recorder(call, "b", ["valor_cambiado"]);
    return { ...native, bar, range, window: all.find(item => item instanceof Gtk.Window), adjustment: range.adjustment,
        set: (name, value) => call("Establecer", "b", name, value), get: (...names) => names.map(name => call("Obtener", "b", name)),
        press: (key, modifiers = 0) => [...bar.controllers].some(item => item.emit("key-pressed", native.Gdk["KEY_" + key], 0, modifiers)),
        events: async () => { await settled(); return seen.splice(0).map(([, ...args]) => args); } };
}

test("GUI base: BarraDesplazamiento alcanza su máximo, rechaza lo que sale de sus límites y avisa sólo si cambia", async t => {
    const { set, get, adjustment, bar, events, Gtk } = await scrollbar(t);
    assert.deepEqual(get("orientacion", "minimo", "maximo", "valor", "paso", "pagina"), ["horizontal", 0, 100, 0, 1, 10]);
    adjustment.setValue(500); assert.deepEqual([get("valor"), await events()], [[100], [["b", 100]]], "el máximo es alcanzable");
    set("valor", 100); set("valor", 40); assert.deepEqual(await events(), [["b", 40]]);

    set("pagina", 50); assert.deepEqual([get("maximo", "valor", "pagina"), adjustment.upper, adjustment.pageSize], [[100, 40, 50], 150, 50]);
    set("maximo", 30); assert.deepEqual([get("valor"), await events()], [[30], [["b", 30]]], "un límite nuevo ajusta el valor");
    set("minimo", 30); assert.deepEqual([get("minimo", "maximo", "valor"), await events()], [[30, 30, 30], []]);
    for (const [name, value] of [["minimo", 31], ["maximo", 29], ["valor", 29], ["valor", 31], ["paso", 0], ["pagina", -1], ["orientacion", "diagonal"]]) {
        assert.throws(() => set(name, value), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" }, name);
    }
    assert.deepEqual([get("minimo", "maximo", "valor", "paso", "pagina"), await events()], [[30, 30, 30, 1, 50], []], "un rechazo no cambia nada");
    set("maximo", 90); set("minimo", 45); assert.deepEqual([get("valor"), await events()], [[45], [["b", 45]]]);

    // La resta de GTK puede pasarse por redondeo: 0.3 + 0.1 - 0.1 es 0.30000000000000004.
    set("minimo", 0); set("valor", 0); set("maximo", 0.3); set("pagina", 0.1); await events();
    adjustment.setValue(1); assert.deepEqual([get("valor"), await events()], [[0.3], [["b", 0.3]]]); set("valor", get("valor")[0]);
    set("orientacion", "vertical"); assert.deepEqual([bar.orientation, get("orientacion")], [Gtk.Orientation.VERTICAL, ["vertical"]]);
});

test("GUI base: BarraDesplazamiento se maneja con el teclado, muestra su foco y se libera con su ventana", async t => {
    const { call, set, get, press, events, window, range, bar, adjustment } = await scrollbar(t);
    set("valor", 50); set("paso", 2); await events();
    const steps = { Right: 52, KP_Down: 54, Left: 52, Up: 50, Page_Down: 60, KP_Page_Up: 50, Home: 0, End: 100 };
    for (const [key, value] of Object.entries(steps)) { assert.equal(press(key), true, key); assert.deepEqual(get("valor"), [value], key); }
    assert.deepEqual(await events(), Object.values(steps).map(value => ["b", value]));
    assert.deepEqual([press("Menu"), press("Home", 4), press("Home", 8), get("valor")], [false, false, false, [100]], "otras teclas siguen su camino");

    assert.deepEqual([get("enfocable"), bar.cssClasses.has("clrs-desplazamiento")], [[true], true]);
    assert.equal(call("Enfocar", "b"), true); assert.equal(window.focused, range);
    set("enfocable", false); assert.deepEqual([get("enfocable"), range.focusable], [[false], false]);
    const [own] = bar.controllers; adjustment.setValue(10); call("Cerrar", "v");
    assert.deepEqual([adjustment.signals.size, own.signals.size, await events()], [0, 0, []]);
    assert.throws(() => get("valor"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
});

const nodes = [["a", null, "Álgebra"], ["a1", "a", "Tema_1 <b>"], ["b", null, "Bases"], ["a1x", "a1", "Repetido"], ["a2", "a", "Repetido"], ["b1", "b", ""], ["c", null, "Cierre"]];
// Sin las funciones posteriores a GTK 4.10 si se pide «old».
async function tree(t, { old = false } = {}) {
    const native = await setup(t), { call, Gtk, all } = native;
    if (old) { Object.assign(Gtk.ListView.prototype, { scrollTo: undefined, setTabBehavior: undefined }); }
    call("Ventana", "v", ""); call("Caja", "c", "vertical", 0); call("Contener", "v", "c"); call("ListaJerarquica", "t"); call("Anexar", "c", "t");
    call("Boton", "otro", ""); call("Anexar", "c", "otro");
    const list = all.find(item => item instanceof Gtk.ListView), window = all.find(item => item instanceof Gtk.Window);
    const seen = recorder(call, "t", ["seleccion_cambiada", "elemento_activado", "expansion_cambiada"]);
    const row = text => list.children.find(cell => cell.children[0].getChild().getText() === text).item.row;
    const textOf = widget => widget?.getChild?.()?.getText?.();
    return { ...native, list, window, row, set: (name, value) => call("Establecer", "t", name, value),
        get: (...names) => names.map(name => call("Obtener", "t", name)),
        // Un guion por nivel; entre corchetes, el elegido.
        shown: () => list.children.map(({ item, children: [expander] }) => "-".repeat(item.row.depth) + (list.selection.row === item.row ? `[${textOf(expander)}]` : textOf(expander))),
        choose: text => list.selection.setSelected(row(text).getPosition()), focused: () => textOf(window.focused),
        press: (key, modifiers = 0) => [...list.controllers].some(item => item.emit("key-pressed", native.Gdk["KEY_" + key], 0, modifiers)),
        frames: async () => { for (let i = 0; i < 4; i++) { await settled(); } },
        events: async () => { await settled(); return seen.splice(0).map(([name, id, ...args]) => { assert.equal(id, "t"); return [name.split("_")[0], ...args]; }); } };
}

test("GUI base: ListaJerarquica recuerda las ramas internas, mantiene visible la selección y avisa en orden", async t => {
    const { set, get, shown, row, choose, events, list } = await tree(t);
    assert.deepEqual([get("datos", "seleccion", "expandidos"), shown()], [[[], null, []], []]);
    const data = structuredClone(nodes); set("datos", data); data[0][2] = "Cambio externo"; get("datos")[0][0][2] = "Mutación devuelta";
    assert.deepEqual([get("datos"), shown(), await events()], [[nodes], ["Álgebra", "Bases", "Cierre"], []], "empieza plegada y sin selección");

    set("seleccion", "a1x"); assert.deepEqual(shown(), ["Álgebra", "-Tema_1 <b>", "--[Repetido]", "-Repetido", "Bases", "Cierre"]);
    assert.deepEqual([get("seleccion", "expandidos"), await events()], [["a1x", ["a", "a1"]], [["expansion", ["a", "a1"]], ["seleccion", "a1x"]]], "abre los antecesores");
    row("Álgebra").setExpanded(false);
    assert.deepEqual([shown(), get("seleccion", "expandidos"), await events()],
        [["[Álgebra]", "Bases", "Cierre"], ["a", ["a1"]], [["expansion", ["a1"]], ["seleccion", "a"]]], "plegar elige la rama y recuerda la interna");
    row("Álgebra").setExpanded(true); assert.deepEqual(shown(), ["[Álgebra]", "-Tema_1 <b>", "--Repetido", "-Repetido", "Bases", "Cierre"]);
    assert.deepEqual(await events(), [["expansion", ["a", "a1"]]], "la selección no cambió");

    set("expandidos", ["b", "a1"]); assert.deepEqual([shown(), get("expandidos"), await events()],
        [["[Álgebra]", "Bases", "-", "Cierre"], [["a1", "b"]], [["expansion", ["a1", "b"]]]], "se lee en el orden de los datos");
    set("expandidos", ["a1", "b"]); set("seleccion", "a"); assert.deepEqual(await events(), [], "asignar lo mismo no avisa");
    choose("Cierre"); choose("Bases"); assert.deepEqual([get("seleccion"), await events()], [["b"], [["seleccion", "c"], ["seleccion", "b"]]]);
    list.selection.setSelected(0xffffffff); assert.deepEqual([get("seleccion"), await events()], [[null], [["seleccion", null]]], "el usuario puede quitarla");
    set("seleccion", "b1"); set("expandidos", []); assert.deepEqual([shown(), (await events()).at(-1)], [["Álgebra", "[Bases]", "Cierre"], ["seleccion", "b"]]);
    list.emit("activate", 2); list.emit("activate", 0); assert.deepEqual([await events(), get("seleccion", "expandidos")],
        [[["elemento", "c", "Cierre"], ["elemento", "a", "Álgebra"]], ["b", []]], "activar no elige ni abre");

    const many = Array.from({ length: 70 }, (_, index) => [["r" + index, null, "R"], ["h" + index, "r" + index, "H"]]).flat(); set("datos", many);
    const all = many.filter(([, parent]) => !parent).map(([key]) => key); set("expandidos", all); assert.deepEqual([shown().length, get("expandidos")], [140, [all]]);
});

test("GUI base: ListaJerarquica conserva lo que sigue siendo válido al cambiar sus datos", async t => {
    const { set, get, shown, events } = await tree(t);
    set("datos", nodes); set("expandidos", ["a", "a1", "b"]); set("seleccion", "a1x"); await events();
    set("datos", [...nodes, ["d", null, "Datos"]]); assert.deepEqual([shown().length, get("seleccion", "expandidos"), await events()], [8, ["a1x", ["a", "a1", "b"]], []]);
    set("datos", [["n", null, "Nuevo"], ["a", "n", "Álgebra"], ["a1x", "a", "Otro texto"], ["b", null, "Bases"]]);
    assert.deepEqual([shown(), get("expandidos"), await events()],
        [["Nuevo", "-Álgebra", "--[Otro texto]", "Bases"], [["n", "a"]], [["expansion", ["n", "a"]]]], "b y a1 ya no son ramas; n se abre para mostrar la selección");
    set("datos", [["b", null, "Bases"]]); assert.deepEqual([shown(), get("seleccion", "expandidos"), await events()],
        [["Bases"], [null, []], [["expansion", []], ["seleccion", null]]]);
    set("datos", []); assert.deepEqual([shown(), await events()], [[], []]);
});

test("GUI base: ListaJerarquica rechaza completo un valor incorrecto", async t => {
    const { call, set, get, shown, events } = await tree(t);
    set("datos", nodes); set("expandidos", ["a", "a1"]); set("seleccion", "a2"); await events(); const before = [get("datos", "seleccion", "expandidos"), shown()];
    const wrong = { datos: [null, "a", [["x"]], [["x", null]], [["x", null, "X", 1]], [["", null, "X"]], [[1, null, "X"]], [["x", null, 1]], [["x", null, "X"], ["x", null, "Y"]],
            [["x", "y", "X"], ["y", null, "Y"]], [["x", "x", "X"]], [["x", "", "X"]], [["x", "a", "X"]]],
        seleccion: ["nadie", "", 0, -1, ["a"]], expandidos: [null, "a", ["nadie"], ["a", "a"], ["a", "c"], ["a", "a1x"], [""], [0]] };
    for (const [name, values] of Object.entries(wrong)) {
        for (const value of values) { assert.throws(() => set(name, value), { code: "CLRS_GUI_INVALID_PROPERTY_VALUE" }, JSON.stringify([name, value])); }
    }
    assert.deepEqual([[get("datos", "seleccion", "expandidos"), shown()], await events()], [before, []], "un rechazo no cambia nada");
    assert.throws(() => call("Anexar", "t", "otro"), { code: "CLRS_GUI_ACTION_NOT_SUPPORTED" });
    assert.throws(() => call("AnexarFila", "t", ["x", null, "X"]), { code: "CLRS_GUI_ACTION_NOT_SUPPORTED" });
    assert.throws(() => call("Conectar", "t", "fila_activada", createGuiCallbackReference(() => {}, false)), { code: "CLRS_GUI_EVENT_NOT_FOUND" });
});

for (const old of [false, true]) {
    test(`GUI base: ListaJerarquica se recorre con el teclado y no pierde el foco${old ? " en GTK 4.10" : ""}`, async t => {
        const { call, set, get, press, focused, frames, events, list, window, row, all, Gtk } = await tree(t, { old });
        const [button] = all.filter(item => item instanceof Gtk.Button); set("datos", nodes); set("seleccion", "b1"); await events();
        assert.equal(list.tabBehavior, old ? undefined : Gtk.ListTabBehavior.ITEM);
        await frames(); list.scrolled.splice(0); call("Mostrar", "v"); await frames(); assert.deepEqual(list.scrolled, [2], "al aparecer pone a la vista la elegida");
        window.setVisible(false); window.setVisible(true); await frames(); assert.deepEqual(list.scrolled.splice(0), [2], "pero sólo la primera vez");
        button.grabFocus(); set("seleccion", "a"); assert.equal(window.focused, button, "no toma el foco si estaba en otro control");

        assert.equal(call("Enfocar", "t"), true); assert.equal(focused(), "Álgebra"); await events();
        const steps = [["Left", "Álgebra", false], ["Right", "Álgebra", true], ["KP_Right", "Tema_1 <b>", true], ["Right", "Tema_1 <b>", true], ["Right", "Repetido", true], ["Right", "Repetido", false],
            ["KP_Left", "Tema_1 <b>", true], ["Left", "Tema_1 <b>", true], ["Left", "Álgebra", true]];
        for (const [key, text, handled] of steps) { assert.deepEqual([press(key), focused()], [handled, text], key); }
        assert.deepEqual(await events(), [["expansion", ["a", "b"]], ["seleccion", "a1"], ["expansion", ["a", "a1", "b"]], ["seleccion", "a1x"], ["seleccion", "a1"], ["expansion", ["a", "b"]], ["seleccion", "a"]]);
        assert.deepEqual([press("Right", 1), press("Right", 4), press("Right", 8), press("Down")], [false, false, false, false], "otras teclas siguen su camino");

        set("seleccion", "a1x"); assert.equal(focused(), "Repetido"); row("Álgebra").setExpanded(false); assert.equal(focused(), "Álgebra", "va a la rama que oculta la fila");
        set("seleccion", "a2"); set("seleccion", "c"); list.focusOn(row("Repetido")); row("Álgebra").setExpanded(false); await frames();
        assert.deepEqual([focused(), get("seleccion")], ["Álgebra", ["c"]], "también si la fila no era la elegida");
        set("seleccion", "b1"); set("datos", nodes.filter(([key]) => key !== "c")); assert.equal(focused(), "", "sigue en la elegida aunque cambien los datos");
        set("datos", [["z", null, "Zeta"]]); assert.deepEqual([focused(), get("seleccion")], ["Zeta", [null]]); set("datos", []); assert.equal(window.focused, list);
        set("datos", nodes); button.grabFocus(); assert.equal(call("Enfocar", "t"), true); assert.equal(focused(), "Álgebra", "sin selección, la primera");
        await frames(); list.scrolled.splice(0); [...list.controllers].find(item => item instanceof Gtk.EventControllerFocus).emit("enter"); await settled();
        assert.deepEqual(list.scrolled, [0], "entrar con el tabulador pone la fila a la vista");
        set("enfocable", false); assert.deepEqual([get("enfocable"), list.canFocus], [[false], false]);
    });
}

test("GUI base: ListaJerarquica se libera con su ventana y con la sesión", async t => {
    const { call, set, get, list, row, events, frames, session, styles } = await tree(t);
    set("datos", nodes); call("Mostrar", "v"); set("seleccion", "b1"); await events();
    const { selection, factory } = list, { model } = selection, branch = row("Álgebra"), watched = [list, factory, ...list.controllers];
    set("seleccion", "a2"); call("Cerrar", "v"); branch.setExpanded(false); await frames();
    assert.deepEqual([watched.map(item => item.signals.size), selection.signals.size, list.selection, await events()], [watched.map(() => 0), 0, null, []], "nada queda conectado ni pendiente");
    assert.equal(model.signals.size, 1, "sólo la propia selección de GTK observa el modelo");
    assert.throws(() => get("datos"), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" });
    call("Ventana", "w", ""); call("ListaJerarquica", "u"); call("Contener", "w", "u"); call("Establecer", "u", "datos", nodes); assert.equal(styles.length, 1);
    await session.dispose(); assert.equal(styles.length, 0);
});

async function dialogs(t) {
    const native = await setup(t), { call, Gtk, all } = native;
    call("Ventana", "v", "Principal"); call("Dialogo", "d", "Datos", "v");
    call("CampoEntrada", "e"); call("Contener", "d", "e"); call("Mostrar", "v");
    const [window, dialog] = all.filter(item => item instanceof Gtk.Window);
    let veto = false; const closes = [];
    call("Conectar", "d", "cerrar", createGuiCallbackReference(id => { closes.push(id); return veto; }, true));
    return { ...native, window, dialog, closes, refuse(value) { veto = value; },
        visible: (...ids) => ids.map(id => call("Obtener", id, "visible")) };
}

test("GUI base: Dialogo se cierra ocultándose, avisa y conserva su contenido", async t => {
    const { call, window, dialog, closes, refuse, visible, Gtk } = await dialogs(t);
    const get = name => call("Obtener", "d", name);
    assert.deepEqual([get("titulo"), get("modal"), get("padre"), get("ancho"), get("alto"), get("visible")], ["Datos", true, "v", -1, -1, false]);
    assert.deepEqual([dialog.owner, dialog.accessibleRole], [window, Gtk.AccessibleRole.DIALOG]);
    call("Cerrar", "d"); assert.deepEqual(closes, [], "oculto no hay nada que cerrar");
    call("Mostrar", "d"); call("Establecer", "e", "texto", "Ana");
    refuse(true); call("Cerrar", "d"); assert.equal(dialog.presses("Escape"), true); assert.deepEqual([visible("d"), closes.splice(0)], [[true], ["d", "d"]]);
    refuse(false); dialog.presses("Escape"); assert.deepEqual([visible("d"), closes.splice(0)], [[false], ["d"]]);
    call("Mostrar", "d"); assert.equal(call("Obtener", "e", "texto"), "Ana");
    call("Ocultar", "d"); assert.deepEqual([visible("d"), closes], [[false], []], "Ocultar no avisa");
    for (const [name, value] of [["titulo", "Otro"], ["modal", false], ["redimensionable", false], ["ancho", 300], ["alto", 200]]) {
        call("Establecer", "d", name, value); assert.equal(get(name), value);
    }
    assert.deepEqual(dialog.requestedSize, [300, 200]);
    assert.equal(window.presses("Escape"), false, "una ventana normal no se cierra con Escape");
});

test("GUI base: Dialogo se oculta y termina con su padre, y oculto no mantiene vivo el programa", async t => {
    const { call, session, window, dialog, closes, visible, all, Gtk } = await dialogs(t);
    call("Dialogo", "sub", "Interno", "d"); const sub = all.filter(item => item instanceof Gtk.Window).at(-1);
    call("Mostrar", "d"); call("Mostrar", "sub"); call("Ocultar", "v");
    assert.deepEqual([visible("v", "d", "sub"), closes], [[false, false, false], []]);
    call("Mostrar", "v"); assert.deepEqual(visible("v", "d", "sub"), [true, false, false], "no reaparecen solos");

    // Al cerrarse el diálogo activo, su padre vuelve a serlo.
    call("Mostrar", "d"); let { presented } = window;
    call("Cerrar", "d"); assert.equal(window.presented, presented + 1);
    call("Mostrar", "d"); dialog.setActive(false); await new Promise(setImmediate); ({ presented } = window);
    call("Cerrar", "d"); assert.equal(window.presented, presented, "si no estaba activo, no quita el lugar a nadie");
    dialog.setActive(true);

    call("Mostrar", "d"); call("Mostrar", "sub"); call("Cerrar", "v");
    assert.deepEqual([dialog.destroyed, sub.destroyed, dialog.signals.size, sub.signals.size], [true, true, 0, 0]);
    for (const id of ["v", "d", "sub", "e"]) { assert.throws(() => call("Mostrar", id), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" }, id); }
    call("Dialogo", "suelto", "Sin padre", null); assert.equal(call("Obtener", "suelto", "padre"), null);
    call("Mostrar", "suelto");
    let idle = false; const waiting = session.waitForIdle().then(() => { idle = true; });
    await settled(); assert.equal(idle, false, "visible mantiene vivo el programa");
    call("Cerrar", "suelto"); await waiting; assert.equal(idle, true);
});

test("GUI base: Dialogo rechaza padres, propiedades, acciones y usos que no le corresponden", async t => {
    const { call } = await dialogs(t);
    call("Caja", "c", "vertical", 0); call("AyudaEmergente", "f", "v", "Ayuda"); call("Boton", "b", "Uno");
    const cases = [["CLRS_GUI_COMPONENT_NOT_FOUND", "Dialogo", "x", "X", "nadie"], ["CLRS_GUI_COMPONENT_NOT_FOUND", "Dialogo", "x", "X", "x"],
        ["CLRS_GUI_WRONG_COMPONENT_TYPE", "Dialogo", "x", "X", "c"], ["CLRS_GUI_WRONG_COMPONENT_TYPE", "Dialogo", "x", "X", "f"],
        ["CLRS_GUI_INVALID_ARGUMENT", "Dialogo", "x", "X"], ["CLRS_GUI_DUPLICATE_ID", "Dialogo", "d", "X", "v"],
        ["CLRS_GUI_WRONG_COMPONENT_TYPE", "Anexar", "c", "d"], ["CLRS_GUI_PARENT_CONFLICT", "Contener", "d", "b"],
        ["CLRS_GUI_PROPERTY_READ_ONLY", "Establecer", "d", "padre", null], ["CLRS_GUI_PROPERTY_NOT_FOUND", "Establecer", "d", "ocultar_al_cerrar", false],
        ["CLRS_GUI_ACTION_NOT_SUPPORTED", "Maximizar", "d"], ["CLRS_GUI_ACTION_NOT_SUPPORTED", "Restaurar", "d"]];
    for (const [code, ...step] of cases) { assert.throws(() => call(...step), { code }, step.join(" ")); }
    call("Dialogo", "x", "X", "v"); // Un intento fallido no reserva el identificador.
    call("AyudaEmergente", "a", "x", "Ayuda");
});

test("GUI base: una ventana modal descarta las pulsaciones hechas en las que bloquea", async t => {
    const { window, dialog, Gtk } = await dialogs(t);
    const [guard] = dialog.controllers.values().filter(item => item instanceof Gtk.GestureClick);
    const inner = new Gtk.Popover(); inner.setParent(dialog);
    const claimed = surface => { guard.state = null; guard.press(surface, 0, 0); return guard.state === Gtk.EventSequenceState.CLAIMED; };
    assert.deepEqual([window.surface, null, dialog.surface, inner.surface].map(claimed), [true, true, false, false]);
    assert.equal(guard.button, 0, "con cualquier botón");
});
