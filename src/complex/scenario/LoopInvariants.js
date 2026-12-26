import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { semanticGuard } from "../ir/SemanticExpression.js";
import { addAffine, isConstant, scaleAffine, subtractAffine, symbolAffine } from "../algebra/AffineForm.js";
import { factKey } from "./Facts.js";
import { toAffine } from "./AffineReading.js";

// Sólo se acota la búsqueda, nunca la obligación de probar un candidato.
const MAX_TEMPLATES = 32;
const MAX_COUNTERS = 8;
const COMPARISONS = new Set(["<", "<=", ">", ">=", "==", "!="]);

function comparison(node) {
    const guard = semanticGuard(node);
    if (guard?.type !== NodeTypes.BINARY_EXPRESSION || !COMPARISONS.has(guard.operator)) return null;
    const left = toAffine(guard.left);
    const right = toAffine(guard.right);
    return left && right ? { operator: guard.operator, diff: subtractAffine(left, right) } : null;
}

// Buscar umbrales expresados por el programa. La condición de una rama
// nunca se da por verdadera en la cabecera. Se proponen ambos sentidos.
function* loopSites(statements) {
    for (const statement of statements) {
        if (statement.type === NodeTypes.ASSIGNMENT && statement.left.type === NodeTypes.IDENTIFIER) {
            yield statement;
        } else if (statement.type === NodeTypes.IF_STATEMENT) {
            for (const branch of [statement, ...(statement.elseIfBranches ?? [])]) {
                yield branch;
                yield* loopSites((branch.thenBlock ?? branch.block).statements);
            }
            if (statement.elseBlock) yield* loopSites(statement.elseBlock.statements);
        }
        // Una guarda interna no es una precondición del ciclo exterior.
        // Los ciclos anidados prueban sus propios candidatos.
    }
}

// Sólo una prueba para entradas finitas puede eliminar una rama del costo
// sintáctico. Los contextos de testigo pueden suponer n grande o la medida
// recursiva positiva. Repetir la comprobación sin esas premisas, a demanda,
// una vez por función y en el punto exacto de la guarda (no en la cabecera).
export function loopGuardResolver(statements, loops, createEnvironment) {
    const targets = new WeakMap();
    for (const { source } of loops) {
        for (const branch of loopSites(source.body.statements)) {
            if (!branch.condition) continue;
            const relation = comparison(branch.condition);
            if (relation && !isConstant(relation.diff)) targets.set(branch.condition, relation);
        }
    }
    let truths;
    return (condition, context) => {
        const query = targets.get(condition);
        if (!query || context.decide(query.operator, query.diff, () => false) == null) return null;
        if (!truths) {
            truths = new WeakMap();
            const environment = createEnvironment();
            environment.visitSites(statements, environment.empty(), (statement, before) => {
                if (statement.type !== NodeTypes.IF_STATEMENT) return;
                for (const branch of environment.branchContexts(statement, before)) {
                    const candidate = targets.get(branch.condition);
                    if (candidate && !branch.before.unreachable) {
                        truths.set(branch.condition, branch.before.decide(candidate.operator, candidate.diff));
                    }
                }
            });
        }
        return truths.get(condition) ?? null;
    };
}

function* progressRelations(monotone) {
    const counters = monotone.slice(0, MAX_COUNTERS);
    for (const [i, a] of counters.entries()) {
        for (const b of counters.slice(i + 1)) {
            // Dos avances sincronizados conservan db·(a-a0) - da·(b-b0).
            // Si uno sólo avanza a veces puede sobrevivir una sola cota.
            const da = a.sign * a.magnitude;
            const db = b.sign * b.magnitude;
            if (!Number.isSafeInteger(da) || !Number.isSafeInteger(db)) continue;
            const first = subtractAffine(symbolAffine(a.name), a.start);
            const second = subtractAffine(symbolAffine(b.name), b.start);
            if (a.sign !== b.sign) yield addAffine(first, second);
            if (Math.abs(da) === Math.abs(db)) continue;
            const divisor = gcd(Math.abs(da), Math.abs(db));
            yield subtractAffine(scaleAffine(first, db / divisor), scaleAffine(second, da / divisor));
        }
    }
}

function gcd(a, b) {
    while (b) [a, b] = [b, a % b];
    return a;
}

// No sustituir las variables cambiantes por su valor inicial. Por ejemplo,
// m = 0; si ... m = 1 sólo conserva 0 ≤ m ≤ 1, no la definición m = 0.
export function scalarTemplates(loop, entry, changed, monotone) {
    const candidates = new Map();
    function propose(affine, strict = false) {
        const terms = Object.entries(affine.coefficients);
        if (isConstant(affine) || !Number.isSafeInteger(affine.constant) ||
            terms.length > 4 || !terms.every(([, c]) => Number.isSafeInteger(c)) ||
            !terms.some(([name]) => changed.has(name) && entry.definitions.has(name))) return;
        const fact = { kind: "inequality", affine, strict };
        if (candidates.size < MAX_TEMPLATES) candidates.set(factKey(fact), fact);
    }

    for (const relation of progressRelations(monotone)) {
        propose(relation);
        propose(scaleAffine(relation, -1));
    }
    for (const site of loopSites(loop.body.statements)) {
        if (candidates.size >= MAX_TEMPLATES) break;
        let diff;
        if (site.condition) {
            diff = comparison(site.condition)?.diff;
            if (!diff) continue;
        } else {
            const name = site.left.name;
            const start = entry.definitions.get(name);
            const value = toAffine(site.right);
            if (!start || !value || (value.coefficients[name] ?? 0) > 0) continue;
            const initial = subtractAffine(symbolAffine(name), start);
            propose(initial);
            propose(scaleAffine(initial, -1));
            // Una reflexión m = c - m propone como otro extremo c - m₀.
            // Ningún extremo se conserva sólo por aparecer aquí.
            const target = value.coefficients[name] === -1 ? entry.substitute(value) : value;
            diff = subtractAffine(symbolAffine(name), target);
        }
        for (const direction of [diff, scaleAffine(diff, -1)]) {
            propose(direction);
            if (entry.decide(">", direction, () => false) === true) propose(direction, true);
        }
    }
    return [...candidates.values()];
}
