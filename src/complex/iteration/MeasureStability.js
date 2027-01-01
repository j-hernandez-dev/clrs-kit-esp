import { arrayDrain } from "./ArrayDrain.js";
import { evaluatedCalls, evaluatedEntries } from "../ir/ExpressionEvaluation.js";
import { gathersElements, libraryCallContract, resultBound, resultLength, writesNewLength } from "../LibraryCallContracts.js";
import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { someCostPart } from "../algebra/CostExpressionParts.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { comparisonFor, unwrapGroup } from "../ir/SemanticExpression.js";
import { grownNames } from "../scenario/FactTransfer.js";
import { collectIdentifierNames, collectWrittenNames } from "./LoopControlVariables.js";
import { analyzeProgression } from "./LoopProgressionAnalysis.js";
import { createIterationAnalysis } from "./IterationAnalysis.js";
import { createTerminationAnalysis } from "./TerminationAnalysis.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { createUnknownIteration } from "./IterationResults.js";

const ONE = Cost.constant(1);
const MUTATED = "CLRS_ITERATION_BOUND_MUTATED";
const lengthOf = name => Cost.call(S.LENGTH, [Cost.symbol(name)]);

function lengthArgument(node) {
    const call = unwrapGroup(node);
    if (call?.type !== T.FUNCTION_CALL || call.identifier.name !== S.LENGTH) return null;
    return unwrapGroup(call.arguments[0]);
}

function lengthsIn(node, names = new Set()) {
    if (!node || typeof node !== "object") return names;
    const argument = lengthArgument(node);
    if (argument?.type === T.IDENTIFIER) names.add(argument.name);
    for (const [key, value] of evaluatedEntries(node)) {
        if (key !== "location") lengthsIn(value, names);
    }
    return names;
}

// Sólo valores enteros capturados: una expresión de costo por sí sola
// no distingue n = Longitud(A) antes de entrar de Longitud(A) en cada vuelta.
function integer(source, lookup, length = () => null, depth = 0) {
    if (depth > 24) return null;
    const node = unwrapGroup(source);
    if (node?.type === T.NUMBER_LITERAL && Number.isSafeInteger(node.value)) {
        return { cost: Cost.constant(node.value), size: 1, changed: false };
    }
    if (node?.type === T.IDENTIFIER) return lookup(node.name) ?? null;
    const arg = lengthArgument(node);
    if (arg?.type === T.IDENTIFIER) return length(arg.name);
    if (node?.type !== T.BINARY_EXPRESSION || !["+", "-", "*", "^"].includes(node.operator)) return null;
    const a = integer(node.left, lookup, length, depth + 1);
    const b = integer(node.right, lookup, length, depth + 1);
    if (!a || !b || a.size + b.size > 64) return null;
    // Restar algo que mide como mucho b no da como mucho a - b.
    const atMost = a.atMost || b.atMost;
    if (atMost && (node.operator === "-" && b.atMost || [a, b].some(({ cost }) => cost.kind === "constant" && cost.value < 0))) return null;
    let cost;
    switch (node.operator) {
        case "+": cost = Cost.sum([a.cost, b.cost]); break;
        case "-": cost = Cost.difference(a.cost, b.cost); break;
        case "*": cost = Cost.product([a.cost, b.cost]); break;
        default:
            if (b.cost.kind !== "constant" || b.cost.value < 0 || b.cost.value > 16) return null;
            cost = Cost.power(a.cost, b.cost);
    }
    return { cost: simplifyCostExpression(cost), size: a.size + b.size, changed: a.changed || b.changed, atMost };
}

function expanded(initial, indexes) {
    if (!initial || indexes.some(value => !value)) return null;
    const size = indexes.reduce((sum, index) => sum + index.size, initial.size);
    if (size > 64) return null;
    const limits = indexes.map(({ cost }) => simplifyCostExpression(Cost.sum([cost, ONE])));
    return {
        cost: simplifyCostExpression(Cost.maximum([initial.cost, ...limits])),
        size, changed: true, atMost: initial.atMost || indexes.some(({ atMost }) => atMost)
    };
}

const isKnown = cost => cost != null && !someCostPart(cost, part => part.kind === "unknown");

/**
 * Cuánto mide al terminar un ciclo un arreglo al que cada vuelta añade siempre los mismos elementos: `Agregar(A, i)` en todas.
 * Null si alguna vuelta puede añadir otra cantidad, o no se sabe cuántas hay.
 */
