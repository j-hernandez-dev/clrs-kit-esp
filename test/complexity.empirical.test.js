import test from "node:test";
import assert from "node:assert/strict";
import { parseAsymptoticNotation } from "./support/AsymptoticNotation.js";
import { checkGrowth, compileMeasuredFunction, measureSteps } from "./support/EmpiricalComplexityOracle.js";
import { checkRandomProgram } from "./support/RandomProgramDifferential.js";
import { evaluateReferenceEntry } from "./support/ComplexityReferenceEvaluation.js";
import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import { summarizeQuality } from "./support/ComplexityQualityMetrics.js";

const sizes = [8, 16, 32, 64, 128];
const samples = values => values.map((steps, i) => ({ status: "returned", steps, size: sizes[i] }));
const check = (measurements, order = "n", direction = "tight", variables = n => ({ n })) =>
    checkGrowth({ measurements, notation: parseAsymptoticNotation(order), direction, variables });

test("crecimiento: contrasta todas las ventanas y respeta la dirección de O, Ω y Θ", () => {
    const linear = samples(sizes.map(n => 3 * n));
    const squares = samples(sizes.map(n => 3 * n * n));
    assert.equal(check(linear).verdict, "consistent");
    assert.equal(check(squares, "n", "lower").verdict, "consistent");
    assert.equal(check(squares, "n", "upper").code, "too-fast");
    assert.equal(check(linear, "n^2", "lower").code, "too-slow");
    assert.equal(check(linear, "n^2", "upper").verdict, "consistent");
    assert.equal(check(linear, "n^2").verdict, "contradiction");

    // Extremos idénticos a Θ(n), pero el centro no encaja.
    const peak = check(samples([8, 16, 300, 64, 128]));
    assert.equal(peak.code, "unstable-growth");
    assert.equal(peak.verdict, "unverifiable");
    assert.ok(Math.abs(peak.ratio - 1) < 1e-12);
    assert.equal(check(samples([8, 16, 32, 64, 1024])).code, "unstable-growth");
    assert.equal(check(samples(sizes.map(n => 1000 + n))).code, "unstable-growth");
});

test("crecimiento: un punto inválido o una serie incompleta nunca certifican un orden", () => {
    for (const measurements of [
        [], samples([5]), samples([8, 16]), samples([8, 0, 32]), samples([8, NaN, 32]),
        samples(sizes).reverse(), samples(sizes).map(row => ({ ...row, size: 8 }))
    ]) {
        assert.equal(check(measurements).verdict, "unverifiable");
    }
    for (const status of ["exhausted", "error"]) {
        const series = samples(sizes);
        series[2].status = status;
        assert.equal(check(series).code, status);
    }
    assert.equal(check(samples(sizes), "n", "tight", n => n === 32 ? {} : { n }).code, "undefined-growth");
    assert.throws(() => check(samples(sizes), "n", "invalid"), RangeError);
});

test("biblioteca: Suma(A), Suma(literal), Longitud(A) y llamadas no evaluadas se distinguen", async () => {
    const input = n => [Array.from({ length: n }, () => 1)];
    for (const [expression, cost] of [
        ["Suma(A)", n => n],
        ["Suma([1, 2, 3])", () => 3],
        ["Longitud(A)", () => 0],
        ["FALSO y Suma(A) > 0", () => 0],
        ["Suma(Copiar(A))", n => 2 * n]
    ]) {
        const fn = await compileMeasuredFunction(["F(A[])", "    retornar " + expression], "F");
        const measurements = await measureSteps(fn, { sizes, input });
        for (const { size, steps, status, locationSteps, librarySteps } of measurements) {
            assert.equal(status, "returned", expression);
            assert.equal(locationSteps, 1);
            assert.equal(librarySteps, cost(size));
            assert.equal(steps, locationSteps + librarySteps);
        }
    }

    const nested = await compileMeasuredFunction([
        "F(A[])", "    s = 0", "    para i = 1 hasta Longitud(A)",
        "        s = s + Suma(A)", "    retornar s"
    ], "F");
    const series = await measureSteps(nested, { sizes, input });
    assert.ok(series.every(item => item.librarySteps === item.size ** 2));
    assert.equal(check(series, "n^2").verdict, "consistent");
    assert.equal(check(series, "n", "upper").verdict, "contradiction");
});

