import test from "node:test";
import assert from "node:assert/strict";

import { breakProgram, RANDOM_FAMILIES } from "../scripts/sdk/RandomCases.mjs";
import { computeReferences, fingerprint, readCases, writeCase } from "../scripts/sdk/ReferenceCases.mjs";
import { analyzeReference } from "../scripts/sdk/ReferenceResults.mjs";
import { findDifference } from "../scripts/sdk/ResultComparison.mjs";
import { createRandom } from "./support/RandomPrograms.js";

// Los resultados de la 3.0.0 que debe igualar el SDK. Aquí se vuelve a calcular una parte: todos, con
// `node scripts/sdk/update-references.mjs --check`.
const ANALYZED_ONE_IN = 8;
const RUN_CASES = 24;

const cases = await readCases();

test("cada caso guardado tiene su propio nombre y no lleva rutas del equipo donde se creó", () => {
    const ids = cases.map(({ program }) => program.id);

    assert.ok(cases.length > 0);
    assert.equal(new Set(ids).size, ids.length);
    for (const { group, line, program } of cases) {
        assert.ok(program.id.startsWith(`${group}/`), program.id);
        assert.doesNotMatch(line, /[A-Z]:[\\/]+Users|AppData|\/home\/|file:\/\//u, program.id);
        assert.ok(Object.values(program.files).every(text => text.isWellFormed()), program.id);
    }
});

test("el analizador sigue dando el árbol y los errores guardados", () => {
    for (const { line, program } of cases.filter((_, index) => index % ANALYZED_ONE_IN === 0)) {
        const { tree, errors } = analyzeReference(program);

        assert.equal(tree == null ? null : fingerprint(tree), program.tree, `${program.id}: árbol`);
        assert.ok(line.includes(`,"errors":${errors}`), `${program.id}: errores`);
    }
});

test("ejecutar un programa sigue dando el resultado guardado", async () => {
    const executed = cases.filter(({ program }) => program.run != null);
    const every = Math.ceil(executed.length / RUN_CASES);
    const chosen = executed.filter((_, index) => index % every === 0);
    const references = await computeReferences(chosen.map(({ program }) => program));

    assert.deepEqual(chosen.map(({ group, program }, index) => writeCase(group, program, references[index])), chosen.map(({ line }) => line));
});

test("la huella es FNV-1a de 64 bits", () => {
    // Valores publicados. `sdk/pruebas` comprueba los mismos.
    assert.equal(fingerprint(""), "cbf29ce484222325");
    assert.equal(fingerprint("a"), "af63dc4c8601ec8c");
    assert.equal(fingerprint("foobar"), "85944171f73967e8");
});

test("un programa sin resultado de ejecución lo dice", async () => {
    const [failed, windowed, endless, correct, tested] = await computeReferences([
        { files: { "/p/a.clrs": "x = " } },
        { files: { "/p/a.clrs": "incluir \"clrs.lib.gui\"\nVentana(\"v\", \"Hola\")\n" } },
        { files: { "/p/a.clrs": "mientras VERDAD\n    escribir \"una línea que se repite sin parar\"\n" } },
        { files: { "/p/a.clrs": "x = 0\nleer x\nescribir x + 1\n" }, input: "4\n" },
        { files: {
            "/p/a.prueba.clrs": "incluir \"clrs.lib.tst\"\nincluir \"./b.clrs\"\nProbarUno()\n    escribir \"hola\"\n    AfirmarIgual(3, Uno())\n",
            "/p/b.clrs": "Uno()\n    retornar 1\n"
        } }
    ]);

    assert.equal(failed.tree, "null");
    assert.ok(!("run" in failed) && !("run" in windowed) && !("run" in endless));
    assert.equal(windowed.errors, "[]");
    assert.deepEqual(JSON.parse(correct.run), { status: 0, output: "5\n", error: "" });
    assert.ok(!("tests" in correct) && !("tests" in failed));
    // Los puntos van en el orden del texto, y la cobertura los nombra por su posición.
    assert.deepEqual(JSON.parse(tested.tests), {
        points: [["function", "Uno", ["b.clrs", 1, 1, 2, 14]], ["statement", null, ["b.clrs", 2, 5, 2, 14]]],
        results: [{
            name: "ProbarUno", title: "Uno", caseIndex: null, caseName: null, status: "failed",
            message: "Se esperaba  3\nSe obtuvo    1", location: [null, 5, 5, 5, 26], output: "hola", coverage: [0, 1, 0, 1, 1, 0]
        }]
    });
});

test("la primera diferencia dice dónde está", () => {
    const tree = value => JSON.stringify({ location: { startLine: 1 }, statements: [{ location: { startLine: 7 }, value }] });

    assert.equal(findDifference(tree(1), tree(1)), null);
    assert.deepEqual(findDifference(tree(1), tree(2)), { path: "statements[0].value", line: 7, reference: "1", actual: "2" });
    assert.deepEqual(findDifference("[]", "[{\"code\":\"A\"}]"), { path: "[0]", line: null, reference: "nada", actual: "{\"code\":\"A\"}" });
    assert.deepEqual(findDifference("null", "{}"), { path: "", line: null, reference: "null", actual: "{}" });

    const run = output => JSON.stringify({ status: 0, output });

    assert.deepEqual(findDifference(run("1\n2\n3\n"), run("1\n5\n3\n")),
        { path: "output", line: null, reference: "línea 2: \"2\"", actual: "línea 2: \"5\"" });
    assert.deepEqual(findDifference(run("1\n2"), run("1")), { path: "output", line: null, reference: "línea 2: \"2\"", actual: "línea 2: nada" });
    // El mismo contenido escrito de otra forma también es una diferencia: la huella no coincidiría.
    assert.equal(findDifference("{\"a\":1,\"b\":2}", "{\"b\":2,\"a\":1}").path, "el texto del JSON");
    assert.equal(findDifference("[1e+21]", "[1000000000000000000000]").path, "el texto del JSON");
});

test("cada familia al azar repite sus programas y se puede analizar", () => {
    for (const [family, create] of Object.entries(RANDOM_FAMILIES)) {
        const programs = Array.from({ length: 20 }, (_, index) => create(index + 1));

        assert.deepEqual(programs, programs.map((_, index) => create(index + 1)), family);
        assert.ok(new Set(programs).size > 15, family);
        for (const source of programs) { analyzeReference({ files: { "/p/a.clrs": source } }); }
    }
});

test("romper un programa cambia como mucho una pieza o lo corta", () => {
    const source = "si x == 1\n    escribir \"a b\"\n";

    for (let seed = 1; seed <= 200; seed += 1) {
        const broken = breakProgram(source, createRandom(seed));

        assert.equal(typeof broken, "string");
        assert.ok(broken.length <= source.length + "bajahasta".length, broken);
    }
    assert.equal(typeof breakProgram("", createRandom(1)), "string");
});