function afterTurns({ loop, entry, effects, written }, analysis, name, functions) {
    const initial = entry.lengths.get(name);
    const own = effects.filter(effect => effect.names.has(name));
    if (!initial || initial.size >= 64 || written.has(name) || !analysis?.tight || !isKnown(analysis.iterations) ||
        analysis.pathAnalysis?.hasEarlyExit || analysis.pathAnalysis?.overflow) return null;
    const isAddition = ({ call, definite, statement }) => call != null && definite.has(name) &&
        [S.APPEND, S.INSERT].includes(call.identifier.name) && !functions.has(call.identifier.name) &&
        (call === statement || call === statement.right) && loop.body.statements.includes(statement);
    if (!own.every(isAddition)) return null;
    const added = own.length === 1 ? analysis.iterations : Cost.product([Cost.constant(own.length), analysis.iterations]);
    return { cost: simplifyCostExpression(Cost.sum([initial.cost, added])), changed: true, size: initial.size + 1, atMost: initial.atMost };
}

// Un push, una inserción, una extracción o un relleno ya ejecutados dicen
// cuánto mide después. No extrapolar este cambio a todas las vueltas ni a una
// llamada que pudo omitirse.
function afterResizing(initial, effect, name, valueOf) {
    if (!initial || initial.size >= 64 || !effect.definite.has(name)) return null;
    const call = effect.call;
    if (!call || call !== effect.statement && call !== effect.statement.right) return null;
    const after = cost => ({ cost: simplifyCostExpression(cost), changed: true, size: initial.size + 1, atMost: initial.atMost });
    switch (call.identifier.name) {
        case S.APPEND:
        case S.INSERT:
            return after(Cost.sum([initial.cost, ONE]));
        case S.TAKE_LAST:
            return initial.cost.kind === "constant" ? after(Cost.constant(Math.max(0, initial.cost.value - 1)))
                : after(Cost.maximum([Cost.constant(0), Cost.difference(initial.cost, ONE)]));
        case S.FILL: {
            const count = valueOf(call.arguments[2], call);
            return isKnown(count) ? after(Cost.maximum([initial.cost, count])) : null;
        }
        default:
            return null;
    }
}

// Una obligación de seguridad ("k < Longitud(X)") no prueba que se escriba
// en k. Para deducir un nuevo tamaño hace falta la escritura efectiva,
// incondicional. Sólo se especializan auxiliares lineales sin otros efectos.
function helperIndex(functions, references, call, position, lookup, path = [], depth = 0) {
    const fn = functions.get(call.identifier.name);
    if (!fn || depth >= 8) return null;
    const parameter = fn.parameters[position]?.identifier.name;
    const values = new Map(fn.parameters.map((p, i) => [
        p.identifier.name, integer(call.arguments[i], lookup)
    ]));
    const local = name => values.get(name);
    let index = null;
    for (const statement of fn.body.statements) {
        if (statement.type === T.ASSIGNMENT) {
            const { left, right } = statement;
            if (hasCall(right)) return null;
            if (left.type === T.IDENTIFIER) {
                if (left.name === parameter) return null;
                values.set(left.name, integer(right, local));
                continue;
            }
            if (index || left.type !== T.ACCESS || left.indexes.length !== path.length + 1 ||
                !references.argument(left.identifier).definite.has(parameter) ||
                !path.every((key, i) => key === unwrapGroup(left.indexes[i]).value)) return null;
            index = integer(left.indexes.at(-1), local);
        } else if (statement.type === T.FUNCTION_CALL && !index) {
            const args = statement.arguments;
            const pos = args.findIndex(arg => references.argument(arg).definite.has(parameter));
            if (pos < 0 || args.some(hasCall)) return null;
            index = helperIndex(functions, references, statement, pos, local, path, depth + 1);
        } else {
            return null;
        }
        if (!index) return null;
    }
    return index;
}

/** Lo que vale, si no es sólo lo que vale como mucho. */
const exactly = value => value == null || value.atMost ? null : value.cost;

function hasCall(node) {
    return node != null && typeof node === "object" &&
        (node.type === T.FUNCTION_CALL || evaluatedEntries(node).some(([, value]) => hasCall(value)));
}

