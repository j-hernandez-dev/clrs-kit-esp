import test from "node:test";
import assert from "node:assert/strict";

import { CostExpressionKind } from "../src/complex/algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../src/complex/algebra/CostExpressionFactory.js";
import {
    displayCostExpression,
    formatInlineCost
} from "../src/complex/algebra/CostExpressionDisplay.js";
import { AsymptoticClassifier } from "../src/complex/asymptotic/AsymptoticClassifier.js";
import { formatOrder, orderKey } from "../src/complex/asymptotic/AsymptoticOrder.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { withLibraries } from "./support/LibraryPrograms.js";
import { COST_UNIT } from "../src/complex/algebra/CostUnit.js";

const n = Cost.symbol("n");
const m = Cost.symbol("m");
const i = Cost.symbol("i");
const c = COST_UNIT;
const one = Cost.constant(1);
const two = Cost.constant(2);
const log = argument => Cost.logarithm(argument, two);
const loglog = argument => log(log(argument));
const floor = argument => Cost.call("Piso", [argument]);
const round = argument => Cost.call("Redondear", [argument]);
const half = argument => Cost.quotient(argument, two);
const MEASURES = { allowedSymbols: new Set(["n", "m"]) };
const classifier = new AsymptoticClassifier();

function classify(expression, context = MEASURES) {
    const order = classifier.classify(expression, context);

    return `${formatOrder(order)} ${order.boundKind ?? "tight"}`;
}

test("los logaritmos iterados se comparan como un exponente más", () => {
    // Perfil por variable (n, log n, log log n, …), ordenado
    // lexicográficamente: antes estos pares quedaban sin reducir.
    assert.equal(
        classify(Cost.sum([Cost.product([n, log(n)]), Cost.product([n, loglog(n)])])),
        "O(n log n) tight"
    );
    assert.equal(
        classify(Cost.sum([n, Cost.product([n, loglog(n)])])),
        "O(n log log n) tight"
    );
    assert.equal(
        classify(Cost.sum([log(n), Cost.product([log(n), loglog(n)])])),
        "O(log n log log n) tight"
    );
    assert.equal(
        classify(Cost.sum([loglog(n), log(loglog(n))])),
        "O(log log n) tight"
    );
    assert.equal(
        classify(Cost.sum([Cost.power(n, Cost.constant(0.1)), Cost.power(loglog(n), Cost.constant(5))])),
        "O(n^0.1) tight"
    );
    // Medidas distintas no se comparan: ninguna domina a la otra.
    assert.equal(
        classify(Cost.sum([loglog(n), loglog(m)])),
        "O(log log m + log log n) tight"
    );
});

test("los logaritmos iterados se dividen y su logaritmo sube un nivel", () => {
    assert.equal(classify(Cost.quotient(n, loglog(n))), "O(n (log log n)^-1) tight");
    assert.equal(classify(Cost.quotient(Cost.power(loglog(n), two), loglog(n))), "O(log log n) tight");
    assert.equal(classify(log(Cost.power(log(n), two))), "O(log log n) tight");
    assert.equal(classify(loglog(Cost.product([Cost.power(n, two), log(n)]))), "O(log log n) tight");
    // log(n / log n) = log n - log log n: manda el primer nivel.
    assert.equal(classify(log(Cost.quotient(n, log(n)))), "O(log n) tight");
    // log(log n / n) tiende a -∞: sólo una cota superior.
    assert.equal(classify(log(Cost.quotient(log(n), n))).endsWith("upper"), true);
    // log(log n · log m) es la suma de un término por medida.
    assert.equal(
        classify(log(Cost.product([log(n), log(m)]))),
        "O(log log m + log log n) tight"
    );
});

test("las sumatorias con logaritmos iterados respetan su dominio", () => {
    assert.equal(
        classify(Cost.summation("i", two, n, loglog(i))),
        "O(n log log n) tight"
    );
    assert.equal(
        classify(Cost.summation("i", two, n, Cost.product([Cost.power(i, two), log(i), loglog(i)]))),
        "O(n^3 log n log log n) tight"
    );
    assert.equal(
        classify(Cost.summation("i", one, n, loglog(n))),
        "O(n log log n) tight"
    );
    // log log 1 no está definido, ni log log log 2.
    assert.equal(classify(Cost.summation("i", one, n, loglog(i))), "O(?) unknown");
    assert.equal(classify(Cost.summation("i", two, n, log(loglog(i)))), "O(?) unknown");
    // Σ log log i / i no es de la forma i^a con a > -1: no se afirma nada.
    assert.equal(
        classify(Cost.summation("i", two, n, Cost.quotient(loglog(i), i))),
        "O(?) unknown"
    );
});

