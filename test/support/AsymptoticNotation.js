/**
 * Evaluación numérica de notaciones asintóticas para el banco de referencia
 * del analizador de complejidad.
 *
 * El analizador publica sus conclusiones como texto (`O(n log n)`,
 * `O(1.618034^n)`, `O(n + k)`). Este módulo interpreta ese texto y las
 * expectativas del catálogo con una gramática pequeña y las evalúa en escala
 * logarítmica natural: así pueden compararse órdenes exponenciales o
 * factoriales sin desbordar los números de punto flotante.
 *
 * Convenciones:
 * - `log`, `lg` y `ln` se evalúan como logaritmos acotados inferiormente por
 *   1 (`max(log_b x, 1)`), la convención habitual de las fórmulas de costo.
 * - `PISO`/`floor` y `TECHO`/`ceil` no cambian el orden y se tratan como la
 *   identidad.
 * - Una variable sin valor, una función desconocida o una resta negativa
 *   vuelven la expresión no verificable: nunca se inventa un resultado.
 */

const DEFAULT_LOG_BASE = 2;
// Pares de tamaños para la comparación simbólica, del más amplio al más
// estrecho. El primero separa órdenes cercanos como `log log n` y una
// constante; los siguientes se usan cuando los logaritmos son tan grandes
// (exponenciales, factoriales) que un factor polinómico se perdería en el
// redondeo de punto flotante. Las bases exponenciales deben escribirse con el
// mismo redondeo que el analizador (`1.618034^n`).
const COMPARISON_SIZE_PAIRS = Object.freeze([
    Object.freeze([2 ** 10, 2 ** 100]),
    Object.freeze([2 ** 8, 2 ** 40]),
    Object.freeze([2 ** 6, 2 ** 20]),
    Object.freeze([2 ** 4, 2 ** 10])
]);
const PRECISE_MAGNITUDE = 1e12;
const COMPARISON_TOLERANCE = 0.35;

export class AsymptoticNotationError extends Error {
    constructor(message) {
        super(message);
        this.name = "AsymptoticNotationError";
    }
}

/**
 * Interpreta una notación (`O(...)`, `Θ(...)`, `Ω(...)` o la expresión sola).
 *
 * @param {string} text
 * @returns {{ source: string, expression: object }}
 */
export function parseAsymptoticNotation(text) {
    const body = unwrapNotation(String(text ?? ""));

    if (body == null) {
        throw new AsymptoticNotationError(
            `La notación «${text}» no tiene un orden conocido.`
        );
    }

    const parser = new NotationParser(tokenize(body));
    const expression = parser.parseExpression();

    parser.expectEnd();

    return Object.freeze({
        source: body,
        expression
    });
}

/**
 * Igual que `parseAsymptoticNotation`, pero devuelve `null` si la notación es
 * desconocida (`O(?)`) o no puede interpretarse.
 */
export function tryParseAsymptoticNotation(text) {
    try {
        return parseAsymptoticNotation(text);
    } catch (error) {
        if (error instanceof AsymptoticNotationError) {
            return null;
        }

        throw error;
    }
}

/**
 * Logaritmo natural del valor de la notación para unas variables dadas.
 * Devuelve `NaN` cuando el valor no puede determinarse.
 *
 * @param {{ expression: object }} notation
 * @param {Record<string, number>} variables
 */
export function evaluateLogGrowth(notation, variables) {
    try {
        return evaluate(notation.expression, variables);
    } catch (error) {
        if (error instanceof AsymptoticNotationError) {
            return Number.NaN;
        }

        throw error;
    }
}

/**
 * Compara el crecimiento de dos notaciones entre dos tamaños muy grandes.
 * Las constantes multiplicativas se cancelan en la diferencia de cocientes.
 *
 * @param {{ expression: object }} left
 * @param {{ expression: object }} right
 * @param {(size: number) => Record<string, number>} variablesAt
 * @returns {{ comparison: -1 | 0 | 1 | null, difference: number }}
 *   `1` si `left` crece asintóticamente más rápido, `-1` si más lento y `0`
 *   si ambos tienen el mismo orden. `null` si no pudo determinarse.
 */
