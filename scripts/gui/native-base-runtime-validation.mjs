import assert from "node:assert/strict";
import { getGuiRuntimeFactorySource } from "../../src/runtime/gui/GuiRuntimeSource.js";
import { createGuiCallbackReference, invokeGuiCallback } from "../../src/compiler/gui/GuiCallbackBridge.js";
import { spawnSync } from "node:child_process";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { JavaScriptGenerator } from "../../src/compiler/JavaScriptGenerator.js";

const watchdog = setTimeout(() => { console.error("Runtime base: tiempo agotado"); process.exit(1); }, 15000);
const namespace = await import(process.argv[2]);
const Gtk = namespace.default.require("Gtk", "4.0");
const original = Gtk.Settings.getDefault();
// El compilador incorpora exactamente esta fábrica, no una simulación de widgets.
const factory = Function(`return (${getGuiRuntimeFactorySource()})`)();
const session = await factory(namespace, { programKey: "native-base-validation", invokeCallback: invokeGuiCallback });
const call = (name, ...args) => session.invoke(name, args);
const checks = [];
try {
    const theme = call("ObtenerTema");
    const dark = Gtk.Settings.getDefault().gtkApplicationPreferDarkTheme;
    assert.equal(call("ObtenerModoTema"), "sistema");
    call("EstablecerModoTema", "oscuro");
    assert.equal(Gtk.Settings.getDefault().gtkApplicationPreferDarkTheme, true);
    call("EstablecerTema", theme);
    call("EstablecerModoTema", "sistema");
    assert.equal(Gtk.Settings.getDefault().gtkApplicationPreferDarkTheme, dark);
    checks.push("theme-baseline-mode-and-name");
    call("Ventana", "v1", "CLRS runtime base · cierre automático");
    call("VentanaAplicacion", "v2", "CLRS runtime base · segunda ventana");
    call("Caja", "box", "vertical", 4);
    call("Cuadricula", "grid");
    call("ContenedorDesplazable", "scroll");
    call("Contener", "v1", "scroll");
    call("Contener", "scroll", "box");
    call("Anexar", "box", "grid");
    call("Quitar", "box", "grid");
    call("Preponer", "box", "grid");
    call("Quitar", "scroll", "box");
    call("Contener", "scroll", "box");
    assert.throws(() => call("Contener", "v2", "box"), { code: "CLRS_GUI_PARENT_CONFLICT" });
    checks.push("native-containment-and-private-viewport-detach");
    call("Establecer", "v1", "ancho", 420);
    call("Establecer", "v1", "alto", 160);
    assert.equal(call("Obtener", "v1", "ancho"), 420);
    for (const [id, property, value] of [["box", "alineacion_horizontal", "rellenar"],
        ["box", "orientacion", "horizontal"], ["box", "margen_inicio", 8], ["grid", "separacion_filas", 6],
        ["scroll", "politica_horizontal", "siempre"], ["scroll", "marco", true], ["v1", "titulo", "CLRS base"]]) {
        call("Establecer", id, property, value);
        assert.equal(call("Obtener", id, property), value);
    }
    for (const property of ["activa", "maximizada", "pantalla_completa"]) {
        assert.equal(typeof call("Obtener", "v1", property), "boolean");
    }
    checks.push("curated-properties-enums-and-requested-size");
    for (const [id, values] of [
        ["box", { visible: true, habilitado: true, opacidad: 1, ancho_minimo: 50, alto_minimo: 20,
            expandir_horizontal: true, expandir_vertical: true, alineacion_vertical: "centro",
            margen_superior: 3, margen_inferior: 3, margen_inicio: 3, margen_fin: 3,
            enfocable: true, separacion: 4, homogeneo: true }],
        ["grid", { separacion_columnas: 4, filas_homogeneas: true, columnas_homogeneas: true }],
        ["scroll", { politica_vertical: "automatico", desplazamiento_cinetico: true, desplazamiento_superpuesto: false,
            ancho_contenido_minimo: 50, alto_contenido_minimo: 30, ancho_contenido_maximo: 200, alto_contenido_maximo: 150 }],
        ["v1", { redimensionable: true, modal: false, decorada: true, cerrable: true, ocultar_al_cerrar: false }]
    ]) {
        for (const [name, value] of Object.entries(values)) {
            call("Establecer", id, name, value);
            assert.equal(call("Obtener", id, name), value, `${id}.${name}`);
        }
    }
    call("EstablecerModoTema", "claro");
    assert.equal(call("Obtener", "v1", "ancho"), 420);
    checks.push("all-base-properties-and-theme-after-widget-creation");
    let veto = true;
    let seen;
    call("Conectar", "v1", "cerrar", createGuiCallbackReference(id => { seen = id; return veto; }, true));
    call("Mostrar", "v1"); call("Mostrar", "v2");
    await new Promise(resolve => setTimeout(resolve, 30));
    call("Cerrar", "v1");
    assert.equal(seen, "v1");
    assert.equal(call("Obtener", "v1", "visible"), true);
    call("Establecer", "v2", "ocultar_al_cerrar", true);
    call("Cerrar", "v2");
    assert.equal(call("Obtener", "v2", "visible"), false);
    // Un diálogo depende de su ventana: se oculta y termina con ella, y oculto no mantiene vivo el programa.
    const closes = []; let keepOpen = true;
    call("Dialogo", "d1", "CLRS diálogo · cierre automático", "v1"); call("Dialogo", "d2", "CLRS diálogo interno · cierre automático", "d1");
    call("Etiqueta", "note", "Contenido"); call("Contener", "d1", "note");
    call("Conectar", "d1", "cerrar", createGuiCallbackReference(id => { closes.push(id); return keepOpen; }, true));
    const visible = (...ids) => ids.map(id => call("Obtener", id, "visible"));
    const settle = () => new Promise(resolve => setTimeout(resolve, 30));
    assert.deepEqual([call("Obtener", "d1", "modal"), call("Obtener", "d1", "padre"), ...visible("d1", "d2")], [true, "v1", false, false]);
    call("Cerrar", "d1"); assert.deepEqual(closes, []);
    call("Mostrar", "d1"); await settle();
    call("Cerrar", "d1"); assert.deepEqual([visible("d1"), closes.splice(0)], [[true], ["d1"]]);
    keepOpen = false; call("Cerrar", "d1"); await settle();
    assert.deepEqual([visible("d1"), closes.splice(0), call("Obtener", "note", "texto")], [[false], ["d1"], "Contenido"]);
    call("Mostrar", "d1"); call("Mostrar", "d2"); await settle();
    call("Ocultar", "v1"); await settle(); assert.deepEqual([visible("v1", "d1", "d2"), closes], [[false, false, false], []]);
    call("Mostrar", "v1");
    checks.push("dialog-close-veto-hides-keeps-content-and-follows-its-owner");
    let ended = false;
    const idle = session.waitForIdle().then(() => { ended = true; });
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(ended, false);
    call("Mostrar", "v2");
    call("Establecer", "v2", "ocultar_al_cerrar", false);
    call("Cerrar", "v2");
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(ended, false);
    veto = false;
    call("Cerrar", "v1");
    await idle;
    for (const id of ["d1", "d2", "note"]) { assert.throws(() => call("Mostrar", id), { code: "CLRS_GUI_COMPONENT_NOT_FOUND" }); }
    checks.push("hidden-dialogs-end-with-their-owner");
    checks.push("close-veto-hide-not-destroy-and-last-window-lifetime");
} finally {
    await session.dispose();
    clearTimeout(watchdog);
}
assert.ok(original === null || typeof original === "object");
for (const [source, status, expected] of [
    ['incluir "clrs.lib.gui"\nPrincipal()\n    escribir ObtenerModoTema()', 0, /sistema/u],
    [['incluir "clrs.lib.std"', 'incluir "clrs.lib.gui"', "AL_CERRAR(id)", '    retornar Longitud(id) == 0', "Principal()",
        '    VentanaAplicacion("v", "CLRS generado · cierre automático")', '    Caja("c", "vertical", 0)',
        '    Contener("v", "c")', '    Conectar("v", "cerrar", AL_CERRAR)',
        '    Mostrar("v")', '    Cerrar("v")', '    escribir "GUI_GENERATED_BASE_OK"'].join("\n"), 0, /GUI_GENERATED_BASE_OK/u],
    ['incluir "clrs.lib.gui"\nPrincipal()\n    Ventana("v", "")\n    Cuadricula("v")', 70, /Ya existe un componente/u]
]) {
    const generated = new JavaScriptGenerator().generate(parseSource(source).ast, {
        runtimeContext: { gui: { moduleUrl: process.argv[2], factorySource: getGuiRuntimeFactorySource() } }
    });
    const child = spawnSync(process.execPath, ["--input-type=module"], { input: generated.generatedCode,
        encoding: "utf8", windowsHide: true, timeout: 10000 });
    assert.equal(child.error, undefined, child.error?.message);
    assert.equal(child.status, status, child.stderr);
    assert.match(child.stdout + child.stderr, expected);
}
checks.push("generated-clrs-theme-only-window-callback-and-localized-error");
console.log(JSON.stringify({ node: process.versions.node, platform: process.platform, arch: process.arch,
    gtk: [Gtk.getMajorVersion(), Gtk.getMinorVersion(), Gtk.getMicroVersion()], checks }, null, 2));
