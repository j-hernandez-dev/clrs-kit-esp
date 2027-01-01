import { analyzeSource, withoutCodes } from "./ComplexityConclusions.js";
import { evaluateLogGrowth, tryParseAsymptoticNotation } from "./AsymptoticNotation.js";
import { compileMeasuredFunction } from "./EmpiricalComplexityOracle.js";

/**
 * Contraste de las dos direcciones de cada conclusión.
 *
 * El muestreo diferencial comprueba que ninguna entrada cueste más que el techo
 * del peor caso ni menos que el piso del mejor. Aquí se busca además la entrada
 * más cara y la más barata de cada tamaño, con familias pensadas para provocar
 * los dos extremos, y se comprueba la otra mitad de cada Θ: que el peor caso se
 * alcance y que exista un mejor caso tan barato como se afirma.
 *
 * Es una prueba por medición: detecta órdenes distintos, no los demuestra.
 */

const fill = (size, value) => Array.from({ length: size }, (_, index) => value(index));
const ABSENT = 9;
const PRESENT = 3;

/** Arreglos con el elemento buscado al principio, al final, en todas partes o en ninguna. */
const ARRAYS = Object.freeze({
    constante: size => fill(size, () => PRESENT),
    ascendente: size => fill(size, index => index),
    descendente: size => fill(size, index => size - 1 - index),
    alterno: size => fill(size, index => index % 2),
    "sólo el primero": size => fill(size, index => index === 0 ? PRESENT : 0),
    "sólo el último": size => fill(size, index => index === size - 1 ? PRESENT : 0),
    "todos menos el primero": size => fill(size, index => index === 0 ? 0 : PRESENT),
    "máximo delante": size => fill(size, index => index === 0 ? ABSENT : 0),
    "mínimo al final": size => fill(size, index => index === size - 1 ? 0 : ABSENT),
    "mitades": size => fill(size, index => index < size / 2 ? 0 : ABSENT),
    "mitades invertidas": size => fill(size, index => index < size / 2 ? ABSENT : 0),
    "tres valores": size => fill(size, index => index % 3),
    negativo: size => fill(size, index => -index - 1)
});

const VALUES = Object.freeze({
    "muy negativo": size => -4 * size * size,
    negativo: () => -1,
    cero: () => 0,
    uno: () => 1,
    presente: () => PRESENT,
    tamaño: size => size,
    enorme: size => 4 * size * size
});

/** Entradas de `F(A[], x)` para un tamaño. */
export const ARRAY_INPUTS = Object.freeze({
    sizes: Object.freeze([12, 24, 48, 96]),
    dimensions: ["n"],
    series: Object.freeze([{
        name: "arreglos",
        variables: size => ({ n: size }),
        inputs: size => Object.values(ARRAYS).flatMap(array =>
            Object.values(VALUES).map(value => [array(size), value(size)])
        )
    }])
});

/** Entradas de `F(M[][], n, x)`: dos filas de `n` columnas. */
export const MATRIX_INPUTS = Object.freeze({
    sizes: Object.freeze([12, 24, 48, 96]),
    dimensions: ["n"],
    series: Object.freeze([{
        name: "matrices",
        variables: size => ({ n: size }),
        inputs: size => Object.values(ARRAYS).flatMap(array =>
            Object.values(VALUES).map(value => [[array(size), array(size)], size, value(size)])
        )
    }])
});

/** Cadenas que miden lo mismo, con el texto buscado al principio, al final, en todas partes o en ninguna. */
const TEXTS = Object.freeze({
    "todas iguales": size => "a".repeat(size),
    "sólo la primera": size => "a" + "b".repeat(size - 1),
    "sólo la última": size => "b".repeat(size - 1) + "a",
    ninguna: size => "b".repeat(size),
    alterna: size => "ab".repeat(size).slice(0, size),
    espacios: size => " ".repeat(size),
    cifras: size => "1".repeat(size),
    líneas: size => "b\n".repeat(size).slice(0, size)
});

