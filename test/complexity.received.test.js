import assert from "node:assert/strict";
import test from "node:test";
import { NodeTypes } from "../src/ast/core/NodeTypes.js";
import { followReceivedFunctions } from "../src/complex/received/ReceivedFunctions.js";
import { ComplexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";
import { withLibraries } from "./support/LibraryPrograms.js";
import { parseSource } from "./support/ProgramReader.js";

/** Las funciones que se pasan a otras en estas pruebas, y las que las reciben. */
const COMMON = `Doble(n)
    retornar 2 * n
EsPar(n)
    retornar n % 2 == 0
Sumar(a, b)
    retornar a + b
Contar(n)
    s = 0
    para i = 1 hasta n
        s = s + i
    retornar s
Aplicar(f, x)
    retornar f(x)
Cada(A[], f)
    para i = 0 hasta Longitud(A) - 1
        f(A[i])
`;

const report = source => analyzeCoverageCase({ source: COMMON + source, functionName: "F", scenario: "both" });
const analyze = source => report(source).summary.functions.find(({ name }) => name === "F").scenarios;

/** El orden exacto, en el mejor y en el peor caso. */
function exact(body, order) {
    const { best, worst } = analyze(body);

    assert.deepEqual([best, worst].map(({ outcome, notation }) => [outcome, notation]), Array(2).fill(["exact", `O(${order})`]), body);
}

function atMost(body, order) {
    const { worst } = analyze(body);

    assert.deepEqual([worst.outcome, worst.notation], ["upper-bound", `O(${order})`], body);
}

const unknown = body => assert.equal(analyze(body).worst.outcome, "unknown", body);

test("las funciones que recorren un arreglo cuestan lo que cueste la que reciben, con cada elemento", () => {
    exact("F(A[])\n    retornar Mapear(A, Doble)", "n");
    exact("F(A[])\n    retornar Filtrar(A, EsPar)", "n");
    exact("F(A[])\n    retornar Reducir(A, Sumar, 0)", "n");
    exact("F(A[])\n    retornar Mapear(A, Absoluto)", "n");
    exact("F(A[], n)\n    para i = 1 hasta n\n        Mapear(A, Doble)", "n m");
    // Éstas pueden terminar antes.
    for (const walker of ["Alguno", "Todos", "IndiceSi"]) { atMost(`F(A[])\n    retornar ${walker}(A, EsPar)`, "n"); }
    // Lo que cuesta la función depende de lo que haya en el arreglo.
    unknown("F(A[])\n    retornar Mapear(A, Contar)");
});

test("una función que recibe otra cuesta según cuál recibe", () => {
    exact("F(n)\n    retornar Aplicar(Doble, n)", "1");
    exact("F(n)\n    retornar Aplicar(Contar, n)", "n");
    exact("F(A[])\n    Cada(A, Doble)", "n");
    // Las pasa a otra, recibe dos o se llama a sí misma.
    exact("Una(f, x)\n    retornar Aplicar(f, x)\nF(n)\n    retornar Una(Contar, n)", "n");
    exact("Dos(f, g, x)\n    retornar f(g(x))\nF(n)\n    retornar Dos(Doble, Contar, n)", "n");
    exact("Hasta(f, n)\n    si n <= 0\n        retornar 0\n    f(n)\n    retornar Hasta(f, n - 1)\nF(n)\n    retornar Hasta(Doble, n)", "n");
    // Ordenar con el criterio que se recibe.
    atMost(`Insertando(A[], antes)
    para i = 1 hasta Longitud(A) - 1
        x = A[i]
        j = i - 1
        mientras j >= 0 y antes(x, A[j])
            A[j + 1] = A[j]
            j = j - 1
        A[j + 1] = x
Menor(a, b)
    retornar a < b
F(A[])
    Insertando(A, Menor)`, "n^2");
    // En una variable que siempre tiene la misma.
    exact("F(A[])\n    g = Doble\n    retornar Mapear(A, g)", "n");
    exact("g = Doble\nF(A[])\n    retornar Mapear(A, g)", "n");
});

test("una función declarada dentro de otra usa sus variables", () => {
    exact("F(k)\n    Por(x)\n        retornar x * k\n    retornar Por(3)", "1");
    exact("F(A[], k)\n    Mayores(x)\n        retornar x > k\n    retornar Filtrar(A, Mayores)", "n");
    exact("F(A[], n)\n    Largo(x)\n        para i = 1 hasta n\n            t = x\n        retornar x\n    retornar Mapear(A, Largo)", "n m");
    exact("F(A[], n)\n    Largo(x)\n        para i = 1 hasta n\n            t = x\n    Cada(A, Largo)", "n m");
    // Una que llama a otra, y una con el nombre de una del programa.
    exact("F(A[], n)\n    Una(x)\n        para i = 1 hasta n\n            t = x\n        retornar x\n    Otra(x)\n        retornar Una(x)\n    retornar Mapear(A, Otra)", "n m");
    exact("F(A[], n)\n    Doble(x)\n        para i = 1 hasta n\n            t = x\n        retornar x\n    retornar Mapear(A, Doble)", "n m");
    // Asignar a un nombre crea una variable suya: `k` sigue valiendo lo mismo.
    exact("F(A[], k)\n    Cambia(x)\n        k = x\n        retornar k\n    Mapear(A, Cambia)\n    para i = 1 hasta k\n        escribir i", "n + k");
});

test("de lo que dan Mapear y Filtrar se sabe cuánto mide", () => {
    exact("F(A[])\n    retornar Reducir(Mapear(Filtrar(A, EsPar), Doble), Sumar, 0)", "n");
    exact("F(A[])\n    B = Mapear(A, Doble)\n    para i = 0 hasta Longitud(B) - 1\n        escribir B[i]", "n");
    exact("F(A[], n)\n    para i = 1 hasta n\n        Agregar(A, i)\n    B = Mapear(A, Doble)\n    Invertir(B)", "n + m");
    atMost("F(A[])\n    retornar Ordenar(Mapear(A, Doble))", "n log n");
    atMost("F(A[])\n    retornar Ordenar(Filtrar(A, EsPar))", "n log n");
    // Mide como mucho eso, y puede medir menos: el ciclo caro sí se puede ejecutar.
    const { worst } = analyze("F(A[], n)\n    B = Filtrar(A, EsPar)\n    si Longitud(B) < Longitud(A)\n        para i = 1 hasta n * n\n            escribir i");

    assert.match(worst.notation, /n\^2|m\^2/u);
});

test("lo que no se sabe qué función es no se supone", () => {
    for (const body of [
        "F(A[], f)\n    retornar Mapear(A, f)",
        "F(n, f)\n    retornar f(n)",
        // Puede ser una u otra, o cambiar dentro.
        "F(A[], k)\n    g = Doble\n    si k > 0\n        g = Contar\n    retornar Mapear(A, g)",
        "Otra(f, x)\n    f = Contar\n    retornar f(x)\nF(n)\n    retornar Otra(Doble, n)",
        // Cambia una variable de la que la contiene.
        "F(A[])\n    c = 0\n    Leer(x)\n        leer c\n        retornar x\n    Mapear(A, Leer)\n    para i = 1 hasta c\n        escribir i"
    ]) { unknown(body); }
    // En cada llamada recibe otra distinta, que envuelve a la anterior.
    unknown("Envuelve(f, n)\n    Dentro(x)\n        retornar f(x)\n    si n <= 0\n        retornar f(1)\n    retornar Envuelve(Dentro, n - 1)\nF(n)\n    retornar Envuelve(Doble, n)");
    // `Otra` tiene su propia `k`, y `Usa` necesita la de fuera.
    unknown("F(k)\n    Usa()\n        para i = 1 hasta k\n            escribir i\n        retornar 1\n    Otra(k)\n        Usa()\n        retornar k\n    retornar Otra(1)");
    // No termina, o vacía el arreglo que se recorre después.
    assert.notEqual(analyze("Siempre(n)\n    mientras VERDAD\n        n = n + 1\nF(A[])\n    Mapear(A, Siempre)").worst.outcome, "exact");
    assert.notEqual(analyze("F(A[])\n    Quitar(x)\n        ExtraerUltimo(A)\n    Mapear(A, Quitar)\n    para i = 0 hasta Longitud(A) - 1\n        escribir i").worst.outcome, "exact");
});

test("con memoria, una función recibida puede cambiar un campo", () => {
    const structure = "incluir \"clrs.lib.std\"\nincluir \"clrs.lib.mem\"\nLista\n    cantidad: Entero32\n";
    const walk = received => `F(l, A[])\n    Mapear(A, ${received})\n    para i = 1 hasta l.cantidad\n        escribir i`;
    const scenarios = source => analyzeCoverageCase({ source: structure + source, functionName: "F", scenario: "both" })
        .summary.functions.find(({ name }) => name === "F").scenarios;

    assert.equal(scenarios(`Doble(x)\n    retornar 2 * x\n${walk("Doble")}`).worst.outcome, "exact");
    assert.equal(scenarios(`Crecer(l)\n    l.cantidad = l.cantidad + 100\n    retornar l\n${walk("Crecer")}`).worst.outcome, "unknown");
});

test("el informe nombra lo que se recibe, y no lista lo que añade el análisis", () => {
    const source = `F(A[], k)
    Mayores(x)
        retornar x > k
    B = Mapear(A, Doble)
    retornar Aplicar(Doble, Longitud(Filtrar(B, Mayores)))
G(A[], f)
    retornar Mapear(A, f)`;
    const { report: cost } = report(source);
    const built = new ComplexityReportBuilder().build(cost);
    const find = name => built.functions.find(item => item.name === name);

    assert.deepEqual(built.functions.map(({ name }) => name), ["Doble", "EsPar", "Sumar", "Contar", "Aplicar", "Cada", "F", "Mayores", "G"]);
    assert.deepEqual(find("F").callGraph.nodes.map(({ label }) => label).sort(), ["Aplicar", "Doble", "F", "Mayores"]);
    assert.deepEqual(find("Aplicar").callGraph.nodes.map(({ label }) => label).sort(), ["Aplicar", "Doble", "F"]);
    assert.match(find("F").worst.original.text, /TMapear·Doble\(A\)/u);

    const line = presentCostLines(cost).find(({ text }) => text.includes("Mapear·Doble"));

    assert.match(line.hover, /`Mapear con Doble`: mejor caso Θ\(n\), peor caso Θ\(n\)/u);
    assert.match(JSON.stringify(find("G")), /El costo de Mapear es el de la función que recibe, con cada elemento, y aquí no se sabe cuál es/u);
    assert.match(JSON.stringify(find("Aplicar")), /No se sabe lo que cuesta «f» aquí/u);
});

test("el programa del documento no cambia, y sin funciones recibidas es el mismo", () => {
    const parse = source => parseSource(withLibraries(source)).ast;
    const plain = parse("Doble(n)\n    retornar 2 * n\nF(n)\n    retornar Doble(n)");
    const ast = parse(`${COMMON}F(A[], k)\n    Por(x)\n        retornar x * k\n    Cada(A, Por)\n    retornar Mapear(Mapear(A, Por), Doble)`);
    const before = structuredClone(ast);
    const followed = followReceivedFunctions(ast);
    const functions = followed.statements.filter(({ type }) => type === NodeTypes.FUNCTION_DECLARATION).map(({ identifier }) => identifier.name);

    assert.equal(followReceivedFunctions(plain), plain);
    assert.deepEqual(structuredClone(ast), before);
    assert.equal(new Set(functions).size, functions.length);

    // Cada función tiene sus propios nodos: lo que se sabe de uno no vale para otra.
    const seen = new Set();
    const visit = node => {
        if (Array.isArray(node)) { node.forEach(visit); return; }
        if (node === null || typeof node !== "object") { return; }

        assert.ok(!seen.has(node), `${node.type} ${node.name ?? ""}`);
        seen.add(node);
        Object.entries(node).forEach(([key, value]) => key === "location" || visit(value));
    };

    visit(followed.statements);
});

test("lo medido crece como dice el análisis", async () => {
    for (const [body, growth] of [
        ["F(A[])\n    retornar Reducir(Filtrar(Mapear(A, Doble), EsPar), Sumar, 0)", 2],
        ["F(A[])\n    Largo(x)\n        para i = 1 hasta Longitud(A)\n            t = x\n        retornar x\n    retornar Mapear(A, Largo)", 4]
    ]) {
        const { invoke } = await compileMeasuredFunction(COMMON + body, "F");
        const [small, large] = await Promise.all([200, 400].map(async length => (await invoke([Array.from({ length }, (_, index) => index)])).steps));

        assert.ok(Math.abs(large / small - growth) < 0.1, `${large / small}`);
    }
});
