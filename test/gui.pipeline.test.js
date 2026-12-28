import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { detectGuiUsage } from "../src/semantic/gui/GuiUsageDetector.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { createGuiCallbackReference, invokeGuiCallback } from "../src/compiler/gui/GuiCallbackBridge.js";
import { buildProgramRuntime } from "../src/compiler/runtime/ProgramRuntimeSource.js";
import { MemoryFunctionName, TestingFunctionName } from "../src/standard-library/LibraryNames.js";
import { SYNCHRONOUS_STANDARD_FUNCTIONS } from "../src/standard-library/StandardLibraryInvocation.js";
import { withLibraries } from "./support/LibraryPrograms.js";
import { getGuiRuntimeFactorySource } from "../src/runtime/gui/GuiRuntimeSource.js";

// Límite de seguridad para los procesos hijos: solo corta un proceso colgado.
// Con la suite completa en paralelo, arrancar Node puede tardar varios
// segundos, así que no es una medida de rendimiento.
const CHILD_TIMEOUT_MS = 60000;

// Estas fuentes prueban las reglas de la interfaz; la cabecera la pone el banco.
function analyze(source) {
    const ast = parseSource(withLibraries(source)).ast;
    return { ast, semanticModel: new SemanticAnalyzer().analyze(ast) };
}
function code(source, options = {}) {
    const { ast, semanticModel } = analyze(source);
    return new JavaScriptGenerator().generate(ast, { semanticModel, ...options });
}
function hasCode(error, code) { return error.code === code || error.diagnostics?.some(diagnostic => diagnostic.code === code); }

