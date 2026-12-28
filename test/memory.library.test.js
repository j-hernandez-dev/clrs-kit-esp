import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { SemanticCallDiagnosticsService } from "../src/language/diagnostics/SemanticCallDiagnosticsService.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { SemanticTokenService } from "../src/language/intelligence/SemanticTokenService.js";
import { MemoryTypeName } from "../src/standard-library/LibraryNames.js";
import { compile, diagnose, main, MEM, run } from "./support/MemoryPrograms.js";

/** `clrs.lib.mem` desde un programa: lo que genera, lo que hace y lo que explica. */

// Ejecución -------------------------------------------------------------------------------

test("un bloque se reserva, se usa como un arreglo, crece y se libera", async () => {
    const { status, output, errors } = await run(MEM + `Llenar(datos, n)
    para i = 0 hasta n - 1
        datos[i] = i * i

` + main(
        "datos = Reservar(Entero32, 5)",
        "Llenar(datos, 5)",
        "datos = Redimensionar(datos, 8)",
        "datos[7] = datos[4] + 1",
        "escribir datos[4], datos[7], datos",
        "escribir Tamano(datos), Tamano(Real64), Alineacion(Entero16), Tamano(ReservarAlineado(Caracter, 3, 64))",
        "matriz = ReservarEnCero(Puntero, 2)",
        "matriz[1] = ReservarEnCero(Logico, 3)",
        "matriz[1][2] = VERDAD",
        "escribir matriz[0], matriz[1][0], matriz[1][2]",
        // Un arreglo normal puede contener bloques.
        "filas = [ReservarEnCero(Natural8), 7]",
        "filas[0][0] = 255",
        "escribir filas[0][0], filas[1], MemoriaEnUso(), PicoMemoria()",
        "escribir Reservar(Real64, 200000000) == NULO"
    ));

    assert.deepEqual(output, ["16 17 0x1000", "32 8 2 12", "NULO FALSO VERDAD", "255 7 64 64", "VERDAD"]);
    assert.equal(status, 0);
    assert.deepEqual(errors, [
        "⚠ Quedó memoria sin liberar: 5 bloques, 64 bytes.",
        "  Línea 9: 1 bloque, 32 bytes",
        "  Línea 12: 1 bloque, 12 bytes",
        "  Línea 13: 1 bloque, 16 bytes",
        "  Línea 14: 1 bloque, 3 bytes",
        "  Línea 17: 1 bloque, 1 byte",
        "  «Liberar» libera un bloque cuando ya no se necesita."
    ]);
});

test("el aviso agrupa por línea, nombra el archivo y no sale si no queda nada o si hubo un error", async () => {
    const files = { "/p/lib/util.clrs": `${MEM}Crear(n)\n    retornar Reservar(Entero32, n)\n` };
    const [linked, many, clean, failed] = await Promise.all([
        run(`incluir "./lib/util.clrs"\n${main("a = Crear(3)", "b = Crear(2)", "c = Reservar(Entero8)")}`, { files }),
        run(MEM + Array.from({ length: 12 }, (_, index) => `v${index} = Reservar(Entero8)`).join("\n")),
        run(MEM + main("p = Reservar(Entero32)", "leer p[0]", "escribir p[0] * 2", "Liberar(p)", "Liberar(NULO)"), { input: "21\n" }),
        run(MEM + main("p = Reservar(Entero32)", "p[0] = \"hola\""))
    ]);

    assert.deepEqual(linked.errors.slice(0, 3), [
        "⚠ Quedó memoria sin liberar: 3 bloques, 21 bytes.",
        "  Línea 3 de lib/util.clrs: 2 bloques, 20 bytes",
        "  Línea 5: 1 bloque, 1 byte"
    ]);
    assert.equal(many.errors.length, 13);
    assert.equal(many.errors[11], "  Y en 2 líneas más.");
    assert.deepEqual([clean.output.at(-1).replace(/^> /u, ""), clean.errors, clean.status], ["42", [], 0]);
    assert.equal(failed.status, 70);
    assert.doesNotMatch(failed.errors.join("\n"), /sin liberar/u);
});

