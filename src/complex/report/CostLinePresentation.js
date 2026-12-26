import { stripInternalMarks } from "../algebra/InternalNameMark.js";
import { CostExpressionKind, sharingExpressions } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import {
    displayCostExpression,
    displayKey,
    formatInlineCost,
    returnedValues
} from "../algebra/CostExpressionDisplay.js";
import {
    describeScenarioBounds,
    describeStructuralSizes,
    formatScenarioBoundsInline,
    shortCode
} from "./ScenarioBounds.js";
import { costNameOf } from "../algebra/CostName.js";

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
 * - La declaración de una función muestra los órdenes de sus escenarios
 *   (`Θ(1) │ Θ(n²)`), tomados de `describeScenarioBounds`, la misma fuente
 *   que el informe; el hover da además sus funciones de costo completas.
 * - Las estructuras de control (`si`, `sino si`, `sino`, `para`, `mientras`)
 *   muestran sólo los órdenes de su mejor y su peor ejecución
 *   (`lineOrders`), o uno solo si coinciden. El costo completo, `t_j`, las
 *   entradas testigo y las condiciones van al hover.
 * - Una instrucción que llama a funciones del usuario conserva su costo
 *   (`c + TFIB(n - 1)`); el hover da los órdenes de las funciones llamadas.
 * - Las instrucciones simples conservan su costo operacional (`c`, `2c`).
 * - Un costo desconocido se muestra como `?` con un código breve.
 *
 * Cada línea del código recibe a lo más una decoración por instrucción: las
 * ramas que el analizador sintetiza (`implicit`) no tienen línea propia, y
 * las copias de una instrucción en varias ramas normalizadas comparten su
 * ubicación y se presentan una vez.
 *
 * @returns {Array<{ line: number, text: string, hover: string, kind: string }>}
 *   `line` empieza en 0.
 */
