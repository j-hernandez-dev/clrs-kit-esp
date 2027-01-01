import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { lengthSymbolTarget, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { CLRS_STANDARD_LIBRARY, StandardLibraryCost } from "../../standard-library/StandardLibraryCatalog.js";
import { subtractAffine } from "../algebra/AffineForm.js";
import { NEGATED_COMPARISON } from "../ir/ComparisonOperators.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { call, identifier, number, withChanges } from "../ir/SyntaxNodes.js";
import { toAffine } from "../scenario/AffineReading.js";

/** Cuándo falla algo, como condiciones que se pueden escribir en otro sitio del programa. */

/** Calculan algo sin cambiar nada, y con lo mismo dan siempre lo mismo. */
const PURE = new Set([
    S.LENGTH, S.ABSOLUTE, S.MINIMUM, S.MAXIMUM, S.ROUND, S.FLOOR, S.CEILING, S.TRUNCATE, S.SQUARE_ROOT, S.IS_EMPTY, S.LAST,
    S.TYPE_OF, S.IS_NUMBER, S.IS_STRING, S.IS_BOOLEAN, S.IS_ARRAY, S.IS_INTEGER, S.IS_FINITE
]);

/** No cambian nada de un programa, aunque no den siempre lo mismo. */
const HARMLESS = new Set([...PURE, S.TO_STRING, S.TO_NUMBER, S.LAST_ERROR, S.WRITE_ERROR]);

const childrenOf = node => Object.entries(node)
    .filter(([key, value]) => key !== "location" && value !== null && typeof value === "object")
    .map(([, value]) => value);

/** Si una función de la biblioteca cuesta siempre lo mismo. */
export const isCheapCall = name => CLRS_STANDARD_LIBRARY[name]?.cost === StandardLibraryCost.CONSTANT;

/** Si además no cambia nada. */
export const isHarmlessCall = name => HARMLESS.has(name) && isCheapCall(name);

/** Si algo se puede calcular otra vez en otro sitio: sólo mira variables que admite `allows`. */
export function isPlain(node, allows = () => true) {
    if (Array.isArray(node)) { return node.every(item => isPlain(item, allows)); }

    switch (node?.type) {
        case N.IDENTIFIER:
            return allows(node.name);
        case N.ACCESS:
            return allows(node.identifier.name) && isPlain(node.indexes, allows);
        case N.FUNCTION_CALL:
            return PURE.has(node.identifier.name) && isPlain(node.arguments, allows);
        case N.NUMBER_LITERAL:
        case N.SCIENTIFIC_LITERAL:
        case N.STRING_LITERAL:
        case N.BOOLEAN_LITERAL:
        case N.NULL_LITERAL:
            return true;
        case N.GROUP_EXPRESSION:
        case N.LOGICAL_NOT:
        case N.LOGICAL_EXPRESSION:
        case N.BINARY_EXPRESSION:
        case N.UNARY:
            return childrenOf(node).every(child => isPlain(child, allows));
        default:
            return false;
    }
}

/** Las variables que mira, y si también mira arreglos. */
export function namesIn(node) {
    const names = new Set();
    let readsArrays = false;
    const visit = item => {
        if (Array.isArray(item)) { return item.forEach(visit); }
        if (item.type === N.IDENTIFIER) { names.add(item.name); }
        readsArrays ||= item.type === N.ACCESS || item.type === N.FUNCTION_CALL && [S.LENGTH, S.IS_EMPTY, S.LAST].includes(item.identifier.name);
        childrenOf(item).forEach(visit);
    };

    visit(node);

    return { names, readsArrays };
}

/** La condición contraria. */
export function negated(node) {
    switch (node.type) {
        case N.GROUP_EXPRESSION:
            return negated(node.expression);
        case N.LOGICAL_NOT:
            return node.operand;
        case N.LOGICAL_EXPRESSION:
            return withChanges(node, { operator: node.operator === "&&" ? "||" : "&&", left: negated(node.left), right: negated(node.right) });
        case N.BINARY_EXPRESSION:
            return Object.hasOwn(NEGATED_COMPARISON, node.operator) ? withChanges(node, { operator: NEGATED_COMPARISON[node.operator] }) : not(node);
        default:
            return not(node);
    }
}

const not = operand => ({ type: N.LOGICAL_NOT, operator: "!", operand, location: operand.location });

export const anyOf = conditions => conditions.reduce((left, right) => ({
    type: N.LOGICAL_EXPRESSION, operator: "||", left, right, location: left.location
}));

// ---- Enteros

const ROUNDING = new Set([S.FLOOR, S.CEILING, S.TRUNCATE, S.ROUND]);

/** Si algo siempre es un entero. `isKnown` dice qué variables lo son. */
export function isInteger(node, isKnown) {
    const source = unwrapGroup(node);

    switch (source.type) {
        case N.NUMBER_LITERAL:
            return Number.isInteger(Number(source.value));
        case N.IDENTIFIER:
            return isKnown(source.name);
        case N.FUNCTION_CALL:
            return source.identifier.name === S.LENGTH || ROUNDING.has(source.identifier.name);
        case N.BINARY_EXPRESSION:
            return ["+", "-", "*"].includes(source.operator) && isInteger(source.left, isKnown) && isInteger(source.right, isKnown);
        default:
            return false;
    }
}

/** La diferencia entre los dos lados de una comparación, como suma de variables. También admite dividir entre un número. */
export function differenceOf({ left, right }) {
    const [first, second] = [left, right].map(side => toAffine(withoutDivision(side)));

    return first === null || second === null ? null : subtractAffine(first, second);
}

function withoutDivision(node) {
    const source = unwrapGroup(node);

    if (source.type !== N.BINARY_EXPRESSION) { return source; }

    const [left, right] = [source.left, source.right].map(withoutDivision);
    const divisor = right.type === N.NUMBER_LITERAL ? Number(right.value) : 0;

    return source.operator === "/" && divisor !== 0 ? withChanges(source, { operator: "*", left, right: number(1 / divisor, right) })
        : withChanges(source, { left, right });
}

/**
 * La misma comparación entre enteros, donde `a < b` es `a <= b - 1`. Lo que se redondea también se compara sin redondear:
 * `Piso(n / 2) < 1` es `n / 2 < 1`, que entre enteros es `n <= 1`.
 *
 * @param {any} node
 * @param {ReadonlySet<string>} names Las variables enteras.
 */
export function betweenIntegers(node, names) {
    if (node.type === N.LOGICAL_EXPRESSION) { return withChanges(node, { left: betweenIntegers(node.left, names), right: betweenIntegers(node.right, names) }); }
    if (node.type !== N.BINARY_EXPRESSION || node.operator !== "<" && node.operator !== ">") { return node; }

    const [lower, higher] = node.operator === "<" ? [S.FLOOR, S.CEILING] : [S.CEILING, S.FLOOR];
    const isKnown = name => names.has(name);
    const exact = withChanges(node, {
        left: isInteger(node.right, isKnown) ? withoutRounding(node.left, lower) : node.left,
        right: isInteger(node.left, isKnown) ? withoutRounding(node.right, higher) : node.right
    });
    const difference = differenceOf(exact);
    const scale = difference === null ? null : scaleToIntegers(difference, isKnown);

    if (scale === null) { return exact; }

    const terms = Object.entries(difference.coefficients).filter(([, value]) => value !== 0).map(([name, value]) => product(value * scale, name, node));
    const limit = -difference.constant * scale + (node.operator === "<" ? -1 : 1);

    return terms.length === 0 ? exact : withChanges(node, {
        operator: `${node.operator}=`, right: number(limit, node),
        left: terms.reduce((left, right) => ({ type: N.BINARY_EXPRESSION, operator: "+", left, right, location: node.location }))
    });
}

function withoutRounding(node, name) {
    const source = unwrapGroup(node);

    return source.type === N.FUNCTION_CALL && source.identifier.name === name ? source.arguments[0] : node;
}

const product = (value, name, node) => {
    const source = variableNamed(name, node);

    return value === 1 ? source : { type: N.BINARY_EXPRESSION, operator: "*", left: number(value, node), right: source, location: node.location };
};

/** `n`, o `Longitud(A)`. */
const variableNamed = (name, node) => {
    const array = lengthSymbolTarget(name);

    return array == null ? identifier(name, node) : call(S.LENGTH, [identifier(array, node)], node);
};

/** Por cuánto hay que multiplicar algo para que siempre sea un entero, o null si no se sabe. */
function scaleToIntegers({ coefficients, constant }, isKnown) {
    const terms = Object.entries(coefficients);

    if (!terms.every(([name]) => isKnown(name) || lengthSymbolTarget(name) != null)) { return null; }

    return [1, 2, 3, 4, 5, 6, 8, 10, 12, 16].find(count =>
        [constant, ...terms.map(([, value]) => value)].every(value => Number.isInteger(value * count))) ?? null;
}

/** Lo que distingue a una igualdad de otras: `n == 1`, `n - 1 == 0` y `n / 2 == 0.5` son la misma. Null, si no se sabe. */
export function equalityKey(node) {
    const difference = differenceOf(node);
    const terms = difference === null ? [] : Object.entries(difference.coefficients).filter(([, value]) => value !== 0).sort(([left], [right]) => left < right ? -1 : 1);

    return terms.length === 0 ? null : JSON.stringify([...terms.map(([name, value]) => [name, value / terms[0][1]]), difference.constant / terms[0][1]]);
}

// ---- De qué clase es algo

const never = ({ location }) => ({ type: N.BOOLEAN_LITERAL, value: "FALSE", location });

/** Si es una condición que nunca se cumple. */
export const isNever = node => node.type === N.BOOLEAN_LITERAL && node.value === "FALSE";

/** Si algo siempre es un número. */
function isNumber(node, isKnown) {
    const source = unwrapGroup(node);

    return isInteger(source, isKnown) || source.type === N.NUMBER_LITERAL ||
        source.type === N.BINARY_EXPRESSION && ["-", "*", "/", "%", "^", "+"].includes(source.operator) &&
        isNumber(source.left, isKnown) && isNumber(source.right, isKnown);
}

const KINDS = new Map([
    [S.IS_INTEGER, isInteger], [S.IS_NUMBER, isNumber], [S.IS_FINITE, isNumber],
    ...[S.IS_ARRAY, S.IS_STRING, S.IS_BOOLEAN].map(name => [name, (node, isKnown) => node.type === N.IDENTIFIER && isKnown(node.name)])
]);

/**
 * La condición con la que falla algo, sin lo que sólo comprueba de qué clase es un dato que recibe la función: se da por hecho que
 * es de ésa, como que un tamaño es un entero. De `no EsEntero(n) o n < 0` queda `n < 0`.
 *
 * @param {any} node
 * @param {ReadonlySet<string>} received Lo que recibe la función, si no lo cambia.
 */
export function withoutKinds(node, received) {
    const source = unwrapGroup(node);

    if (source.type === N.LOGICAL_NOT) {
        const inner = unwrapGroup(source.operand);
        const isKind = inner.type === N.FUNCTION_CALL ? KINDS.get(inner.identifier.name) : undefined;

        return isKind?.(inner.arguments[0], name => received.has(name)) ? never(node) : node;
    }
    if (source.type !== N.LOGICAL_EXPRESSION) { return node; }

    const [left, right] = [source.left, source.right].map(side => withoutKinds(side, received));

    if (left === source.left && right === source.right) { return node; }
    if (source.operator === "&&") { return isNever(left) || isNever(right) ? never(node) : node; }

    return isNever(left) ? right : isNever(right) ? left : withChanges(source, { left, right });
}

/** Una condición con otros valores en lugar de sus variables, o null si alguno no se puede poner donde está. */
export function withValues(node, values) {
    if (Array.isArray(node)) {
        const items = node.map(item => withValues(item, values));

        return items.includes(null) ? null : items;
    }
    if (node === null || typeof node !== "object") { return node; }
    if (node.type === N.IDENTIFIER) { return values.get(node.name) ?? node; }
    if (node.type === N.ACCESS) {
        const source = values.get(node.identifier.name) ?? node.identifier;
        const indexes = withValues(node.indexes, values);

        if (indexes === null) { return null; }
        if (source.type === N.IDENTIFIER) { return withChanges(node, { identifier: source, indexes }); }

        return source.type === N.ACCESS ? withChanges(source, { indexes: [...source.indexes, ...indexes] }) : null;
    }

    const changes = {};

    for (const [key, value] of Object.entries(node)) {
        if (key === "location" || value === null || typeof value !== "object" || node.type === N.FUNCTION_CALL && key === "identifier") { continue; }
        changes[key] = withValues(value, values);
        if (changes[key] === null) { return null; }
    }

    return withChanges(node, changes);
}
