import {
    ComplexAnalysisError
} from "../../errors/ComplexAnalysisError.js";
import { memoizeByIdentity } from "./IdentityMemo.js";

export const CostExpressionKind =
    Object.freeze({
        CONSTANT: "constant",
        SYMBOL: "symbol",
        SUM: "sum",
        SUMMATION: "summation",
        DIFFERENCE: "difference",
        PRODUCT: "product",
        QUOTIENT: "quotient",
        GROUP: "group",
        POWER: "power",
        LOGARITHM: "logarithm",
        FACTORIAL: "factorial",
        CALL: "call",
        MINIMUM: "minimum",
        MAXIMUM: "maximum",
        EQUATION: "equation",
        RECURRENCE: "recurrence",
        UNKNOWN: "unknown",
        RAW: "raw"
    });

const COST_EXPRESSION_KINDS =
    new Set(
        Object.values(
            CostExpressionKind
        )
    );

// Expresiones ya creadas, por su estructura. Al llenarse se vacía: sólo se
// pierde compartir con las anteriores.
const MAX_SHARED = 50_000;
const shared = new Map();
const identities = new WeakMap();
let lastIdentity = 0;

/**
 * Crea la representación interna e inmutable de una expresión de costo.
 *
 * Dos expresiones con la misma estructura son el mismo objeto. El análisis las
 * repite miles de veces, y así lo que se calcula de una vale para todas (ver
 * `memoizeByIdentity`).
 *
 * @param {string} kind
 * @param {object} [properties] Siempre los mismos, en el mismo orden, para cada clase.
 * @param {object|null} [owner] Con un dueño sólo se comparte con otras del mismo:
 *   distingue expresiones iguales a las que se asocia información distinta.
 * @returns {Readonly<object>}
 */
export function createCostExpression(kind, properties = {}, owner = null) {
    if (!COST_EXPRESSION_KINDS.has(kind)) {
        throw invalidCostExpression(
            `Unknown cost expression kind: ${kind}.`
        );
    }

    let key = owner == null ? kind : `${kind}@${identityOf(owner)}`;

    for (const name in properties) {
        key += `|${structureOf(properties[name])}`;
    }

    const known = shared.get(key);

    if (known !== undefined) {
        return known;
    }

    const expression = { kind };

    for (const [name, value] of Object.entries(properties)) {
        expression[name] = Array.isArray(value) ? Object.freeze([...value]) : value;
    }

    if (shared.size >= MAX_SHARED) {
        shared.clear();
    }

    shared.set(key, Object.freeze(expression));

    return expression;
}

/**
 * Ejecuta un trabajo completo (analizar un programa, presentar su costo) y olvida
 * al terminar las expresiones que compartió: no quedan en memoria nombres ni
 * costos del documento.
 *
 * @template Result
 * @param {() => Result} work
 * @returns {Result}
 */
export function sharingExpressions(work) {
    try {
        return work();
    } finally {
        shared.clear();
    }
}

/** Número que identifica un objeto mientras exista. */
function identityOf(value) {
    let identity = identities.get(value);

    if (identity === undefined) {
        identity = ++lastIdentity;
        identities.set(value, identity);
    }

    return identity;
}

function structureOf(value) {
    if (Array.isArray(value)) {
        return `[${value.map(structureOf).join(",")}]`;
    }

    if (value !== null && typeof value === "object") {
        return `#${identityOf(value)}`;
    }

    // La longitud separa un texto de lo que lo sigue, contenga lo que contenga.
    return typeof value === "string"
        ? `${value.length}"${value}`
        : `:${Object.is(value, -0) ? "-0" : value}`;
}

export function isCostExpression(value) {
    return (
        value != null &&
        typeof value === "object" &&
        COST_EXPRESSION_KINDS.has(
            value.kind
        )
    );
}

export function requireCostExpression(
    value,
    dependency = "costExpression"
) {
    if (!isCostExpression(value)) {
        throw invalidCostExpression(
            `${dependency} must be a valid cost expression.`
        );
    }

    return value;
}

/**
 * Texto que identifica la estructura de una expresión.
 */
export function costExpressionKey(expression) {
    requireCostExpression(expression);

    return serialize(expression);
}

// El mismo texto que JSON.stringify, pero reutiliza el de las partes.
const serialize = memoizeByIdentity(expression => {
    const fields = [];

    for (const [name, value] of Object.entries(expression)) {
        const text = serializeValue(value);

        if (text !== undefined) {
            fields.push(`${JSON.stringify(name)}:${text}`);
        }
    }

    return `{${fields.join(",")}}`;
});

function serializeValue(value) {
    if (isCostExpression(value)) {
        return serialize(value);
    }

    return Array.isArray(value)
        ? `[${value.map(item => serializeValue(item) ?? "null").join(",")}]`
        : JSON.stringify(value);
}

function invalidCostExpression(message) {
    return new ComplexAnalysisError(
        message,
        null,
        {
            code:
                "CLRS_INVALID_COST_EXPRESSION"
        }
    );
}
