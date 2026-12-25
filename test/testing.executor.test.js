import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

import { GuiRuntimePreparation } from "../src/compiler/gui/GuiRuntimePreparation.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { runTestSession } from "../src/runtime/testing/TestSession.js";
import { createTestingValues } from "../src/runtime/testing/TestingValues.js";
import { TestExecutor, TestSessionProcess } from "../src/testing/index.js";

/**
 * El ejecutor de las pruebas, con procesos reales: cada caso empieza de cero y
 * un ciclo infinito, una caída o un error no se llevan a los demás.
 */

const TEST_PATH = "/p/orden.prueba.clrs";
const TST = "incluir \"clrs.lib.tst\"\n";
const STD = "incluir \"clrs.lib.std\"\n";
const GUI = "incluir \"clrs.lib.gui\"\n";
const PASSING = "ProbarUltima()\n    AfirmarIgual(1, 1)\n";
// Con la suite en paralelo, un paso normal puede tardar mucho más que solo.
const LOOP_LIMITS = Object.freeze({ stepMs: 2500 });
/** GTK es un doble; lo demás, real. */
const GUI_RUNTIME = new GuiRuntimePreparation({ dependencyManager: { async ensure() {
    return {
        entryUrl: new URL("./fixtures/gui/binding-testing-stub.mjs", import.meta.url).href,
        nodeExecutable: process.execPath, version: "4.1.1", gtkVersion: "4.10"
    };
} } });

function createProgram(source, files = {}) {
    const service = new CompilationService({ sourceResolver: new MemorySourceResolver(files) });
    const { ast, linked, sources, semanticModel } = service.prepareSource(source, TEST_PATH);

    return {
        generator: service.generator,
        program: {
            ast, sources, sourceCode: source, sourcePath: TEST_PATH,
            rootAST: linked?.root.frontend.ast ?? ast,
            semanticModel: semanticModel ?? service.languageAnalysis.analyzeAST(ast)
        }
    };
}

/** Ejecuta un archivo de pruebas y cuenta los procesos que hicieron falta. */
async function run(source, { files, session = {}, sessionProcess = new TestSessionProcess(session), runtimePreparation, now, ...request } = {}) {
    const { generator, program } = createProgram(source, files);
    const requests = [];
    const counted = {
        limits: sessionProcess.limits,
        run(value) { requests.push(value); return sessionProcess.run(value); }
    };
    const outcome = await new TestExecutor({ generator, sessionProcess: counted, runtimePreparation, now }).execute({ program, ...request });

    return { ...outcome, requests };
}

const label = ({ title, caseName }) => caseName == null ? title : `${title} · ${caseName}`;
const statuses = ({ results }) => results.map(result => `${label(result)}: ${result.status}`);
const messages = ({ results }) => results.map(({ message }) => message);
const place = ({ location }) => `${location.sourcePath}:${location.startLine}:${location.startColumn}`;

// Resultados -------------------------------------------------------------------------------

test("cada prueba empieza de cero y termina con uno de los resultados", async () => {
    const started = [];
    const streamed = [];
    const outcome = await run([
        `${TST}incluir "./cuenta.clrs"`, "datos = [3, 1]", "escribir \"al cargar\"", "",
        "ProbarPrimero()", "    datos[0] = 9", "    AfirmarIgual(9, datos[0])",
        "ProbarSegundo()", "    AfirmarIgual(3, datos[0])", "    AfirmarIgual([], ObtenerSalida())",
        "ProbarFalla()", "    escribir \"antes\"", "    AfirmarIgual(1, Restar(5, 3))",
        "ProbarError()", "    Restar(1, 2)",
        "ProbarOmitida()", "    OmitirPrueba(\"falta decidir\")",
        "ProbarPrograma()", "    PrepararEntrada([\"Ana\"])", "    Principal()", "    AfirmarIgual([\"Hola, Ana\"], ObtenerSalida())",
        "ProbarSinDatos()", "    Principal()",
        "Auxiliar()", "    FallarPrueba(\"no es una prueba\")"
    ].join("\n"), {
        files: { "/p/cuenta.clrs": `${STD}Restar(a, b)\n    si b > a\n        LanzarError("Saldo insuficiente")\n    retornar a - b\n` +
            "Principal()\n    nombre = \"\"\n    leer nombre\n    escribir \"Hola,\", nombre\n" },
        onStart: item => started.push(item.name),
        onResult: result => streamed.push(result)
    });

    assert.deepEqual(statuses(outcome), [
        "Primero: passed", "Segundo: passed", "Falla: failed", "Error: errored", "Omitida: skipped", "Programa: passed", "Sin datos: errored"
    ]);
    const [, , failed, errored, skipped, program, unread] = outcome.results;

    assert.deepEqual([failed.message, failed.output, place(failed)],
        ["Se esperaba  1\nSe obtuvo    2", "antes", "/p/orden.prueba.clrs:14:5"]);
    assert.deepEqual([errored.message, place(errored)], ["Saldo insuficiente", "/p/cuenta.clrs:4:9"]);
    assert.deepEqual([skipped.message, place(skipped)], ["falta decidir", "/p/orden.prueba.clrs:18:5"]);
    assert.deepEqual([program.message, program.location, program.output], [null, null, "Hola, Ana"]);
    // `Principal` no se ejecuta sola, y `leer` nunca espera.
    assert.match(unread.message, /pidió un dato con «leer»/u);

    assert.deepEqual(streamed, outcome.results);
    assert.deepEqual(started, outcome.results.map(result => result.name));
    assert.equal(outcome.isCancelled, false);
    assert.equal(outcome.requests.length, 1);
    assert.ok(outcome.results.every(result => result.durationMs >= 0 && Object.isFrozen(result)));
});