export function compareAsymptoticGrowth(
    left,
    right,
    variablesAt,
    {
        sizePairs = COMPARISON_SIZE_PAIRS,
        tolerance = COMPARISON_TOLERANCE
    } = {}
) {
    let difference = Number.NaN;

    for (const [small, large] of sizePairs) {
        const values = [
            evaluateLogGrowth(left, variablesAt(large)),
            evaluateLogGrowth(right, variablesAt(large)),
            evaluateLogGrowth(left, variablesAt(small)),
            evaluateLogGrowth(right, variablesAt(small))
        ];

        difference = (values[0] - values[1]) - (values[2] - values[3]);

        if (
            values.every(value =>
                Number.isFinite(value) &&
                Math.abs(value) <= PRECISE_MAGNITUDE
            )
        ) {
            break;
        }
    }

    if (!Number.isFinite(difference)) {
        return {
            comparison: null,
            difference
        };
    }

    return {
        comparison:
            difference > tolerance
                ? 1
                : difference < -tolerance
                    ? -1
                    : 0,
        difference
    };
}

function unwrapNotation(text) {
    let body = text.trim();
    const wrapped = /^(?:O|Θ|Ω|o|ω|Theta|Omega)\s*\((.*)\)$/su.exec(body);

    if (wrapped != null && balancedParentheses(wrapped[1])) {
        body = wrapped[1].trim();
    }

    if (body === "" || body.includes("?")) {
        return null;
    }

    return body;
}

function balancedParentheses(text) {
    let depth = 0;

    for (const character of text) {
        if (character === "(") {
            depth += 1;
        } else if (character === ")") {
            depth -= 1;

            if (depth < 0) {
                return false;
            }
        }
    }

    return depth === 0;
}

// ---------------------------------------------------------------------------
// Léxico
// ---------------------------------------------------------------------------

const TOKEN_PATTERN =
    /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z][A-Za-z0-9_]*)|(√|·|×|\*|\/|\+|-|\^|!|\(|\)|,))/uy;

function tokenize(text) {
    const tokens = [];

    TOKEN_PATTERN.lastIndex = 0;

    while (TOKEN_PATTERN.lastIndex < text.length) {
        const start = TOKEN_PATTERN.lastIndex;

        if (/^\s*$/u.test(text.slice(start))) {
            break;
        }

        const match = TOKEN_PATTERN.exec(text);

        if (match == null) {
            throw new AsymptoticNotationError(
                `Símbolo no reconocido en «${text}» (posición ${start}).`
            );
        }

        if (match[1] != null) {
            tokens.push({ type: "number", value: Number(match[1]) });
        } else if (match[2] != null) {
            tokens.push({ type: "identifier", value: match[2] });
        } else {
            tokens.push({ type: "symbol", value: match[3] });
        }
    }

    return tokens;
}

// ---------------------------------------------------------------------------
// Sintaxis
// ---------------------------------------------------------------------------

const LOGARITHM = /^(log|lg|ln)(?:_(\d+(?:\.\d+)?|e))?$/u;
const KNOWN_FUNCTIONS = new Set([
    "sqrt",
    "floor",
    "ceil",
    "PISO",
    "TECHO",
    "abs",
    "min",
    "max"
]);

class NotationParser {
    constructor(tokens) {
        this.tokens = tokens;
        this.index = 0;
    }

    peek() {
        return this.tokens[this.index] ?? null;
    }

    next() {
        const token = this.peek();

        this.index += 1;

        return token;
    }

    isSymbol(value) {
        const token = this.peek();

        return token?.type === "symbol" && token.value === value;
    }

    consumeSymbol(value) {
        if (!this.isSymbol(value)) {
            throw new AsymptoticNotationError(
                `Se esperaba «${value}».`
            );
        }

        this.index += 1;
    }

    expectEnd() {
        if (this.peek() != null) {
            throw new AsymptoticNotationError(
                `Sobra «${this.peek().value}» al final de la notación.`
            );
        }
    }