/** Entradas de `F(s, t)`: una cadena y un texto corto. */
export const TEXT_INPUTS = Object.freeze({
    sizes: Object.freeze([16, 32, 64, 128]),
    dimensions: ["n"],
    series: Object.freeze([{
        name: "cadenas",
        variables: size => ({ n: size }),
        inputs: size => Object.values(TEXTS).flatMap(text => ["", "a", "b", "ab", "zz"].map(part => [text(size), part]))
    }])
});

/** Entradas de `F(n)`: valores cercanos, por los redondeos y la paridad. */
export const SIZE_INPUTS = Object.freeze({
    sizes: Object.freeze([20, 60, 180, 540]),
    dimensions: ["n"],
    series: Object.freeze([{
        name: "n",
        variables: size => ({ n: size }),
        inputs: size => [0, 1, 2, 3].map(shift => [size + shift])
    }])
});

/** Valores para un parámetro que sólo se compara (`si m > 0`). */
const COMPARED = size => [-size, -1, 0, 1, 2, 5, 7, 40, size, 2 * size + 1, 4 * size * size];

/**
 * Entradas de `F(n, m)`. Si las dos son medidas, con distintas relaciones entre
 * ellas; si una sólo es un valor, los casos extremos se dan con cualquiera y se
 * prueban a la vez.
 */
export const PAIR_INPUTS = Object.freeze({
    sizes: Object.freeze([12, 36, 108, 324]),
    dimensions: ["n", "m"],
    series: Object.freeze([
        ["m = n", size => [size, size]],
        ["m = 3n", size => [size, 3 * size]],
        ["n = 3m", size => [3 * size, size]],
        // Con medidas proporcionales no se distinguiría `n + m` de `n`.
        ["m = n²/2", size => [size, size * size / 2], [8, 16, 32, 64]],
        ["n = m²/2", size => [size * size / 2, size], [8, 16, 32, 64]]
    ].map(([name, measures, sizes]) => ({
        name,
        sizes,
        variables: size => {
            const [n, m] = measures(size);

            return { n, m };
        },
        inputs: size => {
            const [n, m] = measures(size);

            return [[0, 0], [1, 0], [0, 1], [2, 3]].map(([x, y]) => [n + x, m + y]);
        }
    }))),
    byValue: Object.freeze({
        m: Object.freeze([{
            name: "cualquier m",
            variables: size => ({ n: size }),
            inputs: size => COMPARED(size).flatMap(m => [[size, m], [size + 1, m]])
        }]),
        n: Object.freeze([{
            name: "cualquier n",
            variables: size => ({ m: size }),
            inputs: size => COMPARED(size).flatMap(n => [[n, size], [n, size + 1]])
        }])
    })
});

/** Entradas de `F(n, m)` si las dos son cantidades: nunca son negativas. */
export const AMOUNT_INPUTS = Object.freeze({
    sizes: PAIR_INPUTS.sizes,
    dimensions: PAIR_INPUTS.dimensions,
    series: Object.freeze(PAIR_INPUTS.series.map(series => ({ ...series, inputs: size => series.inputs(size).slice(0, 1) })))
});

/** Un factor sostenido mayor entre tamaños consecutivos no lo explica una constante. */
const TOLERANCE = Math.log(1.6);

/**
 * @param {string} source Programa con una función `F`.
 * @param {typeof ARRAY_INPUTS|typeof PAIR_INPUTS} plan
 * @param {{ budget?: number, driver?: string, marker?: string, names?: Record<string, string>, isReached?: boolean, ownError?: RegExp }} [options]
 * `driver`: la función que recibe las entradas y llama a `F`, si no es ella misma. Entonces se mide lo
 * que ocurre entre las dos llamadas a `marker`. `names`: qué medida del plan es cada una que tiene otro nombre
 * en las conclusiones, como `v.cantidad`. `isReached`: si las entradas del plan incluyen la más cara y la más barata. Si no, sólo
 * se comprueba que ninguna se salga de las cotas. `ownError`: el mensaje de los errores con los que el programa termina a propósito,
 * que también se miden. Entonces las entradas que fallan por otra cosa no cuentan, porque las cotas no hablan de ellas.
 * @returns {Promise<{ text: string, checked: number, findings: string[] }>}
 */
