import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { BreakpointExpressionCompiler } from "../extension/debug/BreakpointExpressionCompiler.js";
import { buildRuntimeDebugger } from "../src/compiler/runtime/source/RuntimeDebugSource.js";
import { buildRuntimeValues } from "../src/compiler/runtime/source/RuntimeValueSource.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { VALUE_RULES } from "../src/language/ValueRules.js";

/**
 * Qué vale cada expresión al ejecutarla y en una condición del depurador. El
 * resultado esperado se calcula aquí, sin el generador ni el parser: `y` y `o`
 * conservan el operando como en la ejecución real, y todo lo demás sigue la
 * tabla de precedencias.
 */

/** Ejecuta un programa y devuelve lo que escribió, línea por línea. */
function run(source) {
    const service = new CompilationService();
    const { ast, semanticModel } = service.prepareSource(source, "programa.clrs");
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--input-type=module"], {
        input: service.generator.generate(ast, { semanticModel }).generatedCode,
        encoding: "utf8", timeout: 60_000, windowsHide: true
    });

    assert.equal(status, 0, stderr);
    return stdout.replaceAll("\r\n", "\n").trimEnd().split("\n");
}

const evaluateInDebugger = new Function(
    `${buildRuntimeValues("clrs")}\n${buildRuntimeDebugger("clrs")}\nreturn evaluateRuntimeDebugExpression_clrs;`)();

/** Lo que vale una expresión en un breakpoint, con las variables de esa línea. */
function debug(text, bindings) {
    return evaluateInDebugger(new BreakpointExpressionCompiler().compileBreakpoint({ condition: text }).value.condition, bindings);
}

function assertValues(cases, setup = []) {
    const output = run([...setup, ...cases.map(([expression]) => `escribir ${expression}`)].join("\n"));

    assert.deepEqual(
        cases.map(([expression], index) => `${expression} → ${output[index]}`),
        cases.map(([expression, value]) => `${expression} → ${VALUE_RULES.toText(value)}`)
    );
}

test("«no» abarca la comparación completa que le sigue", () => {
    assertValues([
        ["no 1 == 2", true],
        ["no a > 10", true],
        ["no a + 1 == 6", false],
        ["no a > 10 y a < 3", false],
        ["no no a == 5", true],
        ["no (a > 10) o FALSO", true],
        ["no Mitad(a) > 2", false]
    ], ["Mitad(n)", "    retornar n / 2", "a = 5"]);
});

test("dos signos seguidos son dos operaciones y no cambian la variable", () => {
    assertValues([
        ["- -x", 5],
        ["-(-x)", 5],
        ["+ +x", 5],
        ["1 - - -x", -4],
        ["- - Doble(x)", 10],
        ["x", 5]
    ], ["Doble(n)", "    retornar 2 * n", "x = 5"]);
});

test("la potencia va antes que el signo, asocia por la derecha y admite llamadas y exponentes con signo", () => {
    assertValues([
        ["-x ^ 2", -9],
        ["(-x) ^ 2", 9],
        ["2 ^ 3 ^ 2", 512],
        ["2 ^ -1", 0.5],
        ["-2 ^ -x + 1", 0.875],
        ["2 ^ +x", 8],
        ["2 ^ -x ^ 2 * 512", 1],
        ["Doble(x) ^ 2", 36],
        ["2 ^ Doble(1) ^ 2", 16],
        ["-Doble(x) ^ 2", -36],
        ["datos[0] ^ 2 % 5", 4]
    ], ["Doble(n)", "    retornar 2 * n", "x = 3", "datos = [7]"]);
});

test("«!=» es siempre lo contrario de «==»", () => {
    const values = ["0", "1", "\"\"", "\"0\"", "\"1\"", "VERDAD", "FALSO", "NULO", "datos", "vacio", "datos[9]"];
    const pairs = values.flatMap(left => values.map(right => [left, right]));
    const output = run([
        "datos = [1]", "vacio = NULO",
        ...pairs.map(([left, right]) => `escribir ${left} == ${right}, ${left} != ${right}`)
    ].join("\n"));

    const bindings = { datos: [1], vacio: null };

    assert.deepEqual(
        pairs.filter((_, index) => !["VERDAD FALSO", "FALSO VERDAD"].includes(output[index]))
            .map(([left, right]) => `${left}, ${right}`),
        []
    );
    assert.deepEqual(
        pairs.map(([left, right]) =>
            [debug(`${left} == ${right}`, bindings), debug(`${left} != ${right}`, bindings)].map(VALUE_RULES.toText).join(" ")),
        output
    );
});