test("Piso y Redondear se tratan como su argumento con una caja de una unidad", () => {
    // n - Piso(n/2) = TECHO(n/2): la cancelación se decide en las esquinas.
    assert.equal(classify(Cost.difference(n, floor(half(n)))), "O(n) tight");
    assert.equal(classify(Cost.difference(n, round(half(n)))), "O(n) tight");
    assert.equal(
        classify(Cost.difference(Cost.product([n, n]), Cost.product([floor(half(n)), n]))),
        "O(n^2) tight"
    );
    assert.equal(classify(floor(log(n))), "O(log n) tight");
    assert.equal(classify(floor(Cost.quotient(floor(half(n)), two))), "O(n) tight");

    // n - 2·Piso(n/2) es n mod 2: vale 0 para n par.
    assert.equal(
        classify(Cost.difference(n, Cost.product([two, floor(half(n))]))),
        "O(1) upper"
    );
    // (n - Piso(n))·n² es 0 para n entero.
    assert.equal(
        classify(Cost.product([Cost.difference(n, floor(n)), Cost.power(n, two)])),
        "O(n^2) upper"
    );
    // Redondear algo que no crece puede dar 0.
    assert.equal(classify(floor(Cost.quotient(one, n))), "O(1) upper");
    assert.equal(classify(floor(Cost.quotient(n, Cost.sum([n, one])))), "O(1) upper");
});

test("el mínimo de medidas independientes conserva todas sus dimensiones", () => {
    for (const expression of [
        Cost.minimum([n, m]),
        Cost.call("Minimo", [n, m])
    ]) {
        const order = classifier.classify(expression, MEASURES);

        assert.equal(formatOrder(order), "O(min(n, m))");
        assert.deepEqual(order.conditions, []);
    }

    // Con órdenes comparables no hace falta ningún supuesto.
    const comparable = classifier.classify(
        Cost.minimum([n, Cost.power(n, two)]),
        MEASURES
    );

    assert.equal(formatOrder(comparable), "O(n)");
    assert.deepEqual(comparable.conditions ?? [], []);
    // max(n, m) = Θ(n + m) sin supuestos.
    assert.equal(classify(Cost.maximum([n, m])), "O(n + m) tight");
});

const METAMORPHIC_CASES = [
    Cost.sum([Cost.product([n, log(n)]), n, one]),
    Cost.sum([Cost.power(n, two), Cost.product([n, m]), m]),
    Cost.difference(Cost.power(n, two), n),
    Cost.product([Cost.sum([n, one]), Cost.sum([log(n), two])]),
    Cost.summation("i", one, n, Cost.sum([i, log(i)])),
    Cost.summation("i", two, n, loglog(i)),
    Cost.maximum([Cost.product([n, log(n)]), Cost.power(n, Cost.constant(1.5))]),
    Cost.sum([floor(half(n)), Cost.product([n, loglog(n)])]),
    Cost.difference(n, floor(half(n))),
    log(Cost.product([n, m])),
    Cost.quotient(Cost.power(n, two), log(n))
];

test("renombrar las medidas no cambia el orden", () => {
    const renamed = { allowedSymbols: new Set(["z", "w"]) };

    for (const expression of METAMORPHIC_CASES) {
        const original = classify(expression);
        const swapped = classify(
            rename(expression, { n: "z", m: "w" }),
            renamed
        );

        // El formateador escribe n primero; el orden de los factores no
        // importa, sí qué factores tiene cada término.
        assert.equal(
            unordered(swapped),
            unordered(original.replace(/\bn\b/gu, "z").replace(/\bm\b/gu, "w")),
            original
        );
    }
});

function unordered(text) {
    const [notation, bound] = text.split(/\) (?=\w+$)/u);

    return notation
        .replace(/^O\(/u, "")
        .split(" + ")
        .map(term => term.split(" ").sort().join(" "))
        .sort()
        .join(" + ") + ` ${bound}`;
}

test("reordenar sumas y productos o multiplicar por una constante no cambia el orden", () => {
    for (const expression of METAMORPHIC_CASES) {
        const order = classifier.classify(expression, MEASURES);
        const variants = [
            reorder(expression),
            Cost.product([Cost.constant(7), expression]),
            Cost.quotient(expression, Cost.constant(3)),
            Cost.product([c, expression])
        ];

        for (const variant of variants) {
            const other = classifier.classify(variant, MEASURES);

            assert.equal(orderKey(other), orderKey(order), formatOrder(order));
            assert.equal(
                other.boundKind ?? "tight",
                order.boundKind ?? "tight",
                formatOrder(order)
            );
        }
    }
});