test("cada fila es un caso independiente, con el nombre de su primer valor", async () => {
    const outcome = await run([
        TST + "comun = [2, 1]",
        "CasosOrden()", "    escribir \"casos\"",
        "    retornar [[\"igual\", comun], [\"igual\", comun], [7, [2, 1]], [\"\", [2, 1]], [\"corta\"], 5, [\"mal\", [0]]]",
        "ProbarOrden(caso, A)", "    AfirmarIgual(2, A[0])", "    A[0] = 99", "    AfirmarIgual([], ObtenerSalida())"
    ].join("\n"));

    assert.deepEqual(statuses(outcome), [
        "Orden · igual: passed", "Orden · igual (2): passed", "Orden · 7: passed", "Orden · posición 3: passed",
        "Orden · corta: errored", "Orden · posición 5: errored", "Orden · mal: failed"
    ]);
    assert.deepEqual(outcome.results.map(result => result.caseIndex), [0, 1, 2, 3, 4, 5, 6]);
    assert.equal(outcome.results[4].message,
        "«ProbarOrden» recibe 2 valores, y la fila de la posición 4 de «CasosOrden» tiene 1: [\"corta\"].");
    assert.match(outcome.results[5].message, /La posición 5 de «CasosOrden» debe ser una fila .* y es un número/u);
});

test("sin casos que usar, la prueba dice por qué y las demás continúan", async () => {
    const outcome = await run([
        `${TST}${STD}CasosError()`, "    LanzarError(\"sin red\")", "ProbarError(a)", "    AfirmarIgual(1, a)",
        "CasosNumero()", "    retornar 5", "ProbarNumero(a)", "    AfirmarIgual(1, a)",
        "CasosVacios()", "    retornar []", "ProbarVacios(a)", "    AfirmarIgual(1, a)",
        "ProbarFaltan(a)", "    AfirmarIgual(1, a)", PASSING
    ].join("\n"));

    assert.deepEqual(statuses(outcome), ["Error: errored", "Numero: errored", "Vacios: errored", "Faltan: errored", "Ultima: passed"]);
    assert.deepEqual(messages(outcome).slice(0, 4), [
        "«CasosError» no pudo dar los casos. sin red",
        "«CasosNumero» debe retornar un arreglo con una fila por cada caso, y retornó un número.",
        "«CasosVacios» no retornó ningún caso para «ProbarVacios».",
        "«ProbarFaltan» tiene parámetros, y falta la función «CasosFaltan» que retorna sus casos."
    ]);
});

test("se pueden elegir pruebas y casos", async () => {
    const source = `${TST}CasosX()\n    retornar [["a"], ["b"], ["c"]]\nProbarX(n)\n    AfirmarDistinto("b", n)\n${PASSING}`;
    const chosen = selection => run(source, { selection }).then(statuses);

    assert.deepEqual(await chosen([{ name: "ProbarUltima" }, { name: "ProbarX", cases: [2, 1] }, { name: "ProbarOtra" }]),
        ["X · b: failed", "X · c: passed", "Ultima: passed"]);
    assert.deepEqual(await chosen([{ name: "ProbarX" }]), ["X · a: passed", "X · b: failed", "X · c: passed"]);
    // Un caso que ya no existe no se confunde con otro.
    assert.deepEqual(messages(await run(source, { selection: [{ name: "ProbarX", cases: [7] }] })),
        ["«CasosX» ya no retorna este caso: ahora son 3."]);

    const none = await run(source, { selection: [] });
    assert.deepEqual([none.results, none.requests], [[], []]);
});

