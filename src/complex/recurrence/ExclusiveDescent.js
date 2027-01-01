import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { semanticGuard } from "../ir/SemanticExpression.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { roundingOf } from "../../standard-library/Rounding.js";

function decisionsOnly(block) {
    return block.statements.every(statement =>
        statement.type === NodeTypes.RETURN_STATEMENT ||
        (statement.type === NodeTypes.IF_STATEMENT &&
            decisionsOnly(statement.thenBlock) &&
            statement.elseIfBranches.every(branch => decisionsOnly(branch.block)) &&
            (!statement.elseBlock || decisionsOnly(statement.elseBlock)))
    );
}

function commonSelector(sites) {
    if (sites.length !== 2) return null;
    const [left, right] = sites.map(site => site.constraints);
    if (left.length !== 2 || right.length !== 2 ||
        left[0].condition !== right[0].condition || left[0].truth !== right[0].truth ||
        left[1].condition !== right[1].condition || left[1].truth === right[1].truth) return null;
    return semanticGuard(left[1].condition);
}

function stableSelector(condition, sites, parameters, measure) {
    if (condition?.type !== NodeTypes.BINARY_EXPRESSION ||
        condition.left.type !== NodeTypes.IDENTIFIER ||
        condition.right.type !== NodeTypes.NUMBER_LITERAL ||
        !Number.isSafeInteger(condition.right.value) ||
        !["==", "!=", "<", ">", "<=", ">="].includes(condition.operator)) return false;
    const name = condition.left.name;
    const index = parameters.findIndex(p => p.identifier.name === name);
    return index >= 0 && name !== measure.parameter && sites.every(site => {
        const argument = site.node.arguments[index];
        return argument?.type === NodeTypes.IDENTIFIER && argument.name === name;
    });
}

// Si la rama aditiva cambia la paridad, dos niveles no pueden ser
// aditivos consecutivos; tampoco se pierde más que un factor constante.
function alternatingParity(condition, measure, step) {
    const mod = condition?.left;
    return condition?.type === NodeTypes.BINARY_EXPRESSION &&
        ["==", "!="].includes(condition.operator) &&
        [0, 1].includes(condition.right.value) &&
        mod.type === NodeTypes.BINARY_EXPRESSION && mod.operator === "%" &&
        mod.left.name === measure.parameter && mod.right.value === 2 &&
        step.amount % 2 === 1;
}

// La forma del costo vuelve a comprobarse en el solucionador. La
// exclusión se demuestra aquí, antes de perder las guardas de cada llamada.
export function exclusiveDescent({ name, flow, measure, sites, transitions }) {
    if (sites.length < 2 || sites.length !== transitions.length ||
        !decisionsOnly(flow.node.body) ||
        // Los nombres de llamadas de una salida están deduplicados:
        // F(n-1) + F(n-2) no son alternativas aunque sólo figure "F".
        sites.some((site, i) => sites.slice(0, i).some(other =>
            !site.constraints.some(a => other.constraints.some(b =>
                a.condition === b.condition && a.truth !== b.truth)))) ||
        flow.callSites.some(site => site.name !== name && site.name !== S.LENGTH && roundingOf(site.name) == null) ||
        flow.exits.some(path => path.calls.filter(call => call === name).length > 1)) return null;

    const additive = transitions.filter(t => t?.kind === "decrement" &&
        t.amount > 0 && Number.isSafeInteger(t.amount));
    const geometric = transitions.filter(t => t?.kind === "division" &&
        t.ratio > 0 && t.ratio < 1 && t.offset === 0 && t.floor);
    if (additive.length === sites.length) return "bounded-steps";
    if (geometric.length === sites.length) return "bounded-ratios";
    if (measure.kind !== "parameter" || additive.length + geometric.length !== sites.length) return null;

    const condition = commonSelector(sites);
    if (stableSelector(condition, sites, flow.node.parameters, measure)) return "stable-selector";
    if (alternatingParity(condition, measure, additive[0])) return "periodic-descent";
    return "mixed-envelope";
}
