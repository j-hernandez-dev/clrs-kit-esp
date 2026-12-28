import test from "node:test";
import assert from "node:assert/strict";

import { BreakpointExpressionCompiler } from "../extension/debug/BreakpointExpressionCompiler.js";
import { describeCall, listCallableFunctions } from "../frontend/src/editor/DiagramCallCatalog.js";
import { explainArguments } from "../src/standard-library/CallArguments.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { VALUE_RULES } from "../src/language/ValueRules.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { GUI_COMPONENTS } from "../src/standard-library/gui/GuiComponentCatalog.js";
import { CLRS_STANDARD_LIBRARY_CONTRACT_NAMES, getStandardLibraryHelp } from "../src/standard-library/index.js";
import { LibraryModule, libraryModuleOf } from "../src/standard-library/LibraryNames.js";
import { diagnose, MAIN, main, MEM, run } from "./support/MemoryPrograms.js";
import { compileProgram, runProgram } from "./support/ProgramRunner.js";

/** Cada llamada da a la función un argumento por parámetro, ni más ni menos. */

const STD = "incluir \"clrs.lib.std\"\n";
const TST = "incluir \"clrs.lib.tst\"\n";
const GUI = "incluir \"clrs.lib.gui\"\n";
const SUM = "Sumar(a, b)\n    retornar a + b\n";

const problems = source => diagnose(source).map(({ message }) => message);
/** Cada error de la regla, con lo que señala en el texto. */
const marked = source => diagnose(source).map(({ code, severity, location: { startLine, startColumn, endColumn } }) =>
    [code, severity, source.split("\n")[startLine - 1].slice(startColumn - 1, endColumn)]);

test("una llamada con argumentos de más o de menos es un error que dice cuáles", () => {
    const signature = "«Sumar(a, b)» recibe 2 argumentos";

    for (const [call, expected] of [
        ["Sumar(1, 2)", []],
        ["Sumar(1)", [`${signature}, y aquí hay 1. Falta «b».`]],
        ["Sumar()", [`${signature}, y aquí no hay ninguno. Faltan «a» y «b».`]],
        ["Sumar(1, 2, 3)", [`${signature}, y aquí hay 3. Sobra el último.`]],
        ["Sumar(1, 2, 3, 4)", [`${signature}, y aquí hay 4. Sobran los 2 últimos.`]],
        // Una dentro de otra, y dentro de un arreglo, un índice o una condición.
        ["Sumar(Sumar(1), 2)", [`${signature}, y aquí hay 1. Falta «b».`]],
        ["[Sumar(1), [Sumar()]]", [`${signature}, y aquí hay 1. Falta «b».`, `${signature}, y aquí no hay ninguno. Faltan «a» y «b».`]],
        ["no (Sumar(1) > 2)", [`${signature}, y aquí hay 1. Falta «b».`]],
        // Un arreglo es un solo argumento.
        ["Sumar([1, 2], 3)", []],
        ["Sumar([1, 2])", [`${signature}, y aquí hay 1. Falta «b».`]]
    ]) {
        assert.deepEqual(problems(`${SUM}escribir ${call}\n`), expected, call);
    }

    assert.deepEqual(problems(`Ver(datos[], n)\n    escribir datos[n]\nVer()\nCero()\n    escribir 0\nCero(1)\nCero(1, 2)\nTres(a, b, c)\n    escribir a, b, c\nTres()\n`), [
        "«Ver(datos[], n)» recibe 2 argumentos, y aquí no hay ninguno. Faltan «datos» y «n».",
        "«Cero()» no recibe argumentos, y aquí hay 1.", "«Cero()» no recibe argumentos, y aquí hay 2.",
        "«Tres(a, b, c)» recibe 3 argumentos, y aquí no hay ninguno. Faltan «a», «b» y «c»."
    ]);
});

test("se señalan los argumentos que sobran o, si faltan, la llamada", () => {
    assert.deepEqual(marked(`${SUM}x = Sumar(1, 2, "tres", [4]) + Sumar(1)\nSumar(5)`), [
        ["CLRS_ARGUMENT_COUNT", "error", "\"tres\", [4]"], ["CLRS_ARGUMENT_COUNT", "error", "Sumar(1)"], ["CLRS_ARGUMENT_COUNT", "error", "Sumar(5)"]
    ]);
});

