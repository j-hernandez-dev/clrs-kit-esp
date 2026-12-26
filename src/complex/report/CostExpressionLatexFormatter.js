import { CostExpressionKind as Kind, requireCostExpression } from "../algebra/CostExpression.js";
import { displayExponent, displayNumber, signedTerms, withSign } from "../algebra/CostExpressionNotation.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { withoutInternalMark } from "../algebra/InternalNameMark.js";
import { readableNames } from "../algebra/ReadableNames.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";

/**
 * Fórmula de un costo en LaTeX para KaTeX. Conserva la estructura que produjo el
 * analizador, sin reglas de simplificación, y toma las mismas decisiones que su
 * texto (ver `CostExpressionNotation.js`).
 *
 * @param {object} expression
 * @param {import("../algebra/ReadableNames.js").ReadableNames} [names] Los de todas
 *   las fórmulas que se muestran juntas.
 */
export function formatCostExpressionLatex(expression, names = readableNames(requireCostExpression(expression))) {
    return format(names.read(requireCostExpression(expression)));
}

function format(expression) {
    switch (expression.kind) {
        case Kind.CONSTANT:
            return scientific(displayNumber(expression.value));
        case Kind.SYMBOL:
            return nameLatex(expression.name);
        case Kind.SUM:
        case Kind.DIFFERENCE:
            return formatTerms(signedTerms(expression));
        case Kind.SUMMATION:
            return `\\sum_{${lowerLimit(expression)}}^{${format(expression.upper)}} ${operand(expression.term, FACTOR)}`;
        case Kind.PRODUCT:
            return formatProduct(expression);
        case Kind.QUOTIENT: {
            const { negative, expression: { numerator, denominator } } = withSign(expression);

            return `${negative ? "-" : ""}\\frac{${format(numerator)}}{${format(denominator)}}`;
        }
        case Kind.GROUP:
            return parenthesized(format(expression.expression));
        case Kind.POWER:
            return `{${powerBase(expression.base)}}^{${exponentLatex(expression.exponent)}}`;
        case Kind.LOGARITHM:
            return `\\log${expression.base == null ? "" : `_{${format(expression.base)}}`}` +
                parenthesized(format(expression.argument));
        case Kind.FACTORIAL:
            return `${powerBase(expression.argument)}!`;
        case Kind.CALL:
            return formatCall(expression);
        case Kind.MAXIMUM:
            return `\\max${parenthesized(list(expression.expressions))}`;
        case Kind.MINIMUM:
            return `\\min${parenthesized(list(expression.expressions))}`;
        case Kind.EQUATION:
        case Kind.RECURRENCE:
            return `${format(expression.left)} = ${format(expression.right)}`;
        case Kind.RAW:
            return `\\text{${escapeText(expression.value)}}`;
        default:
            return "\\text{?}";
    }
}

// Lo que va entre paréntesis según el sitio que ocupa.
const EQUATIONS = [Kind.EQUATION, Kind.RECURRENCE];
const SUMS = [Kind.SUM, Kind.DIFFERENCE, ...EQUATIONS];
const FACTOR = new Set([...SUMS, Kind.SUMMATION]);
const SUBTRACTED = new Set(SUMS);
const ADDED = new Set(EQUATIONS);
const PLAIN_BASE = new Set([Kind.CONSTANT, Kind.SYMBOL, Kind.CALL]);

function parenthesized(latex) {
    return `\\left(${latex}\\right)`;
}

function operand(expression, grouped) {
    return grouped.has(expression.kind)
        ? parenthesized(format(expression))
        : format(expression);
}

function list(expressions) {
    return expressions.map(format).join(", ");
}

function formatTerms(terms) {
    if (terms.length === 0) {
        return "0";
    }

    return terms.map(({ negative, expression }, index) => {
        const latex = operand(expression, negative ? SUBTRACTED : ADDED);

        return index === 0
            ? `${negative ? "-" : ""}${latex}`
            : ` ${negative ? "-" : "+"} ${latex}`;
    }).join("");
}

function formatProduct(expression) {
    const { negative, expression: magnitude } = withSign(expression);
    const factors = magnitude.kind === Kind.PRODUCT ? magnitude.factors : [magnitude];
    const latex = factors.map((factor, index) => {
        const text = operand(factor, FACTOR);

        return index > 0 && text.startsWith("-") ? parenthesized(text) : text;
    });

    return `${negative ? "-" : ""}${latex.length === 0 ? "1" : latex.join(" \\cdot ")}`;
}

function lowerLimit({ index, lower, step }) {
    const start = `${nameLatex(index)}=${format(lower)}`;

    return step === 1
        ? start
        : `\\substack{${start} \\\\ \\text{paso } ${step}}`;
}

function formatCall({ name, args }) {
    switch (name) {
        case InternalCall.FLOOR:
            return `\\left\\lfloor ${list(args)}\\right\\rfloor`;
        case InternalCall.CEILING:
            return `\\left\\lceil ${list(args)}\\right\\rceil`;
        case InternalCall.ROW_WIDTH:
            return `${nameLatex(S.LENGTH)}${parenthesized(`${format(args[0])}\\left[${format(args[1])}\\right]`)}`;
        default:
            return `${nameLatex(name)}${parenthesized(list(args))}`;
    }
}

function powerBase(expression) {
    const latex = format(expression);

    return PLAIN_BASE.has(expression.kind) && !latex.startsWith("-")
        ? latex
        : parenthesized(latex);
}

function exponentLatex(exponent) {
    return exponent.kind === Kind.CONSTANT
        ? scientific(displayExponent(exponent.value))
        : format(exponent);
}

function scientific(number) {
    return number.replace(/e\+?(-?\d+)$/u, " \\cdot 10^{$1}");
}

const SHORT_NAME = /^\p{L}\d*'*$/u;
const LONG_NAME = /[\p{L}_][\p{L}\p{N}_]*'*/gu;
const BOUNDED_VALUE = /^⟨(.+)⟩(?:_(.+))?$/u;
/** El nombre de una medida se forma con otros: `Longitud(A)`, `Longitud(M[i])`. */
const COMPOSED_NAME = /^[\p{L}\p{N}_'()[\]]+$/u;

/** Un nombre de una letra va en cursiva, como una variable, y los demás, en redonda. */
function nameLatex(value) {
    const text = withoutInternalMark(String(value));

    if (SHORT_NAME.test(text)) {
        return text;
    }

    const bounded = BOUNDED_VALUE.exec(text);

    if (bounded != null) {
        const [, name, moment] = bounded;

        return `\\langle ${nameLatex(name)} \\rangle${moment == null ? "" : `_{${moment}}`}`;
    }

    if (COMPOSED_NAME.test(text)) {
        return text.replace(LONG_NAME, name => SHORT_NAME.test(name) ? name : upright(name));
    }

    return upright(text);
}

function upright(text) {
    // En modo matemático un espacio sin escapar no se dibuja.
    return `\\mathrm{${escapeText(text).replaceAll(" ", "\\ ")}}`;
}

const ESCAPED = Object.freeze({
    "\\": "\\textbackslash{}",
    "{": "\\{",
    "}": "\\}",
    "_": "\\_",
    "%": "\\%",
    "#": "\\#",
    "&": "\\&",
    "$": "\\$"
});

function escapeText(value) {
    return String(value).replace(/[\\{}_%#&$]/gu, character => ESCAPED[character]);
}