test("cada error de memoria dice qué pasó y en qué línea", async () => {
    const files = { "/p/util.clrs": `${MEM}Crear(n)\n    retornar Reservar(Entero32, n)\n` };
    const cases = [
        [["p = Reservar(Entero32, 5)", "Liberar(p)", "q = Reservar(Entero32, 5)", "escribir p[0]"], "«p» apunta a un bloque que se liberó en la línea 4. Se había reservado en la línea 3.", 6],
        [["p = Reservar(Entero32)", "Liberar(p)", "Liberar(p)"], "Este bloque ya se liberó en la línea 4. Se había reservado en la línea 3.", 5],
        [["d = Reservar(Entero32, 5)", "d[5] = 1"], "El índice 5 está fuera del bloque «d», que tiene 5 elementos: del 0 al 4.", 4],
        [["m = Reservar(Puntero, 2)", "m[0] = Reservar(Entero8, 2)", "m[0][5] = 1"], "El índice 5 está fuera del bloque «m[0]», que tiene 2 elementos: del 0 al 1.", 5],
        [["m = ReservarEnCero(Puntero, 2)", "escribir m[1][0]"], "«m[1]» vale NULO y no apunta a nada. Antes hay que reservar un bloque, o crear un arreglo con «[]».", 4],
        [["d = Reservar(Real32, 2)", "escribir d[1]"], "«d[1]» no tiene ningún valor todavía. «ReservarEnCero» da un bloque lleno de ceros.", 4],
        [["d = Reservar(Natural8)", "", "d[0] = 3.5"], "«Natural8» guarda enteros de 0 a 255, y recibió 3.5. Para quitar los decimales usa «Piso».", 5],
        [["d = Reservar(Natural8)", "d[0] = d"], "«Natural8» guarda enteros de 0 a 255, y recibió un puntero.", 4],
        [["p = Reservar(Entero32)", "q = Redimensionar(p, 2)", "escribir p[0]"], "«p» apunta al bloque de antes de «Redimensionar», en la línea 4. Usa el puntero que devolvió esa llamada.", 5],
        [["d = Reservar(Entero32, F())"], "«Reservar» necesita una cantidad entera mayor que cero, y recibió NULO.", 3],
        [["d = ReservarAlineado(Entero32, 1, NULO)"], "La alineación debe ser una potencia de dos, como 16 o 64, y es NULO.", 3],
        [["escribir Tamano(5)"], "«Tamano» necesita un tipo o un puntero, y recibió un número.", 3],
        [["crear = Reservar", "escribir crear(5)"], "«Reservar» necesita un tipo, como Entero32, y recibió un número.", 4]
    ];
    const results = await Promise.all([
        ...cases.map(([lines]) => run(`${MEM}${main(...lines)}F()\n    x = 1\n`)),
        run(`incluir "./util.clrs"\n${main("d = Crear(3)", "Liberar(d)", "escribir d[1]")}`, { files }),
        run(`incluir "clrs.lib.std"\n${MEM}${main("escribir Longitud(Reservar(Entero32))")}`)
    ]);
    const expected = [
        ...cases.map(([, message, line]) => [message, line]),
        ["«d» apunta a un bloque que se liberó en la línea 4. Se había reservado en la línea 3 de util.clrs.", 5],
        ["«Longitud» necesita una cadena o un arreglo, y recibió un puntero. Un bloque no es un arreglo: se recorre con sus índices, " +
            "y cuántos elementos tiene se guarda en una variable.", 4]
    ];

    results.forEach(({ status, errors }, index) => {
        const [message, line] = expected[index];

        assert.equal(errors[1]?.trim(), message);
        assert.match(errors[2], new RegExp(`ínea ${line}(?:,|$)`, "u"), message);
        assert.equal(status, 70);
    });
});

// JavaScript generado -----------------------------------------------------------------------