test("la forma en línea agrupa términos y no deja paréntesis redundantes", () => {
    const group = Cost.group;
    const maxZero = Cost.maximum([Cost.constant(0), n]);

    assert.equal(formatInlineCost(Cost.sum([c, group(Cost.sum([c, c]))])), "3c");
    assert.equal(
        formatInlineCost(Cost.product([Cost.sum([maxZero, one]), group(c)])),
        "c(max(0, n) + 1)"
    );
    assert.equal(
        formatInlineCost(Cost.maximum([Cost.sum([c, group(c)]), Cost.sum([c, group(c)])])),
        "2c"
    );
    assert.equal(
        formatInlineCost(Cost.maximum([Cost.product([two, c]), Cost.product([Cost.constant(3), c])])),
        "3c"
    );
    assert.equal(
        formatInlineCost(Cost.minimum([Cost.product([two, c]), Cost.product([Cost.constant(3), c])])),
        "2c"
    );
    assert.equal(
        formatInlineCost(Cost.sum([
            Cost.product([maxZero, Cost.sum([c, group(c)])]),
            Cost.product([Cost.constant(8), c, maxZero])
        ])),
        "10c max(0, n)"
    );
    // Alternativas distintas se conservan.
    assert.equal(
        formatInlineCost(Cost.maximum([Cost.product([n, c]), Cost.product([m, c])])),
        "max(cn, cm)"
    );

    for (const expression of METAMORPHIC_CASES) {
        const once = displayCostExpression(expression);

        assert.equal(
            formatInlineCost(once),
            formatInlineCost(expression),
            "la forma en línea es idempotente"
        );
        assert.equal(containsGroup(once), false);
    }
});

test("el costo en línea de la inserción se lee sin ruido algebraico", () => {
    const report = analyze([
        "INSERCION(A[])",
        "    para j = 1 hasta Longitud(A) - 1",
        "        clave = A[j]",
        "        i = j - 1",
        "        mientras i >= 0 y A[i] > clave",
        "            A[i + 1] = A[i]",
        "            i = i - 1",
        "        A[i + 1] = clave",
        "    retornar A"
    ]);
    const texts = [];
    const visit = nodes => {
        for (const node of nodes) {
            texts.push(formatInlineCost(node.costExpression));
            visit(node.instructions ?? []);
        }
    };

    visit(report.statementsCost);

    assert.ok(texts.includes("c + 3c max(0, j)"), texts.join("\n"));

    for (const text of texts) {
        assert.doesNotMatch(text, /\(c\)|\bc \+ c\b|\(\(/u, text);
    }
});

function rename(expression, names) {
    return mapExpression(expression, node =>
        node.kind === CostExpressionKind.SYMBOL && Object.hasOwn(names, node.name)
            ? Cost.symbol(names[node.name])
            : null
    );
}

function reorder(expression) {
    return mapExpression(expression, node => {
        switch (node.kind) {
            case CostExpressionKind.SUM:
                return Cost.sum([...node.terms].reverse().map(reorder));
            case CostExpressionKind.PRODUCT:
                return Cost.product([...node.factors].reverse().map(reorder));
            case CostExpressionKind.MAXIMUM:
                return Cost.maximum([...node.expressions].reverse().map(reorder));
            default:
                return null;
        }
    });
}

function mapExpression(node, replace) {
    const direct = replace(node);

    if (direct != null) {
        return direct;
    }

    const map = item => mapExpression(item, replace);

    switch (node.kind) {
        case CostExpressionKind.SUM:
            return Cost.sum(node.terms.map(map));
        case CostExpressionKind.PRODUCT:
            return Cost.product(node.factors.map(map));
        case CostExpressionKind.DIFFERENCE:
            return Cost.difference(map(node.left), map(node.right));
        case CostExpressionKind.QUOTIENT:
            return Cost.quotient(map(node.numerator), map(node.denominator));
        case CostExpressionKind.POWER:
            return Cost.power(map(node.base), map(node.exponent));
        case CostExpressionKind.LOGARITHM:
            return Cost.logarithm(map(node.argument), node.base == null ? null : map(node.base));
        case CostExpressionKind.CALL:
            return Cost.call(node.name, node.args.map(map));
        case CostExpressionKind.MAXIMUM:
            return Cost.maximum(node.expressions.map(map));
        case CostExpressionKind.MINIMUM:
            return Cost.minimum(node.expressions.map(map));
        case CostExpressionKind.SUMMATION:
            return Cost.summation(node.index, map(node.lower), map(node.upper), map(node.term), node.step);
        case CostExpressionKind.GROUP:
            return Cost.group(map(node.expression));
        default:
            return node;
    }
}

function containsGroup(node) {
    if (node == null || typeof node !== "object") {
        return false;
    }

    if (node.kind === CostExpressionKind.GROUP) {
        return true;
    }

    return Object.values(node).some(value =>
        Array.isArray(value)
            ? value.some(containsGroup)
            : value?.kind != null && containsGroup(value)
    );
}

function analyze(lines) {
    const { ast } = parseSource(withLibraries(lines.join("\n")));

    new SemanticAnalyzer().analyze(ast);

    return new CostAnalysisVisitor().costAnalysis(ast);
}