    parseExpression() {
        let left = this.parseTerm();

        while (this.isSymbol("+") || this.isSymbol("-")) {
            const operator = this.next().value;
            const right = this.parseTerm();

            left = {
                kind: operator === "+" ? "add" : "subtract",
                left,
                right
            };
        }

        return left;
    }

    parseTerm() {
        let left = this.parsePower();

        for (;;) {
            if (
                this.isSymbol("*") ||
                this.isSymbol("·") ||
                this.isSymbol("×")
            ) {
                this.next();
                left = {
                    kind: "multiply",
                    left,
                    right: this.parsePower()
                };
                continue;
            }

            if (this.isSymbol("/")) {
                this.next();
                left = {
                    kind: "divide",
                    left,
                    right: this.parsePower()
                };
                continue;
            }

            if (this.startsFactor()) {
                left = {
                    kind: "multiply",
                    left,
                    right: this.parsePower()
                };
                continue;
            }

            return left;
        }
    }

    startsFactor() {
        const token = this.peek();

        return (
            token != null &&
            (
                token.type === "number" ||
                token.type === "identifier" ||
                (
                    token.type === "symbol" &&
                    (token.value === "(" || token.value === "√")
                )
            )
        );
    }

    parsePower() {
        const base = this.parseUnary();

        if (this.isSymbol("^")) {
            this.next();

            return {
                kind: "power",
                base,
                exponent: this.parseSignedPower()
            };
        }

        return base;
    }

    parseSignedPower() {
        if (this.isSymbol("-")) {
            this.next();

            return {
                kind: "negate",
                value: this.parsePower()
            };
        }

        return this.parsePower();
    }

    parseUnary() {
        const token = this.peek();

        if (token == null) {
            throw new AsymptoticNotationError(
                "La notación termina de forma inesperada."
            );
        }

        if (token.type === "symbol" && token.value === "√") {
            this.next();

            return {
                kind: "sqrt",
                value: this.parseUnary()
            };
        }

        if (
            token.type === "identifier" &&
            LOGARITHM.test(token.value)
        ) {
            return this.parseLogarithm();
        }

        return this.parsePostfix(this.parseAtom());
    }

    parseLogarithm() {
        const [, name, explicitBase] =
            LOGARITHM.exec(this.next().value);
        const base =
            name === "ln" || explicitBase === "e"
                ? Math.E
                : explicitBase != null
                    ? Number(explicitBase)
                    : DEFAULT_LOG_BASE;
        let exponent = 1;

        // `log^2 n` significa `(log n)^2`.
        if (
            this.isSymbol("^") &&
            this.tokens[this.index + 1]?.type === "number"
        ) {
            this.next();
            exponent = this.next().value;
        }

        const argument = this.isSymbol("(")
            ? this.parseParenthesized()
            : this.parseUnary();
        const logarithm = {
            kind: "log",
            base,
            value: argument
        };

        return exponent === 1
            ? logarithm
            : {
                kind: "power",
                base: logarithm,
                exponent: { kind: "number", value: exponent }
            };
    }

    parseParenthesized() {
        this.consumeSymbol("(");

        const expression = this.parseExpression();

        this.consumeSymbol(")");

        return expression;
    }

    parseAtom() {
        const token = this.next();

        if (token?.type === "number") {
            return { kind: "number", value: token.value };
        }

        if (token?.type === "identifier") {
            if (!this.isSymbol("(")) {
                return { kind: "variable", name: token.value };
            }

            if (!KNOWN_FUNCTIONS.has(token.value)) {
                throw new AsymptoticNotationError(
                    `La función «${token.value}» no forma parte de la notación asintótica evaluable.`
                );
            }

            this.consumeSymbol("(");

            const args = [this.parseExpression()];

            while (this.isSymbol(",")) {
                this.next();
                args.push(this.parseExpression());
            }

            this.consumeSymbol(")");

            return {
                kind: "call",
                name: token.value,
                args
            };
        }

        if (token?.type === "symbol" && token.value === "(") {
            this.index -= 1;

            return this.parseParenthesized();
        }

        throw new AsymptoticNotationError(
            `Símbolo inesperado «${token?.value ?? "fin"}».`
        );
    }