test("biblioteca: búsquedas parciales, mutación, subcadenas y comparaciones nativas", async () => {
    const evaluate = async (expression, array) => {
        const fn = await compileMeasuredFunction(["F(A[])", "    retornar " + expression], "F");
        const result = await fn.invoke([array]);
        assert.equal(result.status, "returned", expression);
        return result;
    };
    assert.equal((await evaluate("Contiene(A, 2)", [1, 2, 3])).librarySteps, 2);
    assert.equal((await evaluate("IndiceDe(A, 4)", [1, 2, 3])).librarySteps, 3);
    const array = [3, 1, 2];
    const inserted = await evaluate("Insertar(A, 1, 4)", array);
    assert.equal(inserted.librarySteps, 2);
    assert.equal(inserted.value, array);
    assert.deepEqual(array, [3, 4, 1, 2]);
    assert.equal((await evaluate("Eliminar(A, 1)", array)).librarySteps, 2);
    const median = await evaluate("Mediana(A)", array);
    assert.equal(median.value, 2);
    assert.ok(median.librarySteps > array.length);
    assert.deepEqual(array, [3, 1, 2]);
    const sorted = await evaluate("Ordenar(A)", array);
    assert.equal(sorted.value, array);
    assert.deepEqual(sorted.value, [1, 2, 3]);
    assert.ok(sorted.librarySteps > array.length);
    const text = await compileMeasuredFunction('F()\n    retornar Subcadena("abcd", 2, 12)', "F");
    assert.equal((await text.invoke([])).librarySteps, 2);
});

test("las invocaciones aíslan contadores, estado global y cadenas que parecen marcadores", async () => {
    const target = await compileMeasuredFunction([
        "historial = []", "F(A[])", "    Agregar(historial, Suma(A))", "    retornar historial[0]"
    ], "F");
    const [first, second, third] = await Promise.all([
        target.invoke([[1, 2, 3]]), target.invoke([[4]]), target.invoke([[8, 9]], { budget: 1 })
    ]);
    assert.deepEqual([first.value, second.value, third.status], [6, 4, "exhausted"]);
    assert.deepEqual([first.librarySteps, second.librarySteps], [3, 1]);
    assert.equal((await target.invoke([[1]])).value, 1);
    await assert.rejects(target.invoke([[]], { budget: Infinity }), RangeError);
    const literal = await compileMeasuredFunction('F()\n    retornar "setRuntimeLocation_clrs("', "F");
    assert.equal((await literal.invoke([])).value, "setRuntimeLocation_clrs(");
});

test("un presupuesto agotado no es una prueba de no terminación ni de complejidad errónea", async () => {
    const result = await checkRandomProgram({
        functionName: "F",
        source: "F(A[], x)\n    s = 0\n    para i = 1 hasta Longitud(A)\n        s = s + 1\n    retornar s"
    }, { sizes, budget: 1 });
    assert.ok(result.inconclusive.length > 0);
    assert.ok(result.inconclusive.every(item => item.code === "exhausted"));
    assert.equal(result.checked, 0);
    assert.deepEqual(result.findings, []);
    assert.deepEqual(result.errors, []);
});

test("los errores del programa se distinguen de las contradicciones de crecimiento", async () => {
    const fn = await compileMeasuredFunction('F()\n    LanzarError("fallo de prueba")', "F");
    const measured = await measureSteps(fn, { sizes, input: () => [] });
    assert.ok(measured.every(item => item.status === "error" && item.error.message === "fallo de prueba"));
    assert.equal(check(measured).code, "error");
    assert.equal(check(measured).verdict, "unverifiable");
});

test("el informe conserva las muestras por eje sin contarlas como escenarios adicionales", async () => {
    const entry = complexityReferenceCatalog.find(item => item.id === "counting");
    const summary = summarizeQuality([await evaluateReferenceEntry(entry)]);
    assert.equal(summary.cases.length, 2);
    for (const { empirical } of summary.cases) {
        assert.deepEqual(empirical.map(profile => profile.name), ["joint", "n", "k"]);
        for (const { catalogCheck, claimCheck, measurements } of empirical) {
            assert.equal(catalogCheck.verdict, "consistent");
            assert.equal(claimCheck.verdict, "consistent");
            assert.equal(measurements.length, entry.sizes.length);
            assert.ok(measurements.every(row => row.steps === row.locationSteps + row.librarySteps));
        }
    }
});
