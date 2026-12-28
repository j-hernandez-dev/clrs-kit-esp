import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { CostExpressionKind as Kind, requireCostExpression } from "./CostExpression.js";
import { displayExponent, displayNumber, signedTerms, withSign } from "./CostExpressionNotation.js";
import { InternalCall } from "./InternalCall.js";
import { mentionsUnknownValue, withoutInternalMark } from "./InternalNameMark.js";
import { readableNames } from "./ReadableNames.js";

/**
 * Texto de un costo para el usuario, con los nombres del programa.
 *
 * @param {object} expression
 * @param {import("./ReadableNames.js").ReadableNames|null} [names] Los de todas las
 *   expresiones que se muestran junto a ésta.
 */
export function formatCostExpression(expression, names = null) {
    requireCostExpression(expression);

    if (names == null) {
        const text = format(expression);

        // Casi ninguna usa nombres del analizador, y su propio texto lo dice.
        if (!ANALYSIS_NAME.test(text) && !mentionsUnknownValue(text)) {
            return withoutInternalMark(text);
        }
    }

    return withoutInternalMark(format((names ?? readableNames(expression)).read(expression)));
}

const ANALYSIS_NAME = new RegExp(`#|${InternalCall.EXIT_VALUE}\\(`, "u");

/** Nombre de una medida como `Longitud(A)`: distingue los nombres internos. */
export function costExpressionName(expression) {
    return format(requireCostExpression(expression));
}

function format(expression) {
    switch (expression.kind) {
        case Kind.CONSTANT:
            return displayNumber(expression.value);
        case Kind.SYMBOL:
            return expression.name;
        case Kind.SUM:
        case Kind.DIFFERENCE:
            return formatTerms(signedTerms(expression));
        case Kind.SUMMATION:
            return formatSummation(expression);
        case Kind.PRODUCT:
            return formatProduct(expression);
        case Kind.QUOTIENT:
            return formatQuotient(expression);
        case Kind.GROUP:
            return `(${format(expression.expression)})`;
        case Kind.POWER:
            return `${operand(expression.base, POWER_BASE)}^${formatExponent(expression.exponent)}`;
        case Kind.LOGARITHM:
            return `log${expression.base == null ? "" : `_${operand(expression.base, LOGARITHM_ARGUMENT)}`} ` +
                operand(expression.argument, LOGARITHM_ARGUMENT);
        case Kind.FACTORIAL:
            return `${operand(expression.argument, POWER_BASE)}!`;
        case Kind.CALL:
            return formatCall(expression);
        case Kind.MAXIMUM:
            return `max(${list(expression.expressions)})`;
        case Kind.MINIMUM:
            return `min(${list(expression.expressions)})`;
        case Kind.EQUATION:
        case Kind.RECURRENCE:
            return `${format(expression.left)} = ${format(expression.right)}`;
        case Kind.UNKNOWN:
            return expression.reason ? `? (${expression.reason})` : "?";
        case Kind.RAW:
            return expression.value;
        default:
            return "?";
    }
}

// Lo que va entre paréntesis según el sitio que ocupa.
const EQUATIONS = [Kind.EQUATION, Kind.RECURRENCE];
const SUMS = [Kind.SUM, Kind.DIFFERENCE, ...EQUATIONS];
const FACTOR = new Set([...SUMS, Kind.QUOTIENT, Kind.SUMMATION]);
const NUMERATOR = new Set([...SUMS, Kind.SUMMATION]);
const DENOMINATOR = new Set([...NUMERATOR, Kind.PRODUCT, Kind.QUOTIENT]);
const LOGARITHM_ARGUMENT = new Set([...SUMS, Kind.PRODUCT, Kind.QUOTIENT]);
const POWER_BASE = new Set([...DENOMINATOR, Kind.POWER, Kind.LOGARITHM]);
const SUBTRACTED = new Set(SUMS);
const ADDED = new Set(EQUATIONS);