// Un runtime mínimo que conecta y avisa: basta para comprobar cómo se arma el programa.
function fakeRuntime(_binding, { invokeCallback, programKey }) {
    const listeners = [];
    const pending = [];
    return {
        invoke(name, args) {
            if (name === "Conectar") { listeners.push(args); }
            if (name === "Mostrar") {
                for (const [id, event, reference] of listeners) {
                    const result = invokeCallback(reference, id, [], event === "cerrar");
                    if (result && typeof result.then === "function") { pending.push(result); }
                    else { console.log("RETORNO", result); }
                }
            }
            if (name === "AbrirArchivo") { return Promise.resolve("ruta-local"); }
            if (name === "Obtener") { return true; }
        },
        async waitForIdle() { await Promise.all(pending); console.log("IDLE", programKey); },
        dispose() { console.log("DISPOSE"); }
    };
}
const runtimeContext = { gui: {
    moduleUrl: new URL("./fixtures/gui/binding-stub.mjs", import.meta.url).href,
    factorySource: fakeRuntime.toString()
} };
function execute(generatedCode) {
    const result = spawnSync(process.execPath, ["--input-type=module"], {
        input: generatedCode, encoding: "utf8", timeout: CHILD_TIMEOUT_MS, windowsHide: true
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
}

test("GUI semántica: nombres estándar, aridad y dominios sin cambios al AST", () => {
    const ast = parseSource('incluir "clrs.lib.gui"\nPrincipal()\n    Boton("b", "Aceptar")\n    EstablecerModoTema("oscuro")').ast;
    const before = JSON.stringify(ast);
    const model = new SemanticAnalyzer().analyze(ast);
    assert.equal(JSON.stringify(ast), before);
    assert.deepEqual(model.gui.usage.functionNames, ["Boton", "EstablecerModoTema"]);
    for (const [source, error] of [
        ['Boton("b")', "CLRS_GUI_INVALID_ARGUMENT"], ['Boton(1, "b")', "CLRS_GUI_INVALID_ID"],
        ['EstablecerModoTema("dark")', "CLRS_GUI_INVALID_THEME_MODE"],
        ['EstablecerTema(3)', "CLRS_GUI_INVALID_THEME_NAME"],
        ['Caja("c", "horizontal", -1)', "CLRS_GUI_INVALID_ARGUMENT"],
        ['CampoNumerico("e", 10, 1, 1)', "CLRS_GUI_INVALID_ARGUMENT"],
        ['Colocar("g", "h", -1, 0, 1, 1)', "CLRS_GUI_INVALID_ARGUMENT"],
        ['Colocar("g", "h", 0, -1, 1, 1)', "CLRS_GUI_INVALID_ARGUMENT"]
    ]) { assert.throws(() => analyze(source), failure => hasCode(failure, error)); }
    assert.doesNotThrow(() => analyze('CONFIGURA(id, tema)\n    Boton(id, "a")\n    EstablecerTema(tema)'));
});

test("GUI renombres: los nombres anteriores quedan libres para el programa", () => {
    const previous = ["Entrada", "EntradaContrasena", "EntradaNumerica", "BotonEnlace", "Calendario", "ListaVisual", "VistaColumnas"];
    for (const name of previous) {
        const library = 'incluir "clrs.lib.gui"\n';
        const { ast } = parseSource(`${library}${name}(n)\n    retornar n + 1\nPrincipal()\n    escribir ${name}(1)`);
        const model = new SemanticAnalyzer().analyze(ast);
        assert.deepEqual(model.gui.usage.functionNames, [], name);
        // Sin declararla es una función desconocida: no hay alias.
        const missing = parseSource(`${library}Principal()\n    ${name}("e")`).ast;
        assert.throws(() => new SemanticAnalyzer().analyze(missing), new RegExp(`«${name}» no está definido`, "u"));
    }
});

test("GUI detección: la biblioteca incluida decide GTK; las llamadas resueltas, las funciones", () => {
    for (const source of [
        'escribir "Boton(123)"', '// Ventana("v", "x")\nescribir 1',
        'Boton(a)\n    retornar a\nPrincipal()\n    Boton(1)',
        'PRUEBA(Boton)\n    Boton(1)',
        'OTRA()\n    Boton = 1\n    escribir Boton'
    ]) {
        for (const included of [false, true]) {
            const { ast } = parseSource(included ? 'incluir "clrs.lib.gui"\n' + source : source);
            const usage = detectGuiUsage(ast, new SemanticAnalyzer().analyze(ast));
            assert.equal(usage.requiresGui, included, source);
            assert.deepEqual(usage.capabilities, included ? ["gui"] : []);
            assert.deepEqual(usage.functionNames, []);
            assert.equal(usage.location?.startLine ?? null, included ? 1 : null);
        }
    }
    assert.deepEqual(analyze('tema = ObtenerTema()').semanticModel.gui.usage.functionNames, ["ObtenerTema"]);
    // Una función que nadie llama también se emite: su código queda en el programa.
    assert.deepEqual(analyze('NO_USADA()\n    Boton("b", "a")').semanticModel.gui.usage.functionNames, ["Boton"]);
    const nested = analyze('Principal()\n    valores = [[Obtener("b", "texto")]]');
    assert.deepEqual(nested.semanticModel.gui.usage.functionNames, ["Obtener"]);
    assert.throws(() => analyze('alias = Boton'), error => hasCode(error, "CLRS_GUI_FUNCTION_REFERENCE_NOT_ALLOWED"));
    assert.throws(() => analyze('lista = [Boton]'), error => hasCode(error, "CLRS_GUI_FUNCTION_REFERENCE_NOT_ALLOWED"));
});

test("GUI callbacks: sólo identificador de función CLRS en la posición especial de Conectar", () => {
    const prefix = 'AL_CLIC(id)\n    retornar VERDAD\n';
    for (const expression of ['"AL_CLIC"', 'AL_CLIC("b")', '1', '[AL_CLIC]', 'Longitud']) {
        assert.throws(() => analyze(prefix + `Conectar("b", "clic", ${expression})`), error => hasCode(error, "CLRS_GUI_INVALID_CALLBACK"));
    }
    assert.throws(() => analyze('REGISTRA(callback)\n    Conectar("b", "clic", callback)'), error => hasCode(error, "CLRS_GUI_INVALID_CALLBACK"));
    assert.throws(() => analyze(prefix + 'AL_CLIC = 2\nConectar("b", "clic", AL_CLIC)'), error => hasCode(error, "CLRS_GUI_INVALID_CALLBACK"));
    assert.doesNotThrow(() => analyze(prefix + 'Conectar("b", "clic", AL_CLIC)'));
    // Una función del usuario llamada Conectar no adquiere reglas GUI.
    assert.deepEqual(analyze('Conectar(x)\n    retornar x\nPrincipal()\n    Conectar(2)').semanticModel.gui.usage.calls, []);
});

test("GUI callbacks: propaga suspensión transitiva, recursión y eventos dinámicos", () => {
    const prefix = 'LEE()\n    a = 0\n    leer a\nAL_CERRAR(id)\n    LEE()\n    retornar VERDAD\n';
    assert.throws(() => analyze(prefix + 'Conectar("v", "cerrar", AL_CERRAR)'), error => hasCode(error, "CLRS_GUI_CALLBACK_REQUIRES_SYNC"));
    const dynamic = analyze(prefix + 'REGISTRA(evento)\n    Conectar("v", evento, AL_CERRAR)');
    assert.equal(dynamic.semanticModel.gui.synchronousFunctions.size, 0);
    const recursion = analyze('A(n)\n    si n > 0\n        retornar A(n - 1)\n    retornar VERDAD\nAL_CERRAR(id)\n    retornar A(2)\nConectar("v", "cerrar", AL_CERRAR)');
    assert.equal(recursion.semanticModel.gui.synchronousFunctions.size, 2);
    assert.throws(() => analyze('AL_CERRAR(id)\n    retornar AbrirArchivo("d", "v")\nConectar("v", "cerrar", AL_CERRAR)'), error => hasCode(error, "CLRS_GUI_CALLBACK_REQUIRES_SYNC"));
});

test("GUI generación: callbacks síncronos conservan llamadas, closures y nombres higiénicos", () => {
    const result = code('AYUDA(texto)\n    retornar Longitud(texto) > 0\nAL_CERRAR(id)\n    retornar AYUDA(id)\nPrincipal()\n    Ventana("v", "Prueba")\n    Conectar("v", "cerrar", AL_CERRAR)\n    Mostrar("v")', { runtimeContext });
    assert.deepEqual(result.requiredCapabilities, ["gui"]);
    assert.match(result.userCode, /\$clrs\$gui\$callback\(\$clrs\$/u);
    assert.match(result.generatedCode, /\nfunction Longitud\(/u);
    assert.match(result.userCode, /return returnTo_clrs\(\$clrs\$caller, Longitud\(/u);
    const output = execute(result.generatedCode);
    assert.match(output, /RETORNO true/u);
    assert.match(output, /IDLE .+\nDISPOSE/u);
    const second = execute(result.generatedCode);
    assert.notEqual(output.match(/IDLE (.+)/u)[1], second.match(/IDLE (.+)/u)[1]);
});

test("GUI generación: callback informativo permite await de diálogos y espera antes de finalizar", () => {
    const result = code('AL_CLIC(id)\n    ruta = AbrirArchivo("d", "v")\n    escribir ruta\nPrincipal()\n    Boton("b", "Prueba")\n    Conectar("b", "clic", AL_CLIC)\n    Mostrar("b")', { runtimeContext });
    assert.match(result.userCode, /await AbrirArchivo/u);
    assert.match(execute(result.generatedCode), /ruta-local\nIDLE .+\nDISPOSE/u);
});

test("GUI generación: callback anidado conserva la closure tras regresar su función contenedora", () => {
    const result = code('REGISTRA()\n    esperado = "ventana original"\n    AL_CERRAR(id)\n        retornar id == esperado y Longitud(id) > 0\n    Conectar(esperado, "cerrar", AL_CERRAR)\nPrincipal()\n    Ventana("ventana original", "Prueba")\n    REGISTRA()\n    Mostrar("ventana original")', { runtimeContext });
    assert.match(execute(result.generatedCode), /RETORNO true/u);
});

test("GUI generación: error limpia la sesión y no filtra rechazos sin manejar", () => {
    const result = code('AL_CLIC(id)\n    LanzarError("Fallo localizado")\nPrincipal()\n    Boton("b", "Prueba")\n    Conectar("b", "clic", AL_CLIC)\n    Mostrar("b")', { runtimeContext });
    const child = spawnSync(process.execPath, ["--input-type=module"], { input: result.generatedCode, encoding: "utf8", timeout: CHILD_TIMEOUT_MS, windowsHide: true });
    assert.equal(child.status, 70);
    assert.match(child.stdout, /DISPOSE/u);
    assert.match(child.stderr, /Fallo localizado/u);
    assert.doesNotMatch(child.stderr, /UnhandledPromiseRejection/u);
});

test("GUI generación: sin contexto falla antes de escribir y sin GUI ensambla solo su runtime", async () => {
    let writes = 0;
    const service = new CompilationService({ fileEmitter: { writeArtifact() { writes += 1; } } });
    const result = await service.tryCompileSource('incluir "clrs.lib.gui"\nBoton("b", "a")', 'prueba.clrs', { temporary: true });
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].code, "CLRS_GUI_RUNTIME_NOT_READY");
    assert.equal(writes, 0);
    const pure = code('Principal()\n    escribir Longitud("abc")');
    const { dependencies, library, endProgram } = buildProgramRuntime(undefined, { standardFunctions: ["Longitud"] });
    assert.equal(pure.generatedCode, dependencies + library + pure.userCode + endProgram);
    assert.doesNotMatch(pure.generatedCode, /node-gtk|\$clrs\$gui/u);
    assert.deepEqual(pure.requiredCapabilities, []);
    const artifact = await service.compileSource('incluir "clrs.lib.gui"\nBoton("b", "a")', 'prueba.clrs', { temporary: true, runtimeContext });
    try {
        assert.deepEqual(artifact.requiredCapabilities, ["gui"]);
        assert.equal(writes, 1);
    } finally {
        await artifact.releaseTemporaryFiles();
    }
    assert.throws(() => code('Boton("b", "a")', { runtimeContext: { gui: { ...runtimeContext.gui, moduleUrl: "https://example.com/a.js" } } }), error => error.code === "CLRS_GUI_DEP_RESOLUTION_FAILED");
});

test("GUI bridge: no invoca callbacks async para retornos inmediatos ni convierte Promises a booleano", async () => {
    let ran = false;
    const ref = createGuiCallbackReference(async () => { ran = true; return true; }, false, { startLine: 2 });
    assert.throws(() => invokeGuiCallback(ref, "v", [], true), error => error.code === "CLRS_GUI_CALLBACK_REQUIRES_SYNC");
    assert.equal(ran, false);
    assert.equal(await invokeGuiCallback(ref, "v", []), true);
    for (const value of [Promise.resolve(true), 1, "true"]) {
        assert.throws(() => invokeGuiCallback(createGuiCallbackReference(() => value, true, null), "v", [], true));
    }
    assert.equal(invokeGuiCallback(createGuiCallbackReference(() => undefined, true, null), "v", [], true), false);
    assert.equal(invokeGuiCallback(createGuiCallbackReference(id => id === "original", true, null), "original", [], true), true);
});

test("GUI bridge: capacidades síncronas estándar no incluyen implementaciones que usan await", () => {
    const { library } = buildProgramRuntime(undefined, {
        testingFunctions: Object.values(TestingFunctionName), memoryNames: Object.values(MemoryFunctionName)
    });

    for (const name of SYNCHRONOUS_STANDARD_FUNCTIONS) {
        const match = library.match(new RegExp(`(?:(?:async )?function ${name}\\(|const ${name} = )[^]*?(?=\\n(?:(?:async )?function |// )|$)`, "u"));
        assert.ok(match, name);
        assert.doesNotMatch(match[0], /\bawait\b/u, name);
    }

    // De las de la memoria sólo está ahí su nombre: lo que hacen va en su entorno.
    const memory = library.slice(library.indexOf("const memory_clrs = "), library.indexOf("const values_clrs = "));

    assert.match(memory, /function createMemoryRuntime/u);
    assert.doesNotMatch(memory, /\bawait\b/u);
});

const completeRuntimeContext = { gui: {
    moduleUrl: new URL("./fixtures/gui/binding-events-stub.mjs", import.meta.url).href,
    factorySource: getGuiRuntimeFactorySource()
} };

test("GUI programa: una respuesta espera a su diálogo y después cierra la ventana", () => {
    const result = code([
        "AL_CAMBIO(id, texto)", '    archivo = AbrirArchivo("f", "v")', "    escribir texto, archivo", '    Cerrar("v")',
        "Principal()", '    VentanaAplicacion("v", "Prueba")', '    CampoEntrada("e")', '    DialogoArchivo("f")',
        '    Contener("v", "e")', '    Conectar("e", "cambio", AL_CAMBIO)', '    Mostrar("v")',
        '    Establecer("e", "texto", "CALLBACK")'
    ].join("\n"), { runtimeContext: completeRuntimeContext });
    assert.match(execute(result.generatedCode), /CALLBACK.*\/seleccion.txt/);
});

// Una función que puede abrir un diálogo es asíncrona entera, aunque casi nunca lo abra.
const SEARCH = [
    "Buscar(id, texto)", '    LimpiarFilas("t")', "    para i = 1 hasta 3", '        AnexarFila("t", [Resultado(texto, i)])',
    '    si texto == "ayuda"', '        ruta = AbrirArchivo("f", NULO)', "        escribir ruta",
    "Resultado(texto, i)", "    retornar texto + i"
];

test("GUI generación: las respuestas a varios eventos no se mezclan, y una que espera a una persona deja pasar a las demás", () => {
    const result = code([...SEARCH, "Principal()", '    CampoEntrada("e")', '    Tabla("t", ["Resultado"])', '    DialogoArchivo("f")',
        '    Conectar("e", "cambio", Buscar)', ...["a", "ab", "ayuda", "x"].map(text => `    Establecer("e", "texto", "${text}")`),
        '    ruta = AbrirArchivo("f", NULO)', '    escribir Obtener("t", "datos")'
    ].join("\n"), { runtimeContext: completeRuntimeContext });
    assert.deepEqual(execute(result.generatedCode).trim().split(/\r?\n/u).sort(), ["/seleccion.txt", '[["x1"], ["x2"], ["x3"]]']);
    // La que sólo calcula no espera, aunque la llame una que sí.
    const declaration = name => new RegExp(`(\\w+) function \\S+\\$${Buffer.from(name).toString("hex")}\\(`, "u").exec(";" + result.userCode)?.[1];
    assert.deepEqual([declaration("Buscar"), declaration("Resultado")], ["async", undefined]);
});

test("GUI generación: mientras una respuesta espera un dato de la consola, otras responden", async t => {
    const result = code(["Preguntar(id, texto)", '    dato = ""', "    leer dato", '    escribir texto, "recibe", dato', "Avisar(id, texto)", '    escribir "aviso", texto',
        "Principal()", '    CampoEntrada("a")', '    CampoEntrada("b")', '    Conectar("a", "cambio", Preguntar)', '    Conectar("b", "cambio", Avisar)',
        '    Establecer("a", "texto", "uno")', '    Establecer("b", "texto", "dos")'
    ].join("\n"), { runtimeContext: completeRuntimeContext });
    const directory = await mkdtemp(path.join(os.tmpdir(), "clrs-gui-leer-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const entry = path.join(directory, "programa.mjs");
    await writeFile(entry, result.generatedCode);
    const child = spawn(process.execPath, [entry], { windowsHide: true, timeout: CHILD_TIMEOUT_MS, stdio: ["pipe", "pipe", "inherit"] });
    let output = "";
    child.stdout.setEncoding("utf8").on("data", text => {
        output += text;
        // El dato se escribe cuando la otra respuesta ya avisó.
        if (output.includes("aviso dos")) { child.stdin.end("7\n"); }
    });
    assert.equal(await new Promise(resolve => { child.once("close", resolve); }), 0);
    assert.match(output, /aviso dos\s+uno recibe 7/u);
});

test("GUI programa: espera sus diálogos aunque no tenga ventana, y recibe valores del lenguaje", () => {
    const result = code([
        "Principal()", '    DialogoAlerta("a", "Elige")', '    Establecer("a", "botones", ["No", "Sí"])',
        '    eleccion = ElegirAlerta("a", NULO)', "    escribir eleccion", '    DialogoArchivo("f")',
        '    rutas = AbrirArchivos("f", NULO)', "    escribir rutas[0]"
    ].join("\n"), { runtimeContext: completeRuntimeContext });
    assert.match(execute(result.generatedCode), /1[\s\S]*\/seleccion.txt/);
});

test("GUI programa: un error en una respuesta o la falta de recursos de GTK se explican al usuario", () => {
    const sources = [
        ['AL_CAMBIO(id, texto)\n    LanzarError("Callback fallido")\nPrincipal()\n    CampoEntrada("e")\n    Conectar("e", "cambio", AL_CAMBIO)\n    Establecer("e", "texto", "x")', /Callback fallido/, {}],
        ['Principal()\n    DialogoArchivo("f")\n    archivo = AbrirArchivo("f", NULO)', /recursos de configuración/, { CLRS_GUI_TEST_MISSING_SCHEMAS: "1" }]
    ];
    for (const [source, message, env] of sources) {
        const result = code(source, { runtimeContext: completeRuntimeContext });
        const child = spawnSync(process.execPath, ["--input-type=module"], { input: result.generatedCode,
            encoding: "utf8", windowsHide: true, timeout: CHILD_TIMEOUT_MS, env: { ...process.env, ...env } });
        assert.equal(child.error, undefined);
        assert.equal(child.status, 70, child.stderr);
        assert.match(child.stderr, message);
        assert.doesNotMatch(child.stderr, /UnhandledPromiseRejection|TypeError|node_modules/);
    }
});