test("los valores al azar se repiten y las rutas parten de la carpeta indicada", async () => {
    const outcome = await run(`${TST}${STD}ProbarA()\n    escribir Aleatorio(0, 1)\nProbarB()\n    escribir Aleatorio(0, 1)\n` +
        "ProbarRuta()\n    AfirmarVerdadero(ExisteArchivo(\"package.json\"))\n", { workingDirectory: process.cwd() });

    assert.deepEqual(statuses(outcome), ["A: passed", "B: passed", "Ruta: passed"]);
    assert.equal(outcome.results[0].output, outcome.results[1].output);
    assert.match(outcome.results[0].output, /^0\.\d+$/u);
});

// Lo que detiene el proceso -----------------------------------------------------------------

test("un ciclo que no termina sólo pierde su caso", async () => {
    const loop = "    mientras VERDAD\n        x = 1\n";
    const [cases, data, load] = await Promise.all([
        run(`${TST}CasosX()\n    retornar [["a"], ["ciclo"], ["b"]]\nProbarX(n)\n    si n == "ciclo"\n        mientras VERDAD\n            x = 1\n` +
            `    AfirmarVerdadero(VERDAD)\n${PASSING}`, { session: { limits: LOOP_LIMITS } }),
        run(`${TST}CasosX()\n${loop}ProbarX(n)\n    AfirmarIgual(1, n)\n${PASSING}`, { session: { limits: LOOP_LIMITS } }),
        run(`${TST}x = 0\nmientras VERDAD\n    x = 1\nProbarX()\n    AfirmarIgual(1, 1)\n${PASSING}`, { session: { limits: LOOP_LIMITS } })
    ]);

    assert.deepEqual(statuses(cases), ["X · a: passed", "X · ciclo: timed-out", "X · b: passed", "Ultima: passed"]);
    assert.equal(cases.results[1].message, "La prueba superó 2.5 segundos y se detuvo. Revisa si hay un ciclo que no termina.");
    assert.equal(place(cases.results[1]), "/p/orden.prueba.clrs:4:1");
    assert.equal(cases.requests.length, 2);

    assert.deepEqual(statuses(data), ["X: timed-out", "Ultima: passed"]);
    assert.match(data.results[0].message, /^«CasosX», que da los casos, superó 2\.5 segundos/u);

    // Sin poder cargar el programa no tiene sentido insistir con cada prueba.
    assert.deepEqual(statuses(load), ["X: timed-out", "Ultima: timed-out"]);
    assert.match(load.results[0].message, /^El código escrito fuera de las funciones/u);
    assert.equal(load.requests.length, 1);
});

test("una prueba que agota la memoria o escribe sin parar no detiene las demás", async () => {
    const outcome = await run([
        `${TST}ProbarMemoria()`, "    A = [0]", "    i = 0", "    mientras VERDAD", "        A[i] = [i, i, i, i, i, i]", "        i = i + 1",
        "ProbarTexto()", "    mientras VERDAD", "        escribir \"una línea que se repite\"", PASSING
    ].join("\n"), {
        session: {
            limits: { stepMs: 60000 },
            spawn: (command, args, options) => spawn(command, ["--max-old-space-size=40", ...args], options)
        }
    });

    assert.deepEqual(statuses(outcome), ["Memoria: errored", "Texto: errored", "Ultima: passed"]);
    assert.match(outcome.results[0].message, /agotó la memoria/u);
    assert.match(outcome.results[1].message, /más de un millón de caracteres/u);
    assert.ok(outcome.results[1].output.length <= 65537);
    assert.equal(outcome.requests.length, 2);
});

test("una recursión que no termina sólo pierde su caso, y el mensaje la explica", async () => {
    const outcome = await run(`${TST}SinFin(n)\n    retornar SinFin(n + 1)\nProbarSinFin()\n    SinFin(1)\n${PASSING}`);

    assert.deepEqual(statuses(outcome), ["Sin fin: errored", "Ultima: passed"]);
    assert.match(outcome.results[0].message, /se llamó a sí misma demasiadas veces.*recursión/u);
    assert.equal(outcome.requests.length, 1);
});