function hasLoop(node) {
    return node != null && typeof node === "object" &&
        (node.type === T.WHILE_STATEMENT || node.type === T.FOR_STATEMENT ||
            Object.values(node).some(hasLoop));
}

function ownExpressions(statement) {
    const control = [T.IF_STATEMENT, T.WHILE_STATEMENT, T.FOR_STATEMENT].includes(statement.type);
    return control
        ? [statement.condition, statement.initializer, statement.increment,
            ...(statement.elseIfBranches ?? []).map(branch => branch.condition)]
        : statement;
}

function mutations(statement, environment, facts, references) {
    const own = ownExpressions(statement);
    const site = statement.location?.startLine;
    const effects = environment.resizeEffects(own, facts).map(effect => ({
        ...effect, statement, evidence: "Llamada a " + effect.call.identifier.name + " en la línea " + site
    }));
    const read = statement.type === T.READ_STATEMENT;
    const targets = read ? statement.identifiers : statement.type === T.ASSIGNMENT ? [statement.left] : [];
    for (const target of targets) {
        if (target?.type !== T.ACCESS) continue;
        const refs = references.receiver(target);
        const names = read ? refs.names : grownNames(facts, target, refs);
        if (!names.size) continue;
        const base = target.identifier.name + "[]".repeat(target.indexes.length - 1);
        effects.push({
            ...refs, names, statement, index: read ? null : target.indexes.at(-1), base,
            evidence: (read ? "Lectura" : "Escritura") + " de la línea " + site + " en " + base
        });
    }
    return effects;
}

function evidence(effect, name) {
    const via = !effect.base || effect.base === name ? "" : effect.definite.has(name)
        ? ", que comparte referencia con " + name
        : ", que puede compartir referencia con " + name;
    return effect.evidence + via + ".";
}

function clone(state) {
    return { values: new Map(state.values), lengths: new Map(state.lengths) };
}

// Sólo se conservan valores que no se tocaron en ninguna rama.
function join(entry, branches) {
    const result = clone(entry);
    for (const branch of branches) {
        for (const key of new Set([...entry.values.keys(), ...branch.values.keys()])) {
            if (entry.values.get(key) !== branch.values.get(key)) {
                if (entry.values.get(key)?.changed || branch.values.get(key)?.changed ||
                    entry.values.get(key) === null || branch.values.get(key) === null) result.values.set(key, null);
                else result.values.delete(key);
            }
        }
        for (const key of new Set([...entry.lengths.keys(), ...branch.lengths.keys()])) {
            const value = branch.lengths.get(key);
            if (entry.lengths.get(key) !== value && (entry.lengths.has(key) || !value || value.changed)) {
                result.lengths.set(key, null);
            }
        }
    }
    return result;
}

const NUMERIC_OPERATORS = new Set(["-", "*", "/", "%", "^", "<", "<=", ">", ">="]);

/**
 * Parámetros que pueden ser un arreglo aunque no lleven corchetes. Los que se
 * restan, dividen, ordenan o usan como índice no lo son: con `p` y `r` en
 * `(p + r) / 2`, nada de lo que se haga con `A` los cambia. Una suma sola no lo
 * demuestra, porque también une textos.
 *
 * @param {any} functionNode
 * @returns {string[]}
 */
export function containerParameters(functionNode) {
    const numbers = new Set();
    const visit = (node, isNumber) => {
        if (node == null || typeof node !== "object") return;
        if (node.type === T.IDENTIFIER) {
            if (isNumber) numbers.add(node.name);
            return;
        }

        const operands = node.type === T.BINARY_EXPRESSION && NUMERIC_OPERATORS.has(node.operator) ||
            node.type === T.UNARY && node.operator === "-" ||
            isNumber && (node.type === T.GROUP_EXPRESSION || node.type === T.BINARY_EXPRESSION && node.operator === "+");

        for (const [key, value] of Object.entries(node)) {
            if (key !== "location") visit(value, operands || Array.isArray(node) && isNumber || key === "indexes");
        }
    };

    visit(functionNode.body, false);

    return (functionNode.parameters ?? [])
        .filter(({ dimensions, identifier }) => dimensions?.length > 0 || !numbers.has(identifier.name))
        .map(({ identifier }) => identifier.name);
}

/**
 * Memoria de medidas por ámbito. Las capturas escalares son valores, no
 * enlaces al contenedor. null significa que la medida anterior ya no vale.
 * Cada ciclo recibe los efectos de todas las ramas y ciclos que contiene.
 */