function operand(expression, grouped) {
    const text = format(expression);

    return grouped.has(expression.kind) || (grouped === POWER_BASE && text.startsWith("-"))
        ? `(${text})`
        : text;
}

function list(expressions) {
    return expressions.map(format).join(", ");
}

function formatTerms(terms) {
    if (terms.length === 0) {
        return "0";
    }

    return terms.map(({ negative, expression }, index) => {
        const text = operand(expression, negative ? SUBTRACTED : ADDED);

        return index === 0
            ? `${negative ? "-" : ""}${text}`
            : ` ${negative ? "-" : "+"} ${text}`;
    }).join("");
}

function formatSummation({ index, lower, upper, term, step }) {
    return `Σ[${index}=${format(lower)}..${format(upper)}${step === 1 ? "" : `; paso ${step}`}] ` +
        operand(term, FACTOR);
}

function formatQuotient(expression) {
    const { negative, expression: { numerator, denominator } } = withSign(expression);

    return `${negative ? "-" : ""}${operand(numerator, NUMERATOR)} / ${operand(denominator, DENOMINATOR)}`;
}

function formatExponent(exponent) {
    if (exponent.kind !== Kind.CONSTANT) {
        return operand(exponent, POWER_BASE);
    }

    const text = displayExponent(exponent.value);

    return text.includes("/") ? `(${text})` : text;
}

function formatCall({ name, args }) {
    switch (name) {
        case InternalCall.FLOOR:
            return `⌊${list(args)}⌋`;
        case InternalCall.CEILING:
            return `⌈${list(args)}⌉`;
        case InternalCall.ROW_WIDTH:
            return `${S.LENGTH}(${format(args[0])}[${format(args[1])}])`;
        default:
            return `${name}(${list(args)})`;
    }
}

function formatProduct(expression) {
    const { negative, expression: magnitude } = withSign(expression);
    const factors = magnitude.kind === Kind.PRODUCT ? magnitude.factors : [magnitude];
    let result = negative ? "-" : "";
    let previous = null;

    factors.forEach((factor, index) => {
        const next = { factor, text: factorText(factor, index, index === factors.length - 1) };

        result += (previous == null ? "" : separator(previous, next)) + next.text;
        previous = next;
    });

    return factors.length === 0 ? "1" : result;
}

function factorText(factor, index, isLast) {
    const text = operand(factor, FACTOR);
    // `log n c` se leería como el logaritmo de `n c`.
    const isOpen = factor.kind === Kind.LOGARITHM && !isLast;

    return isOpen || (index > 0 && text.startsWith("-")) ? `(${text})` : text;
}

const SPACED = new Set([Kind.LOGARITHM, Kind.MAXIMUM, Kind.MINIMUM, Kind.UNKNOWN]);

/**
 * Los factores se juntan (`2nc`) salvo que se fueran a leer como otra cosa: un
 * nombre distinto (`base·altura`), otro número (`n·2`) o un exponente más largo
 * (`n^2·c`).
 */
function separator(previous, next) {
    if (/^\d/u.test(next.text) || [Kind.POWER, Kind.FACTORIAL].includes(previous.factor.kind)) {
        return "·";
    }

    if (previous.factor.kind === Kind.UNKNOWN || (SPACED.has(next.factor.kind) && !next.text.startsWith("("))) {
        return " ";
    }

    return isLongName(previous.factor) || (startsWithName(next) && previous.factor.kind !== Kind.CONSTANT)
        ? "·"
        : "";
}

function startsWithName({ factor, text }) {
    return isLongName(factor) || (factor.kind === Kind.CALL && !/^[⌊⌈]/u.test(text));
}

/** Un nombre de varias letras, o de una y su línea: `⟨i⟩_5`. */
function isLongName({ kind, name }) {
    return kind === Kind.SYMBOL && /^[\p{L}_].|_\d+$/u.test(withoutInternalMark(name));
}