test("una afirmación que falla al cargar o al dar los casos conserva sus líneas", async () => {
    const [loading, giving] = await Promise.all([
        run(`${TST}AfirmarIgual(1, 2)\n${PASSING}`),
        run(`${TST}ProbarX(a)\n    AfirmarIgual(1, a)\nCasosX()\n    AfirmarIgual(1, 2)\n    retornar [[1]]\n`)
    ]);

    assert.deepEqual(messages(loading), ["No se pudo cargar el programa.\nSe esperaba  1\nSe obtuvo    2"]);
    assert.deepEqual(messages(giving), ["«CasosX» no pudo dar los casos.\nSe esperaba  1\nSe obtuvo    2"]);
});

test("un error al cargar el programa vale para todas sus pruebas", async () => {
    const failed = await run(`${TST}${STD}LanzarError("faltan datos")\nProbarX()\n    AfirmarIgual(1, 1)\n${PASSING}`);

    assert.deepEqual(statuses(failed), ["X: errored", "Ultima: errored"]);
    assert.deepEqual([failed.results[0].message, place(failed.results[0])],
        ["No se pudo cargar el programa. faltan datos", "/p/orden.prueba.clrs:3:1"]);

    // La entrada que se prepara fuera de las funciones sirve a todas.
    const prepared = await run(`${TST}PrepararEntrada([7])\nProbarX()\n    n = 0\n    leer n\n    AfirmarIgual(7, n)\nProbarY()\n    n = 0\n    leer n\n    AfirmarIgual(7, n)\n`);
    assert.deepEqual(statuses(prepared), ["X: passed", "Y: passed"]);
});

test("si el proceso no se puede abrir, cada prueba lo dice una vez", async () => {
    const outcome = await run(`${TST}ProbarX()\n    AfirmarIgual(1, 1)\n${PASSING}`, { session: { command: "clrs-no-existe" } });

    assert.deepEqual(messages(outcome), Array(2).fill("No fue posible iniciar el proceso de las pruebas. Comprueba que Node.js esté instalado."));
    assert.equal(outcome.requests.length, 1);
});

test("cancelar conserva los resultados que ya había y limpia los archivos", async () => {
    const controller = new AbortController();
    const directories = [];
    const outcome = await run(`${TST}${PASSING}ProbarCiclo()\n    mientras VERDAD\n        x = 1\nProbarOtra()\n    AfirmarIgual(1, 1)\n`, {
        signal: controller.signal,
        onStart: ({ name }) => { if (name === "ProbarCiclo") { controller.abort(); } },
        session: { spawn: (command, args, options) => { directories.push(options.cwd); return spawn(command, args, options); } }
    });

    assert.deepEqual([outcome.isCancelled, statuses(outcome)], [true, ["Ultima: passed"]]);
    assert.equal(directories.length, 1);
    assert.equal(existsSync(directories[0]), false);

    const early = await run(TST + PASSING, { signal: AbortSignal.abort() });
    assert.deepEqual([early.isCancelled, early.results, early.requests], [true, [], []]);
});

test("un archivo tiene un tiempo máximo, y el consumidor puede fallar", async () => {
    let time = 0;
    const slow = await run(`${TST}ProbarX()\n    AfirmarIgual(1, 1)\n${PASSING}`, {
        now: () => time,
        sessionProcess: { async run({ onMessage }) {
            onMessage({ type: "run", test: 0, position: 0, total: 1, caseIndex: null, caseName: null });
            time += 400000;
            return { status: "timed-out", errorOutput: "", limitMs: 5000 };
        } }
    });

    assert.deepEqual(statuses(slow), ["X: timed-out", "Ultima: errored"]);

    // El proceso tampoco empieza otro caso cuando se acaba el tiempo.
    const sent = [];
    await runTestSession({
        values: createTestingValues(), now: () => time, send: message => sent.push(message.type),
        plan: { isSingle: false, limitMs: 1000, tests: [{ name: "ProbarX", casesFunction: "CasosX", parameterCount: 1, cases: null, position: 0 }] },
        loadProgram: runTest => runTest({
            functions: { CasosX: () => [["a"], ["b"]], ProbarX: () => { time += 2000; } },
            testing: { startTest() {}, getOutput: () => [] }, settle: async () => {}, describeFailure: error => { throw error; }
        })
    });
    assert.deepEqual(sent, ["load", "cases", "run", "result", "end"]);
    assert.equal(slow.results[1].message, "No se ejecutó: las pruebas de este archivo superaron 5 minutos.");
    await assert.rejects(run(TST + PASSING, { onResult() { throw new Error("consumidor"); } }), /consumidor/u);
});