export class MeasureStability {
    constructor(functions, references, arrays = [], stableRows = new Map(), structuralMeasures, valueOf = () => Cost.unknown()) {
        this.structuralMeasures = structuralMeasures;
        this.valueOf = valueOf;
        this.functions = functions;
        this.references = references;
        this.stack = [];
        this.library = new WeakMap();
        this.argumentSizes = new WeakMap();
        this.stableRows = stableRows;
        this.state = {
            values: new Map(),
            lengths: new Map([...arrays].map(name => [name, {
                cost: lengthOf(name), size: 1, changed: false
            }]))
        };
    }

    branch() {
        const entry = this.state;
        const branches = [];
        this.state = clone(entry);
        return finish => {
            branches.push(this.state);
            this.state = finish ? join(entry, branches) : clone(entry);
        };
    }

    index(effect, state, written) {
        const lookup = name => written?.has(name) ? null : state.values.get(name);
        if (effect.call) {
            if (effect.statement !== effect.call) return null;
            return helperIndex(this.functions, this.references, effect.call, effect.position, lookup, effect.indexes);
        }
        return integer(effect.index, lookup);
    }

    record(statement, environment, facts) {
        const { values, lengths } = this.state;
        const calls = evaluatedCalls(ownExpressions(statement));
        const effects = mutations(statement, environment, facts, this.references);
        const loop = statement.type === T.FOR_STATEMENT || statement.type === T.WHILE_STATEMENT;
        const invalid = loop && calls.some(({ node }) => node.identifier.name !== S.LENGTH)
            ? new Set([...collectWrittenNames(statement.body), ...environment.writtenIn(statement.body)])
            : new Set();
        const isUnstable = name => invalid.has(name) || this.stack.some(frame => frame.unstable.has(name));
        // Un dato que mide un arreglo que ya cambió no vale lo que al empezar.
        const isStale = source => [...lengthsIn(source)].some(name => isUnstable(name) || lengths.get(name) === null || lengths.get(name)?.changed) ||
            [...collectIdentifierNames(source)].some(name => values.get(name) === null || values.get(name)?.changed);
        const amountOf = (source, call) => isStale(source)
            ? exactly(integer(source, name => values.get(name), name => isUnstable(name) ? null : lengths.get(name)))
            : this.valueOf(source, call);
        const sizes = {
            structuralLengths: this.structuralMeasures?.lengths,
            structuralSizes: this.structuralMeasures?.sizes,
            holdsArrays: (call, position) => this.references.holdsArrays(call, position),
            isArray: (call, position) => this.references.isArray(call, position),
            valueOf: amountOf,
            rows: name => this.stableRows.get(name),
            length: name => isUnstable(name) || lengths.get(name)?.atMost ? null : lengths.get(name)?.cost ?? null,
            bound: name => isUnstable(name) ? null : lengths.get(name)?.cost ?? null,
            number: source => {
                const node = unwrapGroup(source);
                const negative = node?.type === T.UNARY && node.operator === "-";
                const value = exactly(integer(negative ? node.operand : node, key => values.get(key)));
                return value?.kind === "constant" ? (negative ? -value.value : value.value) : null;
            }
        };
        for (const { node } of calls) {
            if (!this.functions.has(node.identifier.name)) {
                const contract = libraryCallContract(node, sizes);
                if (contract) this.library.set(node, contract);
            } else {
                // Un arreglo que ya no mide lo mismo que al empezar no puede
                // pasarse con su medida de entrada, aunque la nueva se ignore.
                const changed = name => isUnstable(name) || lengths.get(name) === null ||
                    lengths.get(name)?.changed === true;

                this.argumentSizes.set(node, node.arguments.map(argument => {
                    const size = resultLength(argument, sizes);

                    return {
                        size, bound: size ? null : resultBound(argument, sizes),
                        changed: [...collectIdentifierNames(argument)].some(changed)
                    };
                }));
            }
            // Una llamada anterior de la misma expresión puede cambiar el
            // argumento que recibirá la siguiente (incluso a través de alias).
            for (const effect of effects) {
                if (effect.call === node) for (const name of effect.names) invalid.add(name);
            }
        }
        if (facts.unreachable) return;
        const result = statement.type === T.ASSIGNMENT ? resultLength(statement.right, sizes) : null;
        for (const frame of this.stack) {
            for (const effect of effects) frame.effects.push(effect);
        }
        const affected = new Map();
        for (const effect of effects) {
            for (const name of effect.names) {
                if (!lengths.has(name)) continue;
                const index = effect.definite.has(name) ? this.index(effect, this.state) : null;
                const before = affected.has(name) ? affected.get(name) : lengths.get(name);
                affected.set(name, afterResizing(before, effect, name, amountOf) ?? expanded(before, [index]));
            }
        }
        for (const [name, extent] of affected) lengths.set(name, extent);
        const frame = this.stack.at(-1);
        for (const [name, site] of frame?.carried ?? []) {
            if (site === statement) {
                const effect = effects.find(item => item.names.has(name));
                if (effect?.definite.has(name)) lengths.set(name, expanded(frame.entry.lengths.get(name),
                    [this.index(effect, frame.entry, frame.written)]));
            }
        }

