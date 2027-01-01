import { NodeTypes } from "../../ast/core/NodeTypes.js";
import {
    isLengthSymbol,
    lengthSymbol,
    StandardFunctionName as S
} from "../../standard-library/LibraryNames.js";
import {
    addAffine,
    constantAffine,
    isConstant,
    scaleAffine,
    subtractAffine,
    symbolAffine
} from "../algebra/AffineForm.js";
import { roundingOf } from "../../standard-library/Rounding.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { nameTable } from "../algebra/NameTable.js";
import { NEGATED_COMPARISON } from "../ir/ComparisonOperators.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { toAffine } from "../scenario/AffineReading.js";
import { collectWrittenNames } from "./LoopControlVariables.js";

/**
 * Ejecución simbólica de una vuelta: los caminos del cuerpo, con el valor de cada
 * variable al terminarlos en función del que tenía al empezar.
 */

const MAX_PATHS = 64;

export const PRE = "^";

export function preAffine(node) {
    const affine = toAffine(node);

    if (affine == null || isConstant(affine)) {
        return affine;
    }

    const coefficients = nameTable();

    for (const name in affine.coefficients) {
        coefficients[isLengthSymbol(name) ? name : PRE + name] = affine.coefficients[name];
    }

    return { coefficients, constant: affine.constant };
}

export function affineToCost(affine, entryValue) {
    const terms = [];
    let total = affine.constant;

    for (const [name, coefficient] of Object.entries(affine.coefficients)) {
        const value = name.startsWith(PRE)
            ? entryValue(name.slice(PRE.length))
            : entryValue(name);

        if (value == null) {
            return null;
        }

        if (value.kind === "constant") {
            total += coefficient * value.value;
            continue;
        }

        terms.push(
            coefficient === 1
                ? value
                : Cost.product([Cost.constant(coefficient), value])
        );
    }

    if (total !== 0 || terms.length === 0) {
        terms.push(Cost.constant(total));
    }

    return simplifyCostExpression(
        terms.length === 1 ? terms[0] : Cost.sum(terms)
    );
}

export function executePaths(statements, initial = null) {
    let paths = [initial ?? {
        state: new Map(),
        conditions: [],
        facts: [],
        outcome: "continue"
    }];

    for (const statement of statements) {
        const next = [];

        for (const path of paths) {
            if (path.outcome !== "continue") {
                next.push(path);
                continue;
            }

            const result = executeStatement(statement, path);

            if (result == null) {
                return null;
            }

            next.push(...result);
        }

        if (next.length > MAX_PATHS) {
            return null;
        }

        paths = next;
    }

    return paths;
}

function executeStatement(statement, path) {
    switch (statement?.type) {
        case NodeTypes.RETURN_STATEMENT:
            return [{ ...path, outcome: "return" }];
        case NodeTypes.ASSIGNMENT: {
            if (statement.left?.type !== NodeTypes.IDENTIFIER) {
                return [path];
            }

            const state = new Map(path.state);

            // Las medidas suponen valores enteros: una división real o un
            // literal fraccionario deja la variable sin valor conocido.
            state.set(
                statement.left.name,
                isIntegral(statement.right)
                    ? evaluate(statement.right, path.state) ?? UNKNOWN
                    : UNKNOWN
            );

            return [{ ...path, state }];
        }
        case NodeTypes.IF_STATEMENT:
            return branchPaths(statement, path);
        case NodeTypes.READ_STATEMENT: {
            const state = new Map(path.state);

            for (const target of statement.identifiers ?? statement.targets ?? []) {
                if (target?.type === NodeTypes.IDENTIFIER) {
                    state.set(target.name, UNKNOWN);
                }
            }

            return [{ ...path, state }];
        }
        case NodeTypes.WHILE_STATEMENT:
        case NodeTypes.FOR_STATEMENT: {
            // Un ciclo interno puede cambiar sus variables un número
            // desconocido de veces.
            const state = new Map(path.state);

            for (const name of collectWrittenNames(statement)) {
                state.set(name, UNKNOWN);
            }

            return [{ ...path, state }];
        }
        default:
            return [path];
    }
}