export function presentCostLines(costReport) {
    const lines = [];
    const functions = new Map(
        (costReport?.statementsCost ?? [])
            .filter(node =>
                node.type === "FunctionDeclaration" &&
                node.functionCostSummary?.name != null
            )
            .map(node => [node.functionCostSummary.name, node])
    );

    sharingExpressions(() => visit(costReport?.statementsCost ?? [], {
        report: costReport,
        functions,
        oracles: null,
        loopVariables: [],
        emitted: new Set()
    }, lines));

    // El editor muestra el nombre escrito por el usuario, sin la marca interna.
    return stripInternalMarks(lines);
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
                functionNode: node,
                oracles: node.executionOracles ?? null,
                loopVariables: []
            }
            : context;
        const key = sourceKey(node);
        const decorated =
            node.implicit !== true &&
            key != null &&
            !context.emitted.has(key) &&
            (isFunction || isControl || isLeaf);

        if (decorated) {
            context.emitted.add(key);

            const line = isFunction
                ? presentFunctionLine(node, scope)
                : isControl
                    ? presentControlLine(node, scope)
                    : presentStatementLine(
                        node,
                        scope,
                        node.location.endLine - 1
                    );

            if (line != null) {
                lines.push(line);
            }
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
    const scenario = node.scenarioCost;
    const best =
        node.bestScenarioCost?.simplified ??
        scenario?.simplifiedBest ??
        scenario?.best ??
        null;
    const worst =
        scenario?.simplifiedWorst ??
        scenario?.worst ??
        node.costExpression ??
        null;
    const measure = bounds.worst.measure ?? bounds.best.measure ?? null;
    const measureName = bounds.worst.measureName;
    const hover = [
        `**${name}**: mejor caso ${bounds.best.notation}, peor caso ${bounds.worst.notation}.`,
        ...(measure == null
            ? []
            : ["", `En la recursión, el \`${measureName}\` del orden es la medida \`${measure}\`.`]),
        "",
        ...describeStructuralSizes(node),
        ...scenarioHover("Mejor caso", bounds.best),
        ...scenarioHover("Peor caso", bounds.worst),
        ...costHover(best, worst),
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

    lines.push("  - " + scenario.summary);
    if (scenario.range != null) {
        lines.push(`  - Cota disponible: ${scenario.range}.`);
        for (const side of [scenario.lower, scenario.upper]) {
            if (side?.from != null && side.conditions.length) {
                const source = side.from === "worst" ? "peor" : "mejor";
                lines.push(`  - ${side.notation} del ${source} caso requiere: ${side.conditions.join("; ")}.`);
            }
        }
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

function costHover(best, worst) {
    if (best == null && worst == null) {
        return [];
    }

    const bestText = best == null ? null : formatInlineCost(best);
    const worstText = worst == null ? null : formatInlineCost(worst);

    return bestText === worstText || bestText == null
        ? ["", `Función de costo: \`${worstText}\`.`]
        : [
            "",
            `Función de costo del mejor caso: \`${bestText}\`.`,
            `Función de costo del peor caso: \`${worstText}\`.`
        ];
}

/**
 * `si`, `sino si`, `sino`, `para` y `mientras`: en línea, los órdenes de su
 * mejor y su peor ejecución; en el hover, el costo completo.
 */
function presentControlLine(node, context) {
    const line = node.location.startLine - 1;
    const orders = node.lineOrders ?? null;
    const bounds = node.executionBounds?.[NO_WITNESS] ?? null;

    if (orders == null || bounds == null) {
        // Sin cotas por ejecución (un árbol parcial), se conserva el costo.
        return presentStatementLine(node, context, line);
    }

    const reasons = reasonsWithin(context.report, node);

    if (orders.best.notation === "?" || orders.worst.notation === "?") {
        return recursiveLine(node, context, line) ??
            unknownLine(line, reasons, orders);
    }

    const best = claimText(orders.best);
    const worst = claimText(orders.worst);
    const uniform = sameCost(bounds.low, bounds.high);
    const low = formatInlineCost(bounds.low);
    const high = formatInlineCost(bounds.high);
    const hover = [
        `**Orden de la línea**: mejor ejecución ${orders.best.notation}, peor ejecución ${orders.worst.notation}.`,
        ...describeStructuralSizes(context.functionNode),
        ...claimNotes(orders),
        "",
        uniform
            ? `Costo en cada ejecución: \`${high}\`.`
            : `Costo en cada ejecución: entre \`${low}\`${witnessSuffix(orders.best.witness)} y \`${high}\`${witnessSuffix(orders.worst.witness)}.`
    ];
    const iterations =
        LOOP_TYPES.has(node.type) && !uniform
            ? iterationForm(node, bounds, context.loopVariables)
            : null;

    if (iterations != null) {
        hover.push(
            `Con \`${iterations.symbol}\` vueltas: \`${iterations.cost}\`, donde \`${iterations.symbol}\` es el número de vueltas del ciclo${iterations.outer == null ? "" : ` en cada iteración de \`${iterations.outer}\``}, entre \`${iterations.low}\` y \`${iterations.high}\` según los datos.`
        );
    }

    if (orders.copies > 1) {
        hover.push(
            "",
            `La instrucción aparece en ${orders.copies} caminos del análisis (después de un \`si … retornar\`); se muestran juntos.`
        );
    }

    return Object.freeze({
        line,
        kind: "control",
        text: best === worst ? best : `${best} │ ${worst}`,
        hover: [...hover, ...reasonsHover(reasons)].join("\n")
    });
}

/**
 * Una estructura de control que contiene la llamada recursiva cuesta, cuando
 * se ejecuta, lo que la función en el resto del problema: su orden es el de
 * la función (a escala, la rama recursiva es la que se toma).
 */
function recursiveLine(node, context, line) {
    const own = context.functionNode?.functionCostSummary?.name;

    if (
        own == null ||
        !calledFunctions(node, context.functions).some(call =>
            costNameOf(call.name) === own
        )
    ) {
        return null;
    }

    const bounds = describeScenarioBounds(context.functionNode);

    if (
        bounds == null ||
        bounds.best.kind === "unknown" ||
        bounds.worst.kind === "unknown"
    ) {
        return null;
    }

    const name = own.replace(/^T/u, "");

    return Object.freeze({
        line,
        kind: "recursion",
        text: formatScenarioBoundsInline(bounds),
        hover: [
            `**Orden de la línea**: el de la recursión de \`${name}\`, mejor caso ${bounds.best.notation}, peor caso ${bounds.worst.notation}.`,
            `- La estructura contiene las llamadas recursivas: cuando se ejecuta, cuesta lo que \`${name}\` en los subproblemas.`,
            "",
            `Costo en cada ejecución: \`${node.inlineExpression ?? node.expression}\`.`
        ].join("\n")
    });
}

function claimText(claim) {
    return claim.conditions.length === 0
        ? claim.notation
        : `${claim.notation} [${claim.conditions.join(", ")}]`;
}

function claimNotes(orders) {
    const notes = [];

    if (orders.best.operator === "Ω") {
        notes.push(`- El mejor caso cuesta al menos ${orders.best.notation}; ninguna entrada testigo demostró que lo alcance.`);
    } else if (orders.best.operator === "O") {
        notes.push(`- Del mejor caso sólo se sabe que no supera ${orders.best.notation}.`);
    }

    if (orders.worst.operator === "O") {
        notes.push(`- El peor caso no supera ${orders.worst.notation}; ninguna entrada testigo demostró que lo alcance.`);
    }

    const conditions = [
        ...new Set([...orders.best.conditions, ...orders.worst.conditions])
    ];

    if (conditions.length > 0) {
        notes.push(`- Condiciones: ${conditions.join("; ")}.`);
    }

    return notes;
}

function unknownLine(line, reasons, orders = null) {
    const code = reasons[0]?.code ?? orders?.worst.code ?? orders?.best.code ?? null;
    const known =
        orders == null
            ? null
            : [orders.best, orders.worst].find(claim => claim.notation !== "?");

    return Object.freeze({
        line,
        kind: "unknown",
        text: code == null ? "?" : `? ${shortCode(code)}`,
        hover: [
            "**Costo no determinado.**",
            ...(known == null
                ? []
                : [`Sólo se sabe que la mejor ejecución cuesta ${known.notation}.`]),
            ...reasons.map(reason =>
                `- \`${reason.code}\`: ${reason.message}`
            )
        ].join("\n")
    });
}

function presentStatementLine(node, context, line) {
    const fallback =
        node.inlineExpression ??
        node.expression ??
        "?";
    const reasons = reasonsWithin(context.report, node);
    const bounds = node.executionBounds?.[NO_WITNESS] ?? null;

    if (isUnknownCost(node, bounds)) {
        return unknownLine(line, reasons);
    }

    const calls = calledFunctions(node, context.functions);
    const callHover = calls.length === 0
        ? []
        : [
            "",
            "**Funciones llamadas:**",
            ...calls.map(({ name, bounds: callee }) =>
                `- \`${name}\`: mejor caso ${callee.best.notation}, peor caso ${callee.worst.notation}.`
            ),
            ...returnedValues(node.costExpression).map(value =>
                `- \`⟨${value.name}⟩\` es el valor que devolvió \`${value.name}\` en la línea ${value.line}: entre \`${formatInlineCost(value.low)}\` y \`${formatInlineCost(value.high)}\`.`
            )
        ];
    const kind = calls.length === 0 ? "uniform" : "call";

    if (bounds == null || sameCost(bounds.low, bounds.high)) {
        return Object.freeze({
            line,
            kind,
            text: fallback,
            hover: [
                bounds == null || calls.length > 0
                    ? `Costo de la instrucción: \`${fallback}\`.`
                    : `Costo de la instrucción: \`${fallback}\`. Es el mismo con cualquier entrada.`,
                ...callHover
            ].join("\n")
        });
    }

    const low = formatInlineCost(bounds.low);
    const high = formatInlineCost(bounds.high);
    const witnesses = statementWitnesses(node, context.oracles, bounds);

    return Object.freeze({
        line,
        kind: calls.length === 0 ? "range" : "call",
        text: `${low} │ ${high}`,
        hover: [
            "**Costo de la instrucción en cada ejecución**",
            `- Mejor caso: \`${low}\`${witnessSuffix(witnesses.best)}.`,
            `- Peor caso: \`${high}\`${witnessSuffix(witnesses.worst)}.`,
            ...callHover
        ].join("\n")
    });
}

/**
 * Funciones del usuario que la instrucción llama: su costo contiene
 * `TNOMBRE(…)`. Se describen con la misma fuente que su declaración.
 */
function calledFunctions(node, functions) {
    if (!(functions instanceof Map) || functions.size === 0) {
        return [];
    }

    const names = new Set();
    const collect = expression => {
        if (expression == null || typeof expression !== "object") {
            return;
        }

        if (
            expression.kind === CostExpressionKind.CALL &&
            functions.has(expression.name)
        ) {
            names.add(expression.name);
        }

        for (const value of Object.values(expression)) {
            if (Array.isArray(value)) {
                value.forEach(collect);
            } else if (value?.kind != null) {
                collect(value);
            }
        }
    };

    collect(node.costExpression);

    return [...names].flatMap(name => {
        const bounds = describeScenarioBounds(functions.get(name));

        return bounds == null
            ? []
            : [{ name: name.replace(/^T/u, ""), bounds }];
    });
}

/**
 * Ubicación de la instrucción en el código: las copias de una misma
 * instrucción comparten tipo y posición.
 */
function sourceKey(node) {
    const location = node.location;

    return location == null
        ? null
        : `${node.type}@${location.startLine}:${location.startColumn}`;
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
            // La fila puede variar por vuelta y, aun así, haberse sumado
            // exactamente en el nodo consultado. Si falta la cota, conservar
            // el motivo tanto en la función como en la línea del ciclo.
            if (reason.code === "CLRS_ASYMPTOTIC_ROW_AGGREGATION_UNRESOLVED") {
                const order = root.lineOrders?.[reason.scenario]?.notation;
                const resolved = root.scenarioAsymptoticAnalysis?.[reason.scenario]?.order?.known;
                if (order != null ? order !== "?" : resolved) continue;
            }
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