        if (statement.type === T.READ_STATEMENT) {
            for (const target of statement.identifiers) {
                if (target.type !== T.IDENTIFIER) continue;
                values.delete(target.name);
                lengths.delete(target.name);
            }
        }
        if (statement.type !== T.ASSIGNMENT || statement.left.type !== T.IDENTIFIER) return;
        const name = statement.left.name;
        const source = unwrapGroup(statement.right);
        const value = integer(source, key => values.get(key), key => lengths.get(key));
        const original = source.type === T.IDENTIFIER ? source.name : null;
        const changed = [...lengthsIn(source)].some(key => lengths.get(key)?.changed || lengths.get(key) === null) ||
            [...collectIdentifierNames(source)].some(key => values.get(key)?.changed || values.get(key) === null);
        if (value || changed) values.set(name, value ?? null);
        else values.delete(name);
        if (lengths.has(original)) lengths.set(name, lengths.get(original));
        else if (writesNewLength(source) && source.arguments.slice(1).some(isStale)) {
            lengths.set(name, result && { cost: result, size: 1, changed: true });
        } else if (gathersElements(source)) {
            const cost = result ?? resultBound(source, sizes);
            const known = lengths.get(unwrapGroup(source.arguments[0]).name);

            lengths.set(name, cost && { cost, size: 1, changed: !result || known === null || known?.changed === true, atMost: !result });
        } else if (result) lengths.set(name, { cost: result, size: 1, changed: false });
        else lengths.delete(name);
    }

    begin(loop, environment, facts) {
        const entry = this.state;
        const written = collectWrittenNames(loop);
        const carried = new Map();
        const unstable = new Set();
        this.stack.push({ loop, entry, effects: [], written, carried, unstable });
        this.state = clone(entry);
        for (const name of written) {
            this.state.values.delete(name);
            this.state.lengths.delete(name);
        }

        // Una guarda interna puede observar el efecto de la vuelta anterior
        // incluso si la escritura aparece DESPUÉS de ella. No reutilizar el
        // tamaño de entrada hasta una escritura fija que domine la lectura.
        const nested = hasLoop(loop.body);
        if (nested || hasCall(loop.body)) {
            const direct = new Set(loop.body.statements);
            environment.visitSites(loop.body.statements, facts, (statement, context) => {
                for (const effect of mutations(statement, environment, context, this.references)) {
                    for (const name of effect.names) {
                        unstable.add(name);
                        if (!nested) continue;
                        if (!entry.lengths.has(name)) continue;
                        this.state.lengths.set(name, null);
                        const single = !carried.has(name) && direct.has(statement) && !written.has(name);
                        carried.set(name, single ? statement : null);
                    }
                }
            });
        }
    }