test("la regla vale antes de declarar la función, dentro de otra y con una propia que se llama como una de la biblioteca", () => {
    assert.deepEqual(problems(`Principal()\n    escribir Sumar(1)\n${SUM}`), ["«Sumar(a, b)» recibe 2 argumentos, y aquí hay 1. Falta «b»."]);
    assert.deepEqual(problems("Fuera(n)\n    Dentro(x, z)\n        retornar x\n    retornar Dentro(n)\nescribir Fuera(1)\n"),
        ["«Dentro(x, z)» recibe 2 argumentos, y aquí hay 1. Falta «z»."]);
    assert.deepEqual(problems(`${STD}Longitud(a, b)\n    retornar a + b\nescribir Longitud(1, 2)\n`), []);
    assert.deepEqual(problems(`${STD}Longitud(a, b)\n    retornar a + b\nescribir Longitud([1])\n`), ["«Longitud(a, b)» recibe 2 argumentos, y aquí hay 1. Falta «b»."]);
    // De lo que ya tiene otro error no se dice nada más.
    assert.equal(problems("F(a)\n    retornar a\nF(a, b)\n    retornar b\nescribir F()\n").length, 1);
    assert.equal(problems("escribir Nada(1, 2)\n").length, 1);
    // Una función de JavaScript tiene sus propias reglas.
    assert.deepEqual(problems("escribir Number(\"5\", 1, 2), String()\n"), []);
});

test("con varios archivos, cada uno ve la firma de lo que incluye", () => {
    const files = { "/p/util.clrs": SUM, "/p/mala.clrs": `${SUM}Usar()\n    retornar Sumar(1)\n` };
    const messagesOf = source => new LanguageDiagnosticsService({ sourceResolver: new MemorySourceResolver(files) })
        .analyze(source, { sourcePath: MAIN }).diagnostics.map(({ message, location }) => [message, location.startLine]);

    assert.deepEqual(messagesOf("incluir \"./util.clrs\"\nescribir Sumar(1, 2)\n"), []);
    assert.deepEqual(messagesOf("incluir \"./util.clrs\"\nescribir Sumar(1)\n"), [["«Sumar(a, b)» recibe 2 argumentos, y aquí hay 1. Falta «b».", 2]]);

    const [[message, line], ...rest] = messagesOf("incluir \"./mala.clrs\"\nescribir Sumar(1, 2)\n");

    assert.deepEqual([rest, line], [[], 1]);
    assert.match(message, /«Sumar\(a, b\)» recibe 2 argumentos, y aquí hay 1/u);
});

test("cada función de las cuatro bibliotecas acepta los argumentos de su firma y ningún otro", () => {
    const include = Object.values(LibraryModule).map(name => `incluir "${name}"\n`).join("");
    const optional = [];

    for (const name of CLRS_STANDARD_LIBRARY_CONTRACT_NAMES) {
        const { parameters, minimum = parameters.length } = getStandardLibraryHelp(name);
        const countProblems = received => diagnose(`${include}x = 1\n${name}(${Array(received).fill("x").join(", ")})\n`)
            .filter(({ code }) => code === "CLRS_ARGUMENT_COUNT").length;

        assert.ok(libraryModuleOf(name) !== null, name);
        if (minimum < parameters.length) { optional.push(name); }
        for (let received = 0; received <= parameters.length + 1; received += 1) {
            assert.equal(countProblems(received), received >= minimum && received <= parameters.length ? 0 : 1, `${name} con ${received}`);
        }
    }

    // Sin la cantidad se reserva un elemento.
    assert.deepEqual(optional.sort(), ["Reservar", "ReservarCompartido", "ReservarConPropiedad", "ReservarEnCero"]);
    assert.deepEqual(problems(`${MEM}p = Reservar(Entero32, 3, 4)\n`), ["«Reservar(tipo, cantidad)» recibe 1 o 2 argumentos, y aquí hay 3. Sobra el último."]);
});

test("en un método cuenta la estructura a la que apunta", async () => {
    const shapes = `${MEM}Caja\n    v: Entero32\nTubo\n    v: Entero32\nCaja.Pon(a)\n    este.v = a\nTubo.Pon(a, b)\n    este.v = a + b\nCaja.Vaciar()\n    este.v = 0\n`;
    const both = "están «Caja.Pon(a)» y «Tubo.Pon(a, b)».";

    // Si ninguno los admite se sabe al escribir.
    assert.deepEqual(problems(shapes + main("c = Reservar(Caja)", "c.Pon(1, 2, 3)", "c.Pon()", "c.Vaciar(5)", "c.Vaciar()")), [
        `Ningún método «Pon» recibe 3 argumentos: ${both}`, `Ningún método «Pon» se llama sin argumentos: ${both}`, "«Caja.Vaciar()» no recibe argumentos, y aquí hay 1."
    ]);

    const results = await Promise.all([
        ["c = Reservar(Caja)", "c.Pon(5)", "t = Reservar(Tubo)", "t.Pon(1, 2)", "escribir c.v, t.v", "Liberar(c)", "Liberar(t)"],
        ["c = Reservar(Caja)", "c.Pon(1, 2)"], ["t = Reservar(Tubo)", "t.Pon(1)"]
    ].map(lines => run(shapes + main(...lines))));

    assert.deepEqual(results.map(({ output }) => output), [["5 3"], [], []]);
    assert.deepEqual(results.slice(1).map(({ status, errors }) => [status, errors[1].trim()]),
        [[70, "«Caja.Pon» recibe 1 argumento, y aquí hay 2."], [70, "«Tubo.Pon» recibe 2 argumentos, y aquí hay 1."]]);
});