test("un programa que no usa la biblioteca genera el mismo JavaScript, y uno que la usa es autónomo", () => {
    const body = main("A = [1, 2]", "escribir A[0]");

    // La línea en blanco mantiene las ubicaciones.
    assert.equal(compile(MEM + body), compile(`\n${body}`));
    assert.doesNotMatch(compile(body), /memory_|isMemoryPointer/u);

    const code = compile(MEM + main("Liberar(Reservar(Entero32))"));
    const names = [...code.matchAll(/^(?:function|const) (\w+)(?:\(| = memory)/gmu)].map(match => match[1]);

    // Sólo lo que se usa, y ninguna importación nueva.
    assert.deepEqual(names.filter(name => Object.values(MemoryTypeName).includes(name) || /^(?:Reservar|Redim|Tamano|Pico)/u.test(name)),
        ["Reservar", "Entero32"]);
    assert.deepEqual(code.match(/^import .*$/gmu), compile(body).match(/^import .*$/gmu));
    // Reservar no espera nada: la función que lo llama tampoco.
    assert.doesNotMatch(code, /await Reservar/u);
});

test("en el ejecutable, cada función también sabe en qué línea se la llamó", async () => {
    const source = `${MEM}Nodo
    clave: Entero32
    siguiente: Puntero
${main(
        "a = ReservarCompartido(Nodo)", "a.siguiente = ReservarCompartido(Nodo)", "a.siguiente.siguiente = Compartir(a)",
        "para i = 1 hasta 3", "    p = Reservar(Entero32, i)",
        "soltar = Liberar", "soltar(p)"
    )}`.replace("soltar(p)", "p = Reservar(Real64)\n    soltar(p)\n    escribir p");
    const [program, executable, failed] = await Promise.all([
        run(source), run(source, { isExecutable: true }), run(`${source}    escribir p[0]\n`, { isExecutable: true })
    ]);

    assert.deepEqual(executable, program);
    assert.deepEqual(executable.errors.filter(line => /Línea/u.test(line)), [
        "  Línea 10: 3 bloques, 24 bytes", "  Línea 6: 1 bloque, 16 bytes", "  Línea 7: 1 bloque, 16 bytes"
    ]);
    assert.equal(failed.errors[1].trim(), "«p» apunta a un bloque que se liberó en la línea 13. Se había reservado en la línea 12.");
});

// Editor --------------------------------------------------------------------------------------

test("un tipo sólo se escribe donde una función lo pide", () => {
    const messages = (...lines) => diagnose(MEM + main(...lines)).filter(({ phase }) => phase === "semantic")
        .map(({ code, message, location }) => [code, message, location.startLine, location.startColumn]);
    const misused = (name, line, column) => ["CLRS_TYPE_MISUSED",
        `«${name}» es un tipo, no un valor. Sólo se escribe donde una función lo pide, como en «Reservar(${name}, 10)».`, line, column];

    assert.deepEqual(messages("p = Reservar(Entero32, Tamano(Puntero))", "escribir Tamano(p)"), []);
    assert.deepEqual(messages("escribir Entero32"), [misused("Entero32", 3, 14)]);
    assert.deepEqual(messages("x = Reservar(Entero8, Real64)"), [misused("Real64", 3, 27)]);
    assert.deepEqual(messages("escribir Entero32[0], Logico(1)"), [misused("Entero32", 3, 14), misused("Logico", 3, 27)]);
    assert.deepEqual(messages("escribir Tamano((Entero32))"), [misused("Entero32", 3, 22)]);
    for (const [call, column] of [["Reservar(5, 3)", 18], ["Reservar(\"Entero32\")", 18]]) {
        assert.deepEqual(messages(`x = ${call}`), [["CLRS_TYPE_EXPECTED",
            "«Reservar» necesita un tipo en su primer argumento, como en «Reservar(Entero32, 10)».", 3, column]]);
    }
    assert.match(messages("escribir Alineacion(NULO)")[0][1], /como en «Alineacion\(Entero32\)»\.$/u);
});

test("sin incluir la biblioteca se ofrece agregarla, y una función propia la oculta con un aviso", () => {
    assert.deepEqual(diagnose(main("p = Reservar(Entero32)")).map(({ code, message }) => [code, message]), [
        ["CLRS_LIBRARY_NOT_INCLUDED", "La función «Reservar» es de «clrs.lib.mem». Para usarla, agrega «incluir \"clrs.lib.mem\"» al inicio del archivo."],
        ["CLRS_LIBRARY_NOT_INCLUDED", "El tipo «Entero32» es de «clrs.lib.mem». Para usarlo, agrega «incluir \"clrs.lib.mem\"» al inicio del archivo."]
    ]);
    // Los nombres siguen libres para quien no la usa.
    assert.deepEqual(diagnose(`Caracter(x)\n    retornar x\n${main("Reservar = 5", "escribir Caracter(Reservar)")}`), []);

    const snapshot = new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService(), analyzeCost: () => null
    }).analyzeDocument({
        uri: { toString: () => "file:///main.clrs" }, version: 1, languageId: "clrs-es",
        getText: () => `${MEM}Caracter(x)\n    retornar x\n${main("escribir Caracter(Tamano(Entero8))")}`
    });

    assert.deepEqual(new SemanticCallDiagnosticsService().diagnose(snapshot).map(({ message }) => message), [
        "La función «Caracter» oculta el tipo del mismo nombre de «clrs.lib.mem». " +
        "En este archivo y en los que lo incluyan, las llamadas a «Caracter» usan tu función."
    ]);
});