test("la igualdad distingue el tipo, y una posición sin valor es NULO", () => {
    assertValues([
        ["\"1\" == 1", false],
        ["\"1\" != 1", true],
        ["0 == FALSO", false],
        ["0 != FALSO", true],
        ["\"\" != 0", true],
        ["vacio == NULO", true],
        ["NULO != vacio", false],
        ["datos[5] == NULO", true],
        ["datos[5] != (NULO)", false],
        ["0 == NULO", false],
        ["\"\" != NULO", true]
    ], ["datos = [1]", "vacio = NULO"]);
});

test("cientos de expresiones al azar valen lo mismo en la tabla, el programa y el depurador", () => {
    const random = createRandom(20261225);
    const variables = { a: 2, b: 3, c: -1, d: 0.5 };
    const expressions = Array.from({ length: 600 }, () => createExpression(random, 4, variables))
        // Un número enorme o que no existe no distingue una expresión de otra.
        .filter(({ value }) => typeof value === "boolean" || (Number.isFinite(value) && Math.abs(value) < 1e9));
    const output = run([
        "incluir \"clrs.lib.std\"",
        ...Object.entries(variables).map(([name, value]) => `${name} = ${value}`),
        ...expressions.map(({ text }) => `escribir ${text}`),
        ...Object.keys(variables).map(name => `escribir ${name}`)
    ].join("\n"));

    assert.ok(expressions.length > 400, String(expressions.length));
    assert.deepEqual(
        expressions.map(({ text }, index) => `${text} → ${output[index]}`),
        expressions.map(({ text, value }) => `${text} → ${VALUE_RULES.toText(value)}`)
    );
    assert.deepEqual(output.slice(expressions.length).map(Number), Object.values(variables));
    assert.deepEqual(
        expressions.map(({ text }) => `${text} → ${debug(text, variables)}`),
        expressions.map(({ text, value }) => `${text} → ${value}`)
    );
});

const LEVEL = Object.freeze({ or: 1, and: 2, not: 3, comparison: 4, sum: 5, product: 6, sign: 7, power: 8, piece: 9 });
const BINARY = Object.freeze({
    o: [LEVEL.or, (a, b) => a || b],
    y: [LEVEL.and, (a, b) => a && b],
    "==": [LEVEL.comparison, (a, b) => a === b],
    "!=": [LEVEL.comparison, (a, b) => a !== b],
    "<": [LEVEL.comparison, (a, b) => a < b],
    ">=": [LEVEL.comparison, (a, b) => a >= b],
    "+": [LEVEL.sum, (a, b) => a + b],
    "-": [LEVEL.sum, (a, b) => a - b],
    "*": [LEVEL.product, (a, b) => a * b],
    "/": [LEVEL.product, (a, b) => a / b],
    "%": [LEVEL.product, (a, b) => a % b]
});

/** Una expresión al azar con su texto, sin paréntesis de más, su valor y su nivel. */
function createExpression(random, depth, variables) {
    const pick = items => items[Math.floor(random() * items.length)];
    const inner = () => createExpression(random, depth - 1, variables);
    const at = (level, { text, level: own }) => own >= level ? text : `(${text})`;

    if (depth === 0 || random() < 0.1) {
        const name = pick(Object.keys(variables));
        const number = Math.floor(random() * 5);

        return pick([
            { text: name, value: variables[name], level: LEVEL.piece },
            { text: String(number), value: number, level: LEVEL.piece },
            { text: `Maximo(${name}, ${name})`, value: variables[name], level: LEVEL.piece }
        ]);
    }

    const kind = random();

    if (kind < 0.12) {
        const operand = inner();
        return { text: `no ${at(LEVEL.not, operand)}`, value: !operand.value, level: LEVEL.not };
    }
    if (kind < 0.27) {
        const operand = inner();
        const sign = pick(["-", "+"]);
        return {
            text: `${sign}${pick(["", " "])}${at(LEVEL.sign, operand)}`,
            value: sign === "-" ? -operand.value : +operand.value, level: LEVEL.sign
        };
    }
    if (kind < 0.42) {
        const [base, exponent] = [inner(), inner()];
        return {
            text: `${at(LEVEL.piece, base)} ^ ${at(LEVEL.sign, exponent)}`,
            value: base.value ** exponent.value, level: LEVEL.power
        };
    }

    const operator = pick(Object.keys(BINARY));
    const [level, apply] = BINARY[operator];
    const [left, right] = [inner(), inner()];
    // Las comparaciones no se encadenan; las demás asocian por la izquierda.
    const leftLevel = level === LEVEL.comparison ? level + 1 : level;

    return {
        text: `${at(leftLevel, left)} ${operator} ${at(level + 1, right)}`,
        value: apply(left.value, right.value), level
    };
}

function createRandom(seed) {
    let state = seed;

    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let value = Math.imul(state ^ (state >>> 15), state | 1);

        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}