    finish(analysis) {
        const { loop, entry, effects, written } = this.stack.pop();
        this.state = join(entry, [this.state]);
        for (const name of written) this.state.values.delete(name);
        const affected = new Set(effects.flatMap(effect => [...effect.names]));
        for (const name of affected) {
            if (entry.lengths.has(name)) this.state.lengths.set(name, null);
        }
        const drain = arrayDrain(loop, entry, effects, this.functions, this.references);
        if (drain) {
            // El ciclo termina cuando ya no queda ninguno.
            if (drain.drain.tight) this.state.lengths.set(drain.drain.name, { cost: Cost.constant(0), size: 1, changed: true });
            return drain;
        }
        const lengths = lengthsIn(loop.condition);
        const changed = name => entry.lengths.get(name)?.changed || entry.lengths.get(name) === null;
        const name = [...lengths].find(key => affected.has(key) || changed(key));
        const captures = [...collectIdentifierNames(loop.condition)].filter(key =>
            entry.values.get(key)?.changed || entry.values.get(key) === null
        );
        if (!name && captures.length === 0) {
            for (const key of affected) {
                const length = entry.lengths.has(key) ? afterTurns({ loop, entry, effects, written }, analysis, key, this.functions) : null;
                if (length) this.state.lengths.set(key, length);
            }
            return analysis;
        }

        const sites = effects.filter(effect => effect.names.has(name));
        const messages = sites.map(effect => evidence(effect, name));
        if (!messages.length) messages.push("La medida cambió antes de la entrada al ciclo.");
        const guard = comparisonFor(loop.condition, analysis?.variable);
        const input = name ? entry.lengths.get(name) : entry.values.get(captures[0]);
        let limit = input;
        if (sites.length) {
            const mandatory = new Set(loop.body.statements);
            const indexes = sites.map(effect =>
                mandatory.has(effect.statement) && effect.definite.has(name) && !written.has(name)
                    ? this.index(effect, entry, written) : null
            );
            limit = expanded(input, indexes);
        }
        const proof = sites.length ? [...messages,
            "Si la guarda inicial es falsa hay cero vueltas. Si entra, cada índice es fijo: " +
            "después de la primera vuelta la longitud es el máximo entre la inicial y cada índice más uno."
        ] : messages;
        const updated = limit && countWithLimit(loop, analysis, guard, name, captures, limit, proof);
        if (updated) {
            // El índice fijo se escribe desde la primera vuelta. Sólo
            // propagar la nueva longitud a nombres que siguen siendo alias.
            if (sites.length) {
                for (const key of affected) {
                    if (!written.has(key) && (key === name ||
                        this.references.relation(loop, name, key) === "must")) {
                        this.state.lengths.set(key, limit);
                    }
                }
            }
            // Longitud es no negativa; no acumular max(0, max(0, ...)) por
            // cada ciclo. En cambio una expresión escalar sí puede ser negativa.
            this.state.values.set(analysis.variable, name ? limit : { ...limit, cost: updated.iterations });
            return updated;
        }
        if (analysis?.variable) this.state.values.set(analysis.variable, null);
        return createUnknownIteration(
            loop, MUTATED,
            "La longitud usada por la guarda pudo cambiar. No se demostró un límite estable para el ciclo.",
            analysis?.variable ?? null, { evidence: messages }
        );
    }
}

// i = 0; i < L; i++ y para i = 0 hasta L - 1. Si L crece en la
// primera vuelta hasta max(L, k+1) y las demás repiten las mismas
// escrituras, esa distancia es un ranking para todo el recorrido.
function countWithLimit(loop, analysis, guard, name, captures, limit, messages) {
    const t = analysis?.transition;
    if (!guard || !t || t.start.kind !== "constant" || t.start.value !== 0 ||
        t.update.progression !== "additive" || t.update.amount !== 1 ||
        !analysis.tight || analysis.pathAnalysis?.hasEarlyExit || analysis.pathAnalysis?.overflow) return null;

    let bound = guard.bound;
    if (guard.operator === "<=") {
        if (bound.type !== T.BINARY_EXPRESSION || bound.operator !== "-" ||
            unwrapGroup(bound.right).type !== T.NUMBER_LITERAL || unwrapGroup(bound.right).value !== 1) return null;
        bound = unwrapGroup(bound.left);
    } else if (guard.operator !== "<") return null;

    if (name) {
        const arg = lengthArgument(bound);
        if (arg?.type !== T.IDENTIFIER || arg.name !== name) return null;
    } else if (bound.type !== T.IDENTIFIER || bound.name !== captures[0]) return null;

    const result = analyzeProgression({
        node: loop, variable: analysis.variable, condition: { operator: "<" },
        start: t.start, bound: limit.cost, update: t.update,
        pathAnalysis: analysis.pathAnalysis, updates: analysis.updates
    });
    return createIterationAnalysis({
        ...result,
        ...(limit.atMost ? { exact: false, boundKind: "upper" } : {}),
        termination: createTerminationAnalysis({
            ...result.termination,
            evidence: [...messages, ...result.termination.evidence]
        })
    });
}