test("el editor sugiere tipos sólo donde van, los explica y los colorea", () => {
    const intelligence = new LanguageIntelligenceService();
    const suggest = marked => {
        const offset = marked.indexOf("|");
        const before = marked.slice(0, offset).split("\n");

        return intelligence.getCompletions({
            sourceCode: marked.replace("|", ""), snapshot: null,
            position: { line: before.length, column: before.at(-1).length + 1 }
        });
    };
    const labels = (marked, kind) => suggest(marked).filter(item => item.kind === kind).map(item => item.label);
    const types = Object.values(MemoryTypeName).sort((left, right) => left.localeCompare(right));

    assert.deepEqual(suggest(MEM + main("p = Reservar(|")).map(item => item.label), types);
    assert.deepEqual(labels(MEM + main("n = 1", "escribir Tamano(|"), "type"), types);
    assert.ok(labels(MEM + main("n = 1", "escribir Tamano(|"), "variable").includes("n"));
    assert.deepEqual(labels(MEM + main("p = Reservar(Entero32, |"), "type"), []);
    assert.deepEqual(labels(MEM + main("x = |"), "type"), []);
    // Sin la biblioteca, aceptar un tipo también la agrega.
    assert.equal(suggest(main("p = Reservar(|"))[0].includeEdit.newText, "incluir \"clrs.lib.mem\"\n\n");

    const sourceCode = MEM + main("p = Reservar(Entero32, 3)");
    const hover = column => intelligence.getHover({ sourceCode, snapshot: null, position: { line: 3, column } });

    assert.equal(hover(20).signature, "tipo Entero32");
    assert.match(hover(20).documentation, /4 bytes\.\n\nBiblioteca: `clrs\.lib\.mem`\.$/u);
    assert.equal(hover(10).signature, "Reservar(tipo, cantidad)");
    assert.match(hover(10).documentation, /^Reserva un bloque de memoria[^]*Devuelve: \*\*Puntero o NULO\*\*/u);
    assert.deepEqual(new SemanticTokenService().getDocumentTokens({ sourceCode }).map(({ name, type }) => [name, type]),
        [["Principal", "function"], ["p", "variable"], ["Reservar", "function"], ["Entero32", "type"]]);
});

// Documentación ---------------------------------------------------------------------------------

test("el ejemplo y los mensajes del README son los reales", async () => {
    const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const section = /\n<a id="biblioteca-memoria"><\/a>\n([^]*?)\n---\n/u.exec(readme)[1];
    const blocks = [...section.matchAll(/```(\S+)\n([^]*?)\n```/gu)].map(([, language, text]) => ({ language, text }));
    const [, example, pointers, list, methods, owned, borrowed, shared] = blocks.filter(({ language }) => language === "clrs-es").map(({ text }) => text);
    const outputs = blocks.filter(({ language }) => language === "text").map(({ text }) => text.split("\n"));
    const [output, misfit, swapped, keys, balance, released, shown, counted, stale, notice] = outputs;
    const [normal, swap, linked, account, owners, lent, several, leaked, used, wrong] = await Promise.all([
        run(example),
        run(pointers),
        run(list),
        run(methods),
        run(owned),
        run(borrowed),
        run(shared),
        run(example.replace("    Liberar(datos)\n", "")),
        run(`${example}\n    escribir datos[0]`.replace("Liberar(datos)\n    escribir \"Bytes en uso:\", MemoriaEnUso()", "Liberar(datos)")
            .replace("    escribir \"Bytes en uso:\", MemoriaEnUso()\n    Liberar", "    Liberar")),
        run(example.replace("150", "3.5"))
    ]);

    assert.deepEqual([normal.output, normal.errors], [output, []]);
    assert.deepEqual([swap.output, swap.errors], [swapped, []]);
    assert.deepEqual([linked.output, linked.errors], [keys, []]);
    assert.deepEqual([account.output, account.errors], [balance, []]);
    assert.deepEqual([owners.output, owners.errors], [released, []]);
    assert.deepEqual([lent.output, lent.errors], [shown, []]);
    assert.deepEqual([several.output, several.errors], [counted, []]);
    assert.deepEqual(leaked.errors, notice);
    assert.deepEqual([used.errors[1].trim(), wrong.errors[1].trim()], [stale[0].replace("7", "8"), misfit[0]]);

    // El último es uno de los de `memory.acceptance.test.js`, que ya lo ejecuta.
    const fixture = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");

    assert.equal(`${blocks.findLast(({ language }) => language === "clrs-es").text}\n`, fixture("memory/pila.clrs"));
    assert.deepEqual(outputs.at(-1), JSON.parse(fixture("memory-corpus.v1.json")).programs.find(({ id }) => id === "pila").output);
});