function branchPaths(statement, path) {
    const branches = [
        [statement.condition, statement.thenBlock?.statements],
        ...(statement.elseIfBranches ?? []).map(branch => [
            branch.condition,
            branch.block?.statements
        ]),
        [null, statement.elseBlock?.statements ?? []]
    ];
    const results = [];
    let previous = [];

    for (const [condition, body] of branches) {
        const taken = {
            ...path,
            conditions: [
                ...path.conditions,
                ...previous.map(node => ({ node, truth: false })),
                ...(condition == null ? [] : [{ node: condition, truth: true }])
            ],
            facts: [
                ...path.facts,
                ...previous.flatMap(node => conditionFacts(node, false, path.state)),
                ...(condition == null ? [] : conditionFacts(condition, true, path.state))
            ]
        };
        const executed = executePaths(body ?? [], taken);

        if (executed == null) {
            return null;
        }

        results.push(...executed);

        if (condition != null) {
            previous = [...previous, condition];
        }
    }

    return results;
}

const UNKNOWN = Object.freeze({ lo: null, hi: null });

export function exact(affine) {
    return { lo: affine, hi: affine };
}

export function isExact(value) {
    return value?.lo != null &&
        value.hi != null &&
        JSON.stringify(value.lo) === JSON.stringify(value.hi);
}

/**
 * Intervalo afín de una expresión en el estado del camino.
 */
function evaluate(node, state) {
    switch (node?.type) {
        case NodeTypes.BOOLEAN_LITERAL:
        case NodeTypes.LOGICAL_NOT:
            return { ...UNKNOWN, truth: truthSign(node, state) };
        case NodeTypes.NUMBER_LITERAL: {
            const value = Number(node.value);

            return Number.isFinite(value) ? exact(constantAffine(value)) : null;
        }
        case NodeTypes.IDENTIFIER:
            return state.get(node.name) ?? exact(symbolAffine(PRE + node.name));
        case NodeTypes.GROUP_EXPRESSION:
            return evaluate(node.expression, state);
        case NodeTypes.UNARY: {
            const operand = evaluate(node.operand ?? node.argument, state);

            if (operand == null || operand.lo == null || operand.hi == null) {
                return null;
            }

            return node.operator === "-"
                ? { lo: scaleAffine(operand.hi, -1), hi: scaleAffine(operand.lo, -1) }
                : node.operator === "+" ? operand : null;
        }
        case NodeTypes.FUNCTION_CALL: {
            const name = node.identifier?.name;
            const argument = node.arguments?.[0];

            if (
                name === S.LENGTH &&
                argument?.type === NodeTypes.IDENTIFIER
            ) {
                return exact(symbolAffine(lengthSymbol(argument.name)));
            }

            const rounding = node.arguments?.length === 1 ? roundingOf(name) : null;
            const value = rounding && evaluate(argument, state);

            return value?.lo == null || value.hi == null
                ? null
                : {
                    lo: addAffine(value.lo, constantAffine(Math.max(rounding.low, -roundingError(value.lo)))),
                    hi: addAffine(value.hi, constantAffine(Math.min(rounding.high, roundingError(value.hi))))
                };
        }
        case NodeTypes.BINARY_EXPRESSION: {
            const left = evaluate(node.left, state);
            const right = evaluate(node.right, state);

            if (
                left?.lo == null || left.hi == null ||
                right?.lo == null || right.hi == null
            ) {
                return null;
            }

            switch (node.operator) {
                case "+":
                    return {
                        lo: addAffine(left.lo, right.lo),
                        hi: addAffine(left.hi, right.hi)
                    };
                case "-":
                    return {
                        lo: subtractAffine(left.lo, right.hi),
                        hi: subtractAffine(left.hi, right.lo)
                    };
                case "*":
                    if (isExact(right) && isConstant(right.lo)) {
                        return scaleInterval(left, right.lo.constant);
                    }

                    if (isExact(left) && isConstant(left.lo)) {
                        return scaleInterval(right, left.lo.constant);
                    }

                    return null;
                case "/":
                    return isExact(right) &&
                        isConstant(right.lo) &&
                        right.lo.constant !== 0
                        ? scaleInterval(left, 1 / right.lo.constant)
                        : null;
                default:
                    return null;
            }
        }
        default:
            return null;
    }
}

