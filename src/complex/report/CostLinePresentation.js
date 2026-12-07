import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import {
    displayCostExpression,
    displayKey,
    formatInlineCost
} from "../algebra/CostExpressionDisplay.js";
import {
    describeScenarioBounds,
    formatScenarioBoundsInline,
    shortCode
} from "./ScenarioBounds.js";

const NO_WITNESS = "none";
const PLACEHOLDER = "vueltas__";
const AFTER_FACTOR = /(?<=[\w)])vueltas__/gu;
const CONTROL_TYPES = new Set([
    "IfStatement",
    "ElseIfStatement",
    "ElseStatement",
    "WhileStatement",
    "ForStatement"
]);
const LOOP_TYPES = new Set([
    "WhileStatement",
    "ForStatement"
]);

/**
 * Costo en línea de cada instrucción, con el texto que se muestra junto al
 * código y una explicación para el hover.
 *
 * - La cabecera de una función muestra las conclusiones de sus escenarios
 *   (`Θ(1) │ Θ(n²)`), tomadas de `describeScenarioBounds`, la misma fuente
 *   que el informe.
 * - Cada instrucción muestra su costo. Si toda ejecución no cuesta lo mismo,
 *   muestra `mejor │ peor` con las cotas de toda ejecución.
 * - Un ciclo cuyas vueltas dependen de los datos escribe su costo con `t_j`
 *   (vueltas en cada iteración del ciclo `para j` que lo contiene), como en
 *   CLRS: `c + 3c t_j, t_j = 0 │ max(0, j)`.
 * - Un costo desconocido se muestra como `?` con un código breve.
 *
 * @returns {Array<{ line: number, text: string, hover: string, kind: string }>}
 *   `line` empieza en 0.
 */
export function presentCostLines(costReport) {
    const lines = [];

    visit(costReport?.statementsCost ?? [], {
        report: costReport,
        oracles: null,
        loopVariables: []
    }, lines);

    return lines;
}

function visit(nodes, context, lines) {
    for (const node of nodes) {
        const isFunction = node.type === "FunctionDeclaration";
        const isControl = CONTROL_TYPES.has(node.type);
        const isLeaf =
            !Array.isArray(node.instructions) ||
            node.instructions.length === 0;
        const scope = isFunction
            ? {
                ...context,
                oracles: node.executionOracles ?? null,
                loopVariables: []
            }
            : context;

        if (isFunction) {
            const line = presentFunctionLine(node, scope);

            if (line != null) {
                lines.push(line);
            }
        } else if (isControl || isLeaf) {
            lines.push(
                presentStatementLine(
                    node,
                    scope,
                    isControl
                        ? node.location.startLine - 1
                        : node.location.endLine - 1
                )
            );
        }

        if (Array.isArray(node.instructions)) {
            visit(
                node.instructions,
                typeof node.controlVariable === "string" &&
                    node.type === "ForStatement"
                    ? {
                        ...scope,
                        loopVariables: [
                            ...scope.loopVariables,
                            node.controlVariable
                        ]
                    }
                    : scope,
                lines
            );
        }
    }
}

function presentFunctionLine(node, context) {
    const bounds = describeScenarioBounds(node);

    if (bounds == null) {
        return null;
    }

    const name = String(
        node.functionCostSummary?.name ?? "función"
    ).replace(/^T/u, "");
    const reasons = reasonsWithin(context.report, node);
    const hover = [
        `**${name}**: mejor caso ${bounds.best.notation}, peor caso ${bounds.worst.notation}.`,
        "",
        ...scenarioHover("Mejor caso", bounds.best),
        ...scenarioHover("Peor caso", bounds.worst),
        ...reasonsHover(reasons)
    ];

    return Object.freeze({
        line: node.location.startLine - 1,
        kind: "function",
        text: formatScenarioBoundsInline(bounds, reasons[0]?.code ?? null),
        hover: hover.join("\n")
    });
}

function scenarioHover(title, scenario) {
    const lines = [
        scenario.kind === "unknown"
            ? `- **${title}**: no determinado.`
            : `- **${title}** — ${scenario.label}: \`${scenario.notation}\`.`
    ];

    if (scenario.range != null) {
        lines.push(`  - Cota disponible: ${scenario.range}.`);
    }

    if (scenario.witness != null) {
        lines.push(`  - Entrada testigo: ${scenario.witness.label}.`);
    }

    if (scenario.rule != null) {
        lines.push(`  - Regla: ${scenario.rule.label}.`);
    }

    if (scenario.conditions.length > 0) {
        lines.push(`  - Condiciones: ${scenario.conditions.join("; ")}.`);
    }

    return lines;
}

