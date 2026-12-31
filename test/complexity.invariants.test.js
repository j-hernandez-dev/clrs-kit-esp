import test from "node:test";
import assert from "node:assert/strict";
import { createFactEnvironment } from "../src/complex/scenario/FactTransfer.js";
import { Octagon } from "../src/complex/abstract-domain/Octagon.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { factKey } from "../src/complex/scenario/Facts.js";
import { toAffine } from "../src/complex/scenario/AffineReading.js";
import { parseSource } from "./support/ProgramReader.js";

function affine(text) {
    const { ast } = parseSource("F()\n    x = " + text);
    return toAffine(ast.statements[0].body.statements[0].right);
}

function analyze(source) {
    const { summary, report } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    return { ...summary.functions.find(fn => fn.name === "F").scenarios,
        expression: report.statementsCost.at(-1).expression };
}

function linear(source) {
    const { best, worst } = analyze(source);
    for (const scenario of [best, worst]) {
        assert.equal(scenario.outcome, "exact", source);
        assert.equal(scenario.notation, "O(n)", source);
    }
}

function inspect(source, environment = createFactEnvironment({
    parameterArrays: new Set(["A"]),
    readOnlyCalls: new Set(["Longitud", "Unir"])
})) {
    const { ast } = parseSource(source);
    const statements = ast.statements[0].body.statements;
    const loop = statements.find(statement => statement.body);
    let entry = environment.block(statements.slice(0, statements.indexOf(loop)), environment.empty());
    if (loop.initializer) entry = environment.step(loop.initializer, entry);
    const head = environment.loopHead(loop, entry);
    const end = environment.iterationEnd(loop, head);
    assert.equal(head.unreachable, false);
    for (const fact of head.facts()) {
        assert.ok(entry.entails(fact), "entrada: " + factKey(fact));
        assert.ok(end.entails(fact), "retroarista: " + factKey(fact));
    }
    return { entry, head, end, loop, environment };
}

const counted = (initializer, check, update) => [
    "F(A[])",
    ...initializer.split("\n").map(line => "    " + line),
    "    para i = 0 hasta Longitud(A) - 1",
    "        si " + check,
    "            escribir Unir(A, \"\")",
    ...update.split("\n").map(line => "        " + line),
    "    retornar 0"
].join("\n");

test("ensanchamiento: conserva la suma, descarta límites móviles y no los reintroduce", () => {
    const fact = text => ({ affine: affine(text), strict: false });
    const initial = Octagon.from([fact("a"), fact("-a"), fact("b - 4"), fact("4 - b")]);
    const next = initial.shift("a", 1, 1).shift("b", 1, -1);
    const widened = initial.widen(Octagon.join([initial, next]));
    assert.equal(widened.decide("==", affine("a + b - 4")), true);
    assert.equal(widened.decide(">=", affine("a")), true);
    assert.equal(widened.decide("<=", affine("a - 1")), null);
    assert.equal(widened.widen(initial).equals(widened), true);
    assert.equal(widened.equals(initial), false);
    assert.equal(widened.widen(Octagon.empty()).decide("==", affine("a + b - 4")), null);
});

test("sincronía, sentidos opuestos y avances proporcionales mejoran el costo completo", () => {
    for (const [start, update, relation] of [
        ["j = 0", "j = j + 1", "j - i"],
        ["j = 4", "j = j - 1", "i + j - 4"],
        ["j = 0", "j = j + 2", "j - 2 * i"],
        ["j = 5", "j = j - 3", "3 * i + j - 5"]
    ]) {
        const source = counted(start, relation + " != 0", update);
        const { head } = inspect(source);
        assert.equal(head.decide("==", affine(relation)), true);
        linear(source);
    }
});

test("el candidato proporcional surge de los pasos aunque ninguna guarda lo mencione", () => {
    const source = [
        "F(A[])",
        "    i = 3",
        "    j = 8",
        "    mientras i < Longitud(A)",
        "        i = i + 4",
        "        j = j - 6",
        "    retornar j"
    ].join("\n");
    const { head, loop, entry, environment } = inspect(source);
    assert.equal(head.decide("==", affine("3 * i + 2 * j - 25")), true);
    assert.equal(environment.loopHead(loop, entry), head);
    const different = entry.kill(["j"]);
    assert.equal(environment.loopHead(loop, different).decide("==", affine("3 * i + 2 * j - 25")), null);
});

test("un avance condicional preserva una sola dirección y una bandera puede cambiar", () => {
    const partial = counted("j = 0", "j > i", "si A[i] > 0\n    j = j + 1");
    const { head } = inspect(partial);
    assert.equal(head.decide("<=", affine("j - i")), true);
    assert.equal(head.decide("==", affine("j - i")), null);
    linear(partial);
    const flag = counted("m = 0", "m > 1", "si A[i] > 0\n    m = 1");
    for (const source of [flag, counted("m = 0", "m > 1", "m = 1 - m")]) {
        const invariant = inspect(source).head;
        assert.equal(invariant.decide("<=", affine("m - 1")), true);
        assert.equal(invariant.decide(">=", affine("m")), true);
        assert.equal(invariant.decide("==", affine("m")), null);
    }
    linear(flag);
    linear(counted("j = 0", "j > 1", "j = 1 - j"));
    assert.equal(analyze(flag.replace("m > 1", "m == 1")).worst.notation, "O(n^2)");
});