function isIntegral(node) {
    switch (node?.type) {
        case NodeTypes.NUMBER_LITERAL:
            return Number.isInteger(Number(node.value));
        case NodeTypes.FUNCTION_CALL:
            return roundingOf(node.identifier?.name) != null ||
                node.identifier?.name === S.LENGTH;
        case NodeTypes.BINARY_EXPRESSION:
            return node.operator !== "/" &&
                isIntegral(node.left) &&
                isIntegral(node.right);
        case NodeTypes.GROUP_EXPRESSION:
            return isIntegral(node.expression);
        case NodeTypes.UNARY:
            return isIntegral(node.operand ?? node.argument);
        default:
            return true;
    }
}

function scaleInterval(value, factor) {
    const lo = scaleAffine(value.lo, factor);
    const hi = scaleAffine(value.hi, factor);

    return factor >= 0 ? { lo, hi } : { lo: hi, hi: lo };
}

/**
 * Cuánto puede mover `x` un redondeo: si `d·x` tiene coeficientes enteros, `(d - 1)/d`.
 */
function roundingError(affine) {
    const values = [affine.constant, ...Object.values(affine.coefficients)];

    for (let denominator = 1; denominator <= 8; denominator++) {
        if (values.every(value => Number.isInteger(Math.round(value * denominator * 1e9) / 1e9))) {
            return (denominator - 1) / denominator;
        }
    }

    return 1;
}

// El signo representa sólo la verdad de una prueba, no el valor numérico
// de un booleano. Las lecturas y escrituras opacas no conservan el signo.
function truthSign(node, state) {
    switch (node?.type) {
        case NodeTypes.GROUP_EXPRESSION:
            return truthSign(node.expression, state);
        case NodeTypes.BOOLEAN_LITERAL:
            return constantAffine(node.value === true || node.value === "TRUE" ? 1 : -1);
        case NodeTypes.IDENTIFIER:
            return state.has(node.name) ? state.get(node.name).truth : symbolAffine("?" + node.name);
        case NodeTypes.LOGICAL_NOT: {
            const sign = truthSign(node.operand, state);
            return sign && scaleAffine(sign, -1);
        }
        default:
            return null;
    }
}

function parityFact(expression, other, operator, state) {
    const mod = unwrapGroup(expression);
    const operand = unwrapGroup(other);
    if (mod?.type !== NodeTypes.BINARY_EXPRESSION || mod.operator !== "%" ||
        unwrapGroup(mod.right)?.type !== NodeTypes.NUMBER_LITERAL ||
        Number(unwrapGroup(mod.right)?.value) !== 2 ||
        operand?.type !== NodeTypes.NUMBER_LITERAL || Number(operand.value) !== 0) return null;
    const value = evaluate(mod.left, state);
    return isExact(value) ? { affine: value.lo, odd: operator === "!=" } : null;
}

// La bandera de una conjunción puede cortar el ciclo antes de agotar la
// distancia. Registrar por separado su valor inicial y el efecto de cada
// camino sobre el átomo completo (incluido un posible «no»).
export function guardFlag(atom, paths, entryTruth) {
    let flag = unwrapGroup(atom);
    while (flag?.type === NodeTypes.LOGICAL_NOT) flag = unwrapGroup(flag.operand);
    if (flag?.type !== NodeTypes.IDENTIFIER) return null;
    return Object.freeze({
        initial: entryTruth(atom),
        after: Object.freeze(paths.map(path => {
            if (!path.state.has(flag.name)) return true; // El átomo se cumplía al entrar.
            const sign = truthSign(atom, path.state);
            return sign && isConstant(sign) ? sign.constant > 0 : null;
        }))
    });
}