function presentStatementLine(node, context, line) {
    const fallback =
        node.inlineExpression ??
        node.expression ??
        "?";
    const reasons = reasonsWithin(context.report, node);
    const bounds = node.executionBounds?.[NO_WITNESS] ?? null;

    if (isUnknownCost(node, bounds)) {
        const code = reasons[0]?.code ?? null;

        return Object.freeze({
            line,
            kind: "unknown",
            text: code == null ? "?" : `? ${shortCode(code)}`,
            hover: [
                "**Costo no determinado.**",
                ...reasons.map(reason =>
                    `- \`${reason.code}\`: ${reason.message}`
                )
            ].join("\n")
        });
    }

    if (bounds == null || sameCost(bounds.low, bounds.high)) {
        return Object.freeze({
            line,
            kind: "uniform",
            text: fallback,
            hover:
                bounds == null
                    ? `Costo de la instrucción: \`${fallback}\`.`
                    : `Costo de la instrucción: \`${fallback}\`. Es el mismo con cualquier entrada.`
        });
    }

    const low = formatInlineCost(bounds.low);
    const high = formatInlineCost(bounds.high);
    const witnesses = statementWitnesses(node, context.oracles, bounds);
    const iterations =
        LOOP_TYPES.has(node.type)
            ? iterationForm(node, bounds, context.loopVariables)
            : null;
    const hover = [
        "**Costo de la instrucción en cada ejecución**",
        `- Mejor caso: \`${low}\`${witnessSuffix(witnesses.best)}.`,
        `- Peor caso: \`${high}\`${witnessSuffix(witnesses.worst)}.`
    ];

    if (iterations != null) {
        hover.push(
            "",
            `\`${iterations.symbol}\` es el número de vueltas del ciclo${iterations.outer == null ? "" : ` en cada iteración de \`${iterations.outer}\``}: entre \`${iterations.low}\` y \`${iterations.high}\`, según los datos.`
        );

        return Object.freeze({
            line,
            kind: "iterations",
            text: `${iterations.cost}, ${iterations.symbol} = ${iterations.low} │ ${iterations.high}`,
            hover: hover.join("\n")
        });
    }

    return Object.freeze({
        line,
        kind: "range",
        text: `${low} │ ${high}`,
        hover: hover.join("\n")
    });
}

/**
 * Las vueltas del ciclo dependen de los datos: su costo se escribe con un
 * símbolo `t_j` en lugar de la cantidad del peor caso. Sólo se usa si la
 * forma reproduce exactamente las dos cotas.
 */
function iterationForm(node, bounds, loopVariables) {
    const iterations = node.executionIterations?.[NO_WITNESS];

    if (
        iterations == null ||
        sameCost(iterations.low, iterations.high) ||
        containsUnknown(iterations.high)
    ) {
        return null;
    }

    const outer = loopVariables.at(-1) ?? null;
    const symbol = outer == null ? "t" : `t_${outer}`;
    const withSymbol = replaceSubexpression(
        bounds.high,
        iterations.high,
        Cost.symbol(PLACEHOLDER)
    );

    if (
        withSymbol == null ||
        !sameCost(
            replaceSymbol(withSymbol, PLACEHOLDER, iterations.low),
            bounds.low
        )
    ) {
        return null;
    }

    // El formateador junta los factores (3c·t_j se vería 3ct_j).
    const cost = formatInlineCost(withSymbol)
        .replace(AFTER_FACTOR, `·${symbol}`)
        .replaceAll(PLACEHOLDER, symbol);

    return {
        symbol,
        outer,
        cost,
        low: formatInlineCost(iterations.low),
        high: formatInlineCost(iterations.high)
    };
}

/**
 * Reemplaza cada aparición de `target` (comparando formas canónicas) por
 * `replacement`. Devuelve null si no aparece.
 */
function replaceSubexpression(expression, target, replacement) {
    const key = costKey(target);
    let found = false;
    const replace = node => {
        if (
            node == null ||
            typeof node !== "object" ||
            typeof node.kind !== "string"
        ) {
            return node;
        }

        if (
            node.kind !== CostExpressionKind.CONSTANT &&
            costKey(node) === key
        ) {
            found = true;

            return replacement;
        }

        return rebuild(node, replace);
    };
    const result = replace(expression);

    return found ? result : null;
}