export async function contrastExtremes(source, plan, { budget = 400000, driver = "F", marker, names = {}, isReached = true, ownError } = {}) {
    const { text: conclusion, bounds: concluded, node } = analyzeSource(source).F;
    const renamed = claim => ({
        ...claim, notation: Object.entries(names).reduce((notation, [own, measure]) => notation.replaceAll(own, measure), claim.notation)
    });
    const bounds = { best: renamed(concluded.best), worst: renamed(concluded.worst) };
    const text = withoutCodes(conclusion);
    const { valueParameters } = node.inputData.inputs;
    const compared = plan.dimensions.toReversed().find(name => valueParameters.has(name));
    const series = plan.byValue?.[compared] ?? plan.series;
    const claims = ["best", "worst"]
        .map(name => ({ name, claim: bounds[name], notation: comparable(bounds[name], plan.dimensions) }))
        .filter(item => item.notation != null);
    const findings = [];
    let checked = 0;

    if (claims.length === 0) {
        return { text, checked, findings };
    }

    const compiled = await compileMeasuredFunction(source, driver, { marker });

    for (const { name: serie, variables, inputs, sizes = plan.sizes } of series) {
        const points = [];

        for (const size of sizes) {
            const steps = await costsOf(compiled, inputs(size), { budget, ownError });

            if (steps == null) {
                break;
            }

            points.push({ variables: variables(size), best: Math.min(...steps), worst: Math.max(...steps) });
        }

        if (points.length < 3) {
            continue;
        }

        for (const { name, claim, notation } of claims) {
            if (measuresIn(claim.notation).some(measure => !Object.hasOwn(points[0].variables, measure))) {
                continue;
            }

            checked += 1;

            const drift = steadyDrift(points.map(point =>
                Math.log(point[name]) - evaluateLogGrowth(notation, point.variables)
            ));
            const label = `${name === "best" ? "mejor" : "peor"} caso ${claim.notation} con ${serie}: ` +
                `${points.map(point => point[name]).join(", ")} pasos`;

            if (drift > 0 && claim.operator !== "Ω" && (isReached || name === "worst")) {
                findings.push(`${label}, crece más`);
            } else if (drift < 0 && claim.operator !== "O" && !isConstant(claim) && (isReached || name === "best")) {
                findings.push(`${label}, crece menos`);
            }
        }
    }

    return { text, checked, findings };
}

async function costsOf(compiled, inputs, { budget, ownError }) {
    const steps = [];

    for (const input of inputs) {
        const result = await compiled.invoke(input, { budget });

        if (result.status === "error" && !ownError?.test(result.error.message)) {
            if (ownError == null) {
                throw result.error;
            }

            continue;
        }

        if (result.status === "exhausted") {
            return null;
        }

        steps.push(result.steps);
    }

    return steps.length > 0 ? steps : null;
}

/** Una cota sin condiciones escrita sólo con las medidas del plan. */
function comparable(claim, dimensions) {
    if (claim.conditional || !["Θ", "O", "Ω"].includes(claim.operator)) {
        return null;
    }

    return measuresIn(claim.notation).every(name => dimensions.includes(name))
        ? tryParseAsymptoticNotation(claim.notation)
        : null;
}

function measuresIn(notation) {
    return notation.replace(/log|min/gu, "").match(/[a-z]/gu) ?? [];
}

function isConstant(claim) {
    return /^.\(1\)$/u.test(claim.notation);
}

/** 1 si el cociente sube en los dos últimos tramos, -1 si baja, 0 si se estabiliza. */
function steadyDrift(residuals) {
    const [first, second, third] = residuals.slice(-3);
    const steps = [second - first, third - second];

    return steps.every(step => step > TOLERANCE)
        ? 1
        : steps.every(step => step < -TOLERANCE)
            ? -1
            : 0;
}