// Traducir las pruebas al estado de la ruta en el punto de la comparación.
export function conditionFacts(node, truth, state) {
    let current = node;

    while (current?.type === NodeTypes.GROUP_EXPRESSION) {
        current = current.expression;
    }

    if (current?.type === NodeTypes.LOGICAL_NOT) {
        return conditionFacts(current.operand, !truth, state);
    }

    const sign = truthSign(current, state);
    if (sign) return [{ affine: truth ? sign : scaleAffine(sign, -1), strict: true }];

    if (current?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const conjunctive =
            (current.operator === "&&" && truth) ||
            (current.operator === "||" && !truth);

        return conjunctive
            ? [
                ...conditionFacts(current.left, truth, state),
                ...conditionFacts(current.right, truth, state)
            ]
            : [];
    }

    if (current?.type !== NodeTypes.BINARY_EXPRESSION) {
        return [];
    }

    const operator = truth ? current.operator : NEGATED_COMPARISON[current.operator];
    if (operator === "==" || operator === "!=") {
        const parity = parityFact(current.left, current.right, operator, state) ??
            parityFact(current.right, current.left, operator, state);
        if (parity) return [parity];
    }
    const left = evaluate(current.left, state);
    const right = evaluate(current.right, state);

    if (!isExact(left) || !isExact(right)) {
        return [];
    }

    const difference = subtractAffine(left.lo, right.lo);
    switch (operator) {
        case "!=":
            return [{ affine: difference, distinct: true }];
        case ">":
            return [{ affine: difference, strict: true }];
        case ">=":
            return [{ affine: difference, strict: false }];
        case "<":
            return [{ affine: scaleAffine(difference, -1), strict: true }];
        case "<=":
            return [{ affine: scaleAffine(difference, -1), strict: false }];
        case "==":
            return [
                { affine: difference, strict: false },
                { affine: scaleAffine(difference, -1), strict: false }
            ];
        default:
            return [];
    }
}

/**
 * Valor de una medida (en valores al inicio de la vuelta) al final del
 * camino.
 */
export function postValue(measure, state) {
    let lo = constantAffine(measure.constant);
    let hi = constantAffine(measure.constant);

    for (const [name, coefficient] of Object.entries(measure.coefficients)) {
        const value = name.startsWith(PRE)
            ? state.get(name.slice(PRE.length)) ?? exact(symbolAffine(name))
            : exact(symbolAffine(name));

        if (value.lo == null || value.hi == null) {
            return UNKNOWN;
        }

        const scaled = scaleInterval(value, coefficient);

        lo = addAffine(lo, scaled.lo);
        hi = addAffine(hi, scaled.hi);
    }

    return { lo, hi };
}

// No extender el supuesto de parámetros enteros a una entrada que el
// propio programa calculó mediante división real o con una fracción.
export function integralMeasure(measure, entryValue) {
    function integral(value) {
        switch (value?.kind) {
            case "constant": return Number.isSafeInteger(value.value);
            case "symbol": return true;
            case "call": return value.name === S.LENGTH || roundingOf(value.name) != null;
            case "sum": return value.terms.every(integral);
            case "difference": return integral(value.left) && integral(value.right);
            case "product": return value.factors.every(integral);
            case "group": return integral(value.expression);
            default: return false;
        }
    }
    return Number.isSafeInteger(measure.constant) &&
        Object.entries(measure.coefficients).every(([name, coefficient]) =>
            Number.isSafeInteger(coefficient) &&
            (!name.startsWith(PRE) || integral(entryValue(name.slice(PRE.length))))
        );
}