test("la prueba se repite si una hipótesis auxiliar falla en una vuelta posterior", () => {
    const program = counted("m = 0\nk = 0", "m != 0",
        "si k != 0\n    m = 1\nk = k + 1");
    assert.equal(inspect(program).head.decide("==", affine("m")), null);
    assert.equal(analyze(program).worst.notation, "O(n^2)");
});

test("leer, avanzar de más o cambiar en otra rama invalida la igualdad", () => {
    for (const update of [
        "leer j",
        "j = j + 2\nj = j + 1",
        "si A[i] > 0\n    j = j + 2\nsino\n    j = j + 3",
        "j = j * j + 2"
    ]) {
        const source = counted("j = 0", "j != 2 * i", update);
        assert.equal(inspect(source).head.decide("==", affine("j - 2 * i")), null);
    }
    const source = counted("j = 0", "j != 2 * i", "j = j + 3");
    assert.equal(analyze(source).worst.notation, "O(n^2)");
});

test("las ramas que retornan no aportan una vuelta ficticia", () => {
    const source = counted("j = 0", "j != 2 * i",
        "si A[i] > 0\n    j = 99\n    retornar j\nj = j + 2");
    assert.equal(inspect(source).head.decide("==", affine("j - 2 * i")), true);
});

test("longitudes mutables y entradas pequeñas no son constantes del cuerpo", () => {
    const descending = counted("j = Longitud(A)", "i + j != Longitud(A)", "j = j - 1");
    const difference = affine("i + j - Longitud(A)");
    assert.equal(inspect(descending).head.decide("==", difference), true);
    const changed = descending.replace("j = j - 1", "j = j - 1\n        Agregar(A, 0)");
    assert.equal(inspect(changed).head.decide("==", difference), null);
    const small = counted("j = 0", "Longitud(A) < 4", "j = j + 2");
    assert.match(analyze(small).expression, /c \+ Longitud\(A\)/u);
});

test("mientras conserva un paso doble sin que eso demuestre por sí solo la terminación", () => {
    const source = [
        "F(A[])",
        "    i = 0",
        "    j = 0",
        "    mientras i < Longitud(A)",
        "        si j != 2 * i",
        "            escribir Unir(A, \"\")",
        "        j = j + 2",
        "        i = i + 1",
        "    retornar 0"
    ].join("\n");
    linear(source);
    const partial = source.replace("j = j + 2\n        i = i + 1",
        "si A[i] > 0\n            j = j + 2\n            i = i + 1");
    assert.equal(inspect(partial).head.decide("==", affine("j - 2 * i")), true);
    const { termination } = analyzeCoverageCase({ source: partial, functionName: "F", scenario: "both" });
    assert.notEqual(termination, "terminates");
    assert.notEqual(analyze(partial).worst.outcome, "exact");
});

test("el ciclo interior sólo hereda relaciones que conserva", () => {
    const source = [
        "F(A[])",
        "    j = 0",
        "    para i = 0 hasta Longitud(A) - 1",
        "        k = 0",
        "        mientras k < Longitud(A)",
        "            si j != 2 * i",
        "                escribir Unir(A, \"\")",
        "            k = k + 1",
        "        j = j + 2",
        "    retornar 0"
    ].join("\n");
    const result = analyze(source);
    assert.equal(result.worst.outcome, "exact");
    assert.equal(result.worst.notation, "O(n^2)");
    const changed = source.replace("k = k + 1", "j = j + 1\n            k = k + 1");
    assert.equal(analyze(changed).worst.notation, "O(n^3)");
});

test("una guarda con efectos invalida la longitud en ambas rutas, pero no si se omite", () => {
    const source = [
        "F(A[])",
        "    n = Longitud(A)",
        "    para i = 0 hasta n - 1",
        "        si Longitud(Agregar(A, 0)) > 0",
        "            escribir 1",
        "        si n != Longitud(A)",
        "            escribir Unir(A, \"\")",
        "    retornar n"
    ].join("\n");
    const { entry, environment, loop, head } = inspect(source);
    const diff = affine("n - Longitud(A)");
    assert.equal(head.decide("==", diff), null);
    for (const branch of environment.branchContexts(loop.body.statements[0], entry)) {
        assert.equal(branch.context.decide("==", diff), null);
    }
    assert.notEqual(analyze(source).worst.outcome, "exact");
    const skipped = source.replace("si Longitud(Agregar", "si FALSO y Longitud(Agregar");
    assert.equal(inspect(skipped).head.decide("==", diff), true);
    linear(skipped);
});