    parsePostfix(atom) {
        let value = atom;

        while (this.isSymbol("!")) {
            this.next();
            value = { kind: "factorial", value };
        }

        return value;
    }
}

// ---------------------------------------------------------------------------
// Evaluación en escala logarítmica
// ---------------------------------------------------------------------------

function evaluate(node, variables) {
    switch (node.kind) {
        case "number":
            return logOfNumber(node.value);
        case "variable": {
            if (!Object.hasOwn(variables, node.name)) {
                throw new AsymptoticNotationError(
                    `La variable «${node.name}» no tiene valor.`
                );
            }

            return logOfNumber(Number(variables[node.name]));
        }
        case "add":
            return logSum(
                evaluate(node.left, variables),
                evaluate(node.right, variables)
            );
        case "subtract":
            return logDifference(
                evaluate(node.left, variables),
                evaluate(node.right, variables)
            );
        case "multiply":
            return (
                evaluate(node.left, variables) +
                evaluate(node.right, variables)
            );
        case "divide":
            return (
                evaluate(node.left, variables) -
                evaluate(node.right, variables)
            );
        case "negate":
            throw new AsymptoticNotationError(
                "Los exponentes negativos no se evalúan."
            );
        case "power": {
            const base = evaluate(node.base, variables);
            const exponent = Math.exp(
                evaluate(node.exponent, variables)
            );

            if (base === -Infinity) {
                return exponent === 0 ? 0 : -Infinity;
            }

            return exponent * base;
        }
        case "sqrt":
            return evaluate(node.value, variables) / 2;
        case "log": {
            // log_b(x) = ln(x) / ln(b); el argumento ya está en escala ln.
            const logarithm =
                evaluate(node.value, variables) /
                Math.log(node.base);

            return Math.log(Math.max(logarithm, 1));
        }
        case "factorial":
            return logFactorial(
                Math.exp(evaluate(node.value, variables))
            );
        case "call":
            return evaluateCall(node, variables);
        default:
            throw new AsymptoticNotationError(
                `Nodo desconocido ${node.kind}.`
            );
    }
}

function evaluateCall(node, variables) {
    const values = node.args.map(argument =>
        evaluate(argument, variables)
    );

    switch (node.name) {
        case "sqrt":
            return values[0] / 2;
        case "min":
            return Math.min(...values);
        case "max":
            return Math.max(...values);
        default:
            // floor, ceil, PISO, TECHO y abs conservan el orden.
            return values[0];
    }
}

function logOfNumber(value) {
    if (!Number.isFinite(value) || value < 0) {
        throw new AsymptoticNotationError(
            `El valor ${value} no es una magnitud válida.`
        );
    }

    return value === 0 ? -Infinity : Math.log(value);
}

function logSum(left, right) {
    if (left === -Infinity) {
        return right;
    }

    if (right === -Infinity) {
        return left;
    }

    const high = Math.max(left, right);

    return high + Math.log1p(Math.exp(Math.min(left, right) - high));
}

function logDifference(left, right) {
    if (right === -Infinity) {
        return left;
    }

    if (!(left > right)) {
        throw new AsymptoticNotationError(
            "La resta no produce una magnitud positiva."
        );
    }

    return left + Math.log1p(-Math.exp(right - left));
}

/**
 * ln(x!) mediante la aproximación de Stirling con corrección; exacta para
 * valores pequeños.
 */
function logFactorial(value) {
    if (!Number.isFinite(value)) {
        return Infinity;
    }

    const x = Math.max(0, value);

    if (x < 20) {
        let result = 0;

        for (let factor = 2; factor <= Math.round(x); factor += 1) {
            result += Math.log(factor);
        }

        return result;
    }

    return (
        x * Math.log(x) -
        x +
        0.5 * Math.log(2 * Math.PI * x) +
        1 / (12 * x)
    );
}