// Interfaz gráfica --------------------------------------------------------------------------

test("una alerta que no espera respuesta tampoco detiene la prueba", async () => {
    const outcome = await run([
        `${TST}${GUI}Avisar()`, "    Ventana(\"v\", \"Prueba\")", "    Mostrar(\"v\")", "    DialogoAlerta(\"a\", \"Guardado\")", "    MostrarAlerta(\"a\", \"v\")",
        "    CampoEntrada(\"e\")", "    Conectar(\"e\", \"cambio\", AlCambiar)", "    Establecer(\"e\", \"texto\", \"hola\")",
        "AlCambiar(id, texto)", "    escribir texto",
        // La alerta sigue abierta, y las respuestas a los eventos sí se esperan.
        "ProbarAviso()", "    Avisar()", "    AfirmarIgual([\"hola\"], ObtenerSalida())"
    ].join("\n"), { runtimePreparation: GUI_RUNTIME, session: { limits: { stepMs: 30000 } } });

    assert.deepEqual([statuses(outcome), messages(outcome)], [["Aviso: passed"], [null]]);
});

test("cargar un programa gráfico tiene más tiempo, y el mensaje dice cuánto fue", async () => {
    const outcome = await run(`${TST}${GUI}mientras VERDAD\n    x = 1\nProbarNada()\n    AfirmarIgual(1, 1)\nNunca()\n    Ventana("v", "x")\n`,
        { runtimePreparation: GUI_RUNTIME, session: { limits: { stepMs: 500, startMs: 3000 } } });

    assert.deepEqual(statuses(outcome), ["Nada: timed-out"]);
    assert.match(outcome.results[0].message, /se ejecuta al cargar el archivo, superó 3 segundos y se detuvo/u);
});

test("un programa gráfico usa un proceso por caso y termina aunque deje ventanas abiertas", async () => {
    const source = [
        `${TST}${GUI}Abrir()`, "    Ventana(\"v\", \"Prueba\")", "    CampoEntrada(\"e\")", "    Conectar(\"e\", \"cambio\", AlCambiar)", "    Mostrar(\"v\")",
        "    Etiqueta(\"t\", \"\")",
        "AlCambiar(id, texto)", "    si texto == \"mal\"", "        AfirmarIgual(\"bien\", texto)", "    Establecer(\"t\", \"texto\", texto)", "    escribir \"cambió\", texto",
        "ProbarCampo()", "    Abrir()", "    Establecer(\"e\", \"texto\", \"hola\")", "    AfirmarIgual([\"cambió hola\"], ObtenerSalida())",
        "    AfirmarIgual(\"hola\", Obtener(\"t\", \"texto\"))",
        // El fallo de una respuesta es de la prueba que la provocó.
        "ProbarRespuesta()", "    Abrir()", "    Establecer(\"e\", \"texto\", \"mal\")",
        "ProbarRepetida()", "    Abrir()", "    AfirmarContiene(\"Ya existe\", AfirmarError(Abrir, []))",
        "CasosTitulo()", "    retornar [[\"bien\", \"uno\"], [\"mal\", \"dos\"]]",
        "ProbarTitulo(caso, titulo)", "    Ventana(\"w\", titulo)", "    AfirmarIgual(\"uno\", Obtener(\"w\", \"titulo\"))"
    ].join("\n");
    const outcome = await run(source, { runtimePreparation: GUI_RUNTIME, session: { limits: { stepMs: 30000 } } });

    assert.deepEqual(statuses(outcome), ["Campo: passed", "Respuesta: failed", "Repetida: passed", "Titulo · bien: passed", "Titulo · mal: failed"]);
    assert.equal(place(outcome.results[1]), "/p/orden.prueba.clrs:11:9");
    assert.equal(outcome.requests.length, 5);
    assert.ok(outcome.requests.every(request => request.gui && request.nodeExecutable === process.execPath));

    const unprepared = await run(source);
    assert.ok(unprepared.results.length === 4 && unprepared.results.every(({ message }) => /todavía no está preparado/u.test(message)));
    assert.deepEqual(unprepared.requests, []);
});