function rebuild(node, map) {
    switch (node.kind) {
        case CostExpressionKind.SUM:
            return Cost.sum(node.terms.map(map));
        case CostExpressionKind.PRODUCT:
            return Cost.product(node.factors.map(map));
        case CostExpressionKind.DIFFERENCE:
            return Cost.difference(map(node.left), map(node.right));
        case CostExpressionKind.QUOTIENT:
            return Cost.quotient(map(node.numerator), map(node.denominator));
        case CostExpressionKind.GROUP:
            return Cost.group(map(node.expression));
        case CostExpressionKind.MAXIMUM:
            return Cost.maximum(node.expressions.map(map));
        case CostExpressionKind.MINIMUM:
            return Cost.minimum(node.expressions.map(map));
        case CostExpressionKind.POWER:
            return Cost.power(map(node.base), map(node.exponent));
        default:
            return node;
    }
}

/**
 * Entradas testigo que realizan el mejor y el peor costo de la instrucción.
 */
function statementWitnesses(node, oracles, bounds) {
    const result = { best: null, worst: null };

    if (!Array.isArray(oracles)) {
        return result;
    }

    for (const oracle of oracles) {
        if (oracle.id === NO_WITNESS) {
            continue;
        }

        const own = node.executionBounds?.[oracle.id];

        if (own == null) {
            continue;
        }

        if (result.best == null && sameCost(own.high, bounds.low)) {
            result.best = oracle;
        }

        if (result.worst == null && sameCost(own.low, bounds.high)) {
            result.worst = oracle;
        }
    }

    return result;
}

function witnessSuffix(oracle) {
    return oracle == null ? "" : ` (con ${oracle.label})`;
}

function reasonsHover(reasons) {
    return reasons.length === 0
        ? []
        : [
            "",
            "**Pendiente:**",
            ...reasons.map(reason =>
                `- \`${reason.code}\`: ${reason.message}`
            )
        ];
}

const GENERIC_CODES = new Set([
    "CLRS_ASYMPTOTIC_UNKNOWN_COST"
]);

/**
 * Motivos de lo desconocido en el nodo y sus instrucciones, sin repetir y
 * con las causas específicas antes que el costo desconocido genérico que
 * propagan.
 */
function reasonsWithin(report, root) {
    const model = report?.unknownComplexityAnalysis;

    if (model == null) {
        return [];
    }

    const seen = new Map();
    const collect = node => {
        let reasons = [];

        try {
            reasons = model.get(node) ?? [];
        } catch {
            reasons = [];
        }

        for (const reason of reasons) {
            const key = `${reason.code}:${reason.message}`;

            if (!seen.has(key)) {
                seen.set(key, reason);
            }
        }

        for (const child of node.instructions ?? []) {
            collect(child);
        }
    };

    collect(root);

    return [...seen.values()].sort((left, right) =>
        Number(GENERIC_CODES.has(left.code)) -
        Number(GENERIC_CODES.has(right.code))
    );
}

function isUnknownCost(node, bounds) {
    if (bounds != null) {
        return containsUnknown(bounds.high);
    }

    const expression = node.costExpression;

    return expression != null && containsUnknown(expression);
}

function containsUnknown(expression) {
    if (expression == null || typeof expression !== "object") {
        return false;
    }

    if (expression.kind === CostExpressionKind.UNKNOWN) {
        return true;
    }

    return Object.values(expression).some(value =>
        Array.isArray(value)
            ? value.some(containsUnknown)
            : value?.kind != null && containsUnknown(value)
    );
}

function sameCost(left, right) {
    return costKey(left) === costKey(right);
}

/**
 * Clave para comparar costos ya calculados. La presentación no vuelve a
 * simplificar con el álgebra del análisis: basta la forma en línea (grupos
 * fuera, términos semejantes juntos) en forma canónica.
 */
function costKey(expression) {
    return displayKey(displayCostExpression(expression));
}

function replaceSymbol(expression, name, value) {
    const replace = node =>
        node?.kind === CostExpressionKind.SYMBOL && node.name === name
            ? value
            : node?.kind == null
                ? node
                : rebuild(node, replace);

    return replace(expression);
}