test("lo que contiene una variable se comprueba al llamarla", async () => {
    const functions = `${STD}Cero()\n    retornar "cero"\nUno(a)\n    retornar "uno"\nDos(a, b)\n    retornar "dos"\nLlamar(f)\n    retornar f(1)\n`;
    const stops = [
        ["f = Cero", "escribir f(1)", "«f» contiene «Cero». «Cero» no recibe argumentos, y aquí hay 1."],
        ["f = Dos", "escribir f()", "«f» contiene «Dos». «Dos» recibe 2 argumentos, y aquí no hay ninguno."],
        ["x = 0", "escribir Llamar(Dos)", "«f» contiene «Dos». «Dos» recibe 2 argumentos, y aquí hay 1."],
        ["x = 0", "escribir Llamar(Maximo)", "«f» contiene «Maximo». «Maximo» recibe 2 argumentos, y aquí hay 1."],
        ["Uno2 = Uno", "Uno2(1, 2)", "«Uno2» contiene «Uno». «Uno» recibe 1 argumento, y aquí hay 2."],
        ["x = 0", "escribir Llamar(5)", "«f» no es una función, así que no se puede llamar."]
    ];
    const results = await Promise.all([
        runProgram(`${functions}f = Cero\nescribir f()\nf = Dos\nescribir f(1, 2), Llamar(Uno), Llamar(Absoluto), Llamar(ACadena)\ng = Number\nescribir g("7", 8, 9)\n`),
        ...stops.map(([before, call]) => runProgram(`${functions}${before}\n${call}\n`))
    ]);

    assert.deepEqual([results[0].lines, results[0].error], [["cero", "dos uno 1 1", "7"], ""]);
    assert.deepEqual(results.slice(1).map(({ status, error }) => [status, error.split("\n")[2].trim()]), stops.map(([, , message]) => [70, message]));
});

test("un nombre que siempre es la misma función se llama sin comprobar nada al ejecutar", () => {
    const code = source => compileProgram(source).split("// PROGRAMA").at(-1);

    assert.doesNotMatch(code(`${SUM}escribir Sumar(1, 2)\n`), /called_clrs\(\$/u);
    assert.match(code(`${SUM}f = Sumar\nescribir f(1, 2)\n`), /called_clrs\(\$/u);
});

test("«AfirmarError» necesita los argumentos de la función que prueba: si no, el error sería de la prueba", async () => {
    const withdraw = `${TST}${STD}Retirar(cuenta, monto)\n    si monto > cuenta\n        LanzarError("No alcanza")\n    retornar cuenta - monto\n`;

    assert.deepEqual(problems(`${withdraw}AfirmarError(Retirar, [1, 5])\nAfirmarError(Retirar, [1])\nAfirmarError(Longitud, ([]))\nAfirmarError(Retirar, [1, 2, 3])\nAfirmarError(Retirar)\n`), [
        "«Retirar(cuenta, monto)» recibe 2 argumentos, y en el arreglo hay 1. Falta «monto».",
        "«Longitud(estructura)» recibe 1 argumento, y en el arreglo no hay ninguno. Falta «estructura».",
        "«Retirar(cuenta, monto)» recibe 2 argumentos, y en el arreglo hay 3. Sobra el último.",
        "«AfirmarError(funcion, argumentos)» recibe 2 argumentos, y aquí hay 1. Falta «argumentos»."
    ]);

    const [passes, stops, library] = await Promise.all([
        "d = [1, 5]\nescribir AfirmarError(Retirar, d), AfirmarError(Longitud, [5])", "d = [1]\nAfirmarError(Retirar, d)", "d = []\nAfirmarError(Longitud, d)"
    ].map(lines => runProgram(`${withdraw}${lines}\n`)));

    assert.deepEqual([passes.lines, passes.error], [["No alcanza «Longitud» necesita una cadena o un arreglo, y recibió un número."], ""]);
    assert.match(stops.error, /«Retirar» recibe 2 argumentos, y en el arreglo hay 1\.\n {2}Línea 8/u);
    assert.match(library.error, /«Longitud» recibe 1 argumento, y en el arreglo no hay ninguno\./u);
});

test("la función de un evento puede declarar menos parámetros de los que da, pero no más", () => {
    const connect = (parameters, event) => problems(`${GUI}Responder(${parameters})\n    escribir 1\nConectar("c", ${event}, Responder)\n`);

    for (const parameters of ["", "id", "id, texto"]) { assert.deepEqual(connect(parameters, "\"cambio\""), []); }
    assert.deepEqual(connect("id, texto, otro", "\"cambio\""), ["«Responder» tiene 3 parámetros, y el evento «cambio» sólo da 2 valores: id, texto."]);
    assert.deepEqual(connect("id, x", "\"clic\""), ["«Responder» tiene 2 parámetros, y el evento «clic» sólo da 1 valor: id."]);
    // Según el componente da dos o tres: aquí sólo se sabe que cuatro son demasiados.
    assert.deepEqual(connect("id, indice, valor", "\"seleccion_cambiada\""), []);
    assert.deepEqual(connect("a, b, c, d", "\"seleccion_cambiada\""), ["«Responder» tiene 4 parámetros, y el evento «seleccion_cambiada» sólo da 3 valores."]);
    // Un evento que no existe, o que se calcula, se revisa al conectarlo.
    assert.deepEqual([...connect("a, b, c, d", "\"nada\""), ...connect("a, b, c, d", "\"cl\" + \"ic\"")], []);

    for (const component of Object.values(GUI_COMPONENTS)) {
        for (const { name, parameters } of Object.values(component.events)) {
            assert.deepEqual(connect(parameters.map((_, index) => `p${index}`).join(", "), `"${name}"`), [], `${component.type}.${name}`);
        }
    }
});

test("«Principal» se llama sola, así que no tiene parámetros", () => {
    assert.deepEqual(marked("Principal(n)\n    escribir n\n"), [["CLRS_ARGUMENT_COUNT", "error", "n"]]);
    assert.deepEqual(problems("Principal()\n    escribir 1\n"), []);
});

test("las condiciones del depurador y el formulario del diagrama dicen lo mismo", () => {
    const compiler = new BreakpointExpressionCompiler();
    const functions = listCallableFunctions({ functions: [{ name: "Sumar", parameters: ["a", "b"], file: null }], libraries: ["clrs.lib.std", "clrs.lib.mem"] });

    assert.equal(compiler.compileBreakpoint({ condition: "Longitud(A) > 2" }).ok, true);
    assert.deepEqual(compiler.compileBreakpoint({ condition: "Longitud(A, 1) > 2" }),
        { ok: false, error: "La condición no se puede evaluar. «Longitud(estructura)» recibe 1 argumento, y aquí hay 2. Sobra el último." });
    assert.match(compiler.compileBreakpoint({ logMessage: "{Maximo(a)}" }).error, /«Maximo\(a, b\)» recibe 2 argumentos, y aquí hay 1\. Falta «b»\.$/u);

    assert.deepEqual(describeCall(functions, "Sumar", "1"), { kind: "warning", message: problems(`${SUM}Sumar(1)\n`)[0] });
    assert.deepEqual(["Entero32", "Entero32, 5", "Entero32, 5, 6", ""].map(values => describeCall(functions, "Reservar", values).kind), ["info", "info", "warning", "warning"]);
});

test("el mensaje cuenta bien en todos los casos", () => {
    const names = ["a", "b", "c", "d"];

    for (let count = 0; count <= 4; count += 1) {
        for (let minimum = 0; minimum <= count; minimum += 1) {
            for (let received = 0; received <= 6; received += 1) {
                const message = explainArguments({ name: "F", parameters: names.slice(0, count), minimum }, received);

                assert.equal(message === null, received >= minimum && received <= count);
                if (message === null) { continue; }

                const missing = names.slice(received, minimum);
                // El programa, que no puede importar nada, dice lo mismo sin los nombres.
                const atRuntime = VALUE_RULES.explainArguments("F", count, received, { minimum });

                assert.ok(message.replace(/^«F\([^)]*\)»/u, "«F»").startsWith(atRuntime), atRuntime);

                assert.equal((message.match(/«[a-d]»/gu) ?? []).join(), missing.map(name => `«${name}»`).join());
                assert.equal(/Sobra/u.test(message), received > count && count > 0);
                assert.match(message, received === 0 ? /no hay ninguno/u : new RegExp(`aquí hay ${received}\\.`, "u"));
            }
        }
    }
});
