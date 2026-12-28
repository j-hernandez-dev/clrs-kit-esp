import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { getStandardLibraryDefinition } from "../../standard-library/StandardLibraryCatalog.js";
import { analyzeReferences } from "../control-flow/ReferenceAnalysis.js";
import { inferReturnRange } from "./ReturnRange.js";
import {
    callMayGrow,
    grownNames,
    createFactEnvironment,
    instantiateAffine,
    resizesFirstArgument,
    writeMayGrow
} from "../scenario/FactTransfer.js";
import {
    isLengthSymbol,
    lengthSymbol,
    StandardFunctionName as S
} from "../../standard-library/LibraryNames.js";
import { assignedVariables } from "../scenario/WrittenVariables.js";
import { factSymbols } from "../scenario/Facts.js";
import { affineForm, affineKey, subtractAffine, symbolAffine } from "../algebra/AffineForm.js";
import { walkEvaluated } from "../ir/ExpressionEvaluation.js";
import { isMemoryCall } from "../memory/MemoryNames.js";

/**
 * Funciones que no cambian la longitud de los arreglos que reciben.
 *
 * Una función conserva las longitudes si no reasigna como un todo ni lee
 * (`leer`) sus arreglos parámetro y si cada arreglo que pasa a otra función
 * va a `Longitud` o a otra función que también las conserva. No mira las
 * escrituras de elementos: para eso está `arrayEffects`.
 *
 * Se calcula como el mayor punto fijo: una recursión que sólo escribe
 * elementos (quicksort, ordenamiento por mezcla) conserva las longitudes.
 */
const READ_ONLY = new Set([S.LENGTH, S.COPY]);
const MAX_EFFECT_ROUNDS = 8;
const SHIFTS = [-1, 0, 1];

/**
 * Qué escrituras de elementos pueden alargar los arreglos parámetro de cada
 * función. El runtime agranda un arreglo al escribir en `A[Longitud(A)]` o más
 * allá, así que una escritura `A[e]` es segura sólo si los hechos de la
 * función demuestran `e < Longitud(A)`. Si no:
 *
 * - si `e` queda acotado por un parámetro escalar que la función no cambia
 *   (`e ≤ r`), la escritura es segura cuando quien llama demuestra
 *   `r < Longitud(A)`: es una obligación de la llamada (PARTICION(A, p, r) exige
 *   `r < Longitud(A)`);
 * - si no, la función puede alargar el arreglo con cualquier argumento.
 *
 * Las llamadas a otras funciones trasladan sus obligaciones con los
 * argumentos. Cada función supone sus propias obligaciones al entrar: por
 * inducción sobre las llamadas, valen si la primera llamada las cumple. Se
 * calcula como un punto fijo; si no converge, toda función con arreglos se
 * considera capaz de alargarlos.
 *
 * @returns {Map<string, { parameters: string[], arrays: Map<string, { grows: boolean, bounds: object[] }> }>}
 */
export function arrayEffects(ast, references = analyzeReferences(ast)) {
    const functions = (ast?.statements ?? [])
        .filter(statement => statement.type === NodeTypes.FUNCTION_DECLARATION)
        .filter(node => node.identifier?.name != null);
    const returnRanges = new Map(
        functions.map(node => [
            node.identifier.name,
            {
                parameters: emptyEffect(node).parameters,
                range: inferReturnRange(node)
            }
        ])
    );
    // El efecto de una función sólo depende del suyo y del de las que llama.
    const uses = new Map(functions.map(node => [node.identifier.name, usedFunctions(node)]));
    let effects = new Map(
        functions.map(node => [node.identifier.name, emptyEffect(node)])
    );
    let pending = new Set(effects.keys());

    for (let round = 0; round < MAX_EFFECT_ROUNDS; round++) {
        const next = new Map(functions.map(node => {
            const { name } = node.identifier;

            return [
                name,
                pending.has(name)
                    ? summarizeEffects(node, effects, returnRanges, references)
                    : effects.get(name)
            ];
        }));
        const changed = [...next.keys()].filter(name =>
            effectKey(next.get(name)) !== effectKey(effects.get(name))
        );

        if (changed.length === 0) {
            return next;
        }

        effects = next;
        pending = new Set([...uses.keys()].filter(name =>
            changed.some(other => uses.get(name).has(other))
        ));
    }

    return new Map(
        functions.map(node => {
            const effect = emptyEffect(node);

            for (const name of arrayParameters(node)) {
                effect.arrays.set(name, { grows: true, bounds: [] });
            }

            return [node.identifier.name, effect];
        })
    );
}

/** La propia función y las que aparecen llamadas en su cuerpo. */
function usedFunctions(node) {
    const names = new Set([node.identifier.name]);

    walkEvaluated(node.body, current => {
        if (current.type === NodeTypes.FUNCTION_CALL) {
            names.add(current.identifier?.name);
        }
    });

    return names;
}

function emptyEffect(node) {
    return {
        parameters: (node.parameters ?? [])
            .map(parameter => parameter.identifier?.name)
            .filter(Boolean),
        arrays: new Map(),
        rows: [],
        variants: []
    };
}

function arrayParameters(node) {
    return new Set(
        (node.parameters ?? [])
            .filter(parameter => (parameter.dimensions?.length ?? 0) > 0)
            .map(parameter => parameter.identifier?.name)
            .filter(Boolean)
    );
}

/**
 * Efecto general y, si alguna escritura puede quedar fuera sin más
 * supuestos, versiones con una precondición entre dos parámetros (`p ≤ r`):
 * PARTICION(A, p, r) con `p > r` escribe en `A[p]`, pero con `p ≤ r` todas
 * sus escrituras quedan en `[p, r]`.
 */
function summarizeEffects(node, effects, returnRanges, references) {
    const general = summarizeWith(node, effects, [], returnRanges, references);
    const variants = [];

    if ([...general.arrays.values()].some(writes => writes.grows)) {
        const stable = stableParameters(node, general.parameters);

        for (const first of stable) {
            for (const second of stable) {
                if (first === second || variants.length >= 2) {
                    continue;
                }

                for (const strict of [false, true]) {
                    const requires = [{
                        affine: subtractAffine(symbolAffine(second), symbolAffine(first)),
                        strict
                    }];
                    const variant = summarizeWith(node, effects, requires, returnRanges, references);

                    if (![...variant.arrays.values()].some(writes => writes.grows)) {
                        variants.push({ requires, arrays: variant.arrays });
                        break;
                    }
                }
            }
        }
    }

    return { ...general, variants };
}

function stableParameters(node, parameters) {
    const arrays = arrayParameters(node);
    const reassigned = assignedVariables(node.body);

    return parameters.filter(name =>
        !arrays.has(name) && !reassigned.has(name)
    );
}

function summarizeWith(node, effects, requires, returnRanges, references) {
    const effect = emptyEffect(node);
    const arrays = arrayParameters(node);
    const stable = stableParameters(node, effect.parameters);
    const environment = createFactEnvironment({
        parameterArrays: arrays,
        references,
        readOnlyCalls: READ_ONLY,
        arrayEffects: effects,
        returnRanges,
        measures: name => isLengthSymbol(name)
    });
    const own = effects.get(node.identifier.name);
    const ownArrays = requires.length === 0
        ? own?.arrays
        : own?.variants?.find(variant =>
            requirementsKey(variant.requires) === requirementsKey(requires)
        )?.arrays;
    // Las obligaciones de la propia función (y la precondición de la
    // versión) valen al entrar.
    const entry = environment.empty().withInequalities([
        ...requires,
        ...[...(ownArrays ?? [])].flatMap(([array, writes]) =>
            writes.grows
                ? []
                : writes.bounds.map(bound => ({
                    affine: subtractAffine(
                        symbolAffine(lengthSymbol(array)),
                        bound
                    ),
                    strict: true
                }))
        )
    ]);
    // Las obligaciones supuestas al entrar se conservan: si no, al suponerlas
    // dejarían de aparecer y el punto fijo oscilaría. Así el efecto sólo
    // crece entre rondas.
    for (const [array, writes] of ownArrays ?? []) {
        effect.arrays.set(array, {
            grows: writes.grows,
            bounds: [...writes.bounds]
        });
    }

    const record = (array, bound) => {
        const writes = effect.arrays.get(array) ?? { grows: false, bounds: [] };

        if (bound == null) {
            writes.grows = true;
        } else if (!writes.bounds.some(item => affineEquals(item, bound))) {
            writes.bounds.push(bound);
        }

        effect.arrays.set(array, writes);
    };

    const recordRows = refs => {
        for (const row of refs.rows) {
            if (!effect.rows.some(item => item.position === row.position &&
                item.indexes.join("/") === row.indexes.join("/"))) effect.rows.push(row);
        }
    };

    environment.visitSites(node.body?.statements, entry, (statement, context) => {
        for (const target of writeTargets(statement)) {
            const refs = references.receiver(target);
            const isRead = statement.type === NodeTypes.READ_STATEMENT;
            if (!isRead && !writeMayGrow(context, target, refs)) {
                continue;
            }
            recordRows(refs);
            for (const array of isRead ? refs.parameters : grownNames(context, target, refs, refs.parameters)) {
                record(
                    array,
                    statement.type === NodeTypes.READ_STATEMENT
                        ? null
                        : parameterBound(
                            context.affineOf(target.indexes?.at(-1)),
                            stable,
                            context
                        )
                );
            }
        }

        for (const call of callsIn(statement)) {
            const callee = effects.get(call.identifier?.name);

            if (callee == null) {
                // Reordenar no redimensiona. Al insertar un arreglo en otro
                // sólo cambia la longitud del receptor, nunca la del valor.
                const name = call.identifier.name;
                const resize = resizesFirstArgument(name);
                if (!resize && getStandardLibraryDefinition(name) || isMemoryCall(name)) continue;
                for (const argument of resize ? call.arguments.slice(0, 1) : call.arguments) {
                    const refs = references.argument(argument);
                    recordRows(refs);
                    for (const array of refs.parameters) record(array, null);
                }

                continue;
            }

            for (const { position, indexes } of callee.rows) {
                const refs = references.argument(call.arguments[position], indexes);
                recordRows(refs);
                for (const array of refs.parameters) record(array, null);
            }

            for (const [position, parameter] of callee.parameters.entries()) {
                const argument = call.arguments?.[position];
                const writes = callee.arrays.get(parameter);
                if (writes == null) continue;
                const refs = references.argument(argument);
                if (!callMayGrow(callee, call, position, context, refs)) {
                    continue;
                }
                recordRows(refs);
                if (!refs.parameters.size) continue;

                // Las obligaciones de la versión del efecto que vale en esta
                // llamada: la general o una cuya precondición se cumple.
                const applicable = writes.grows
                    ? applicableVariant(callee, call, context)?.arrays.get(parameter)
                    : writes;

                if (applicable == null || applicable.grows) {
                    for (const array of refs.parameters) record(array, null);
                    continue;
                }

                for (const bound of applicable.bounds) {
                    const value = instantiateAffine(
                        bound,
                        callee.parameters,
                        call.arguments ?? [],
                        context
                    );

                    if (
                        value != null &&
                        [...refs.definite].some(name => context.decide(
                            "<",
                            subtractAffine(value, symbolAffine(lengthSymbol(name))),
                            context.measures,
                            2
                        ) === true)
                    ) {
                        continue;
                    }

                    const obligation = value == null ? null : parameterBound(value, stable, context);
                    for (const array of refs.parameters) record(array, obligation);
                }
            }
        }
    });

    return effect;
}

/**
 * Cota del índice con un parámetro escalar estable: el propio índice si sólo
 * usa esos parámetros, o `P + s` si los hechos demuestran `índice ≤ P + s`.
 */
function parameterBound(index, stable, context) {
    if (index == null) {
        return null;
    }

    if ([...factSymbols({ kind: "inequality", affine: index })].every(name =>
        stable.includes(name)
    )) {
        return index;
    }

    for (const shift of SHIFTS) {
        for (const name of stable) {
            const bound = affineForm({ [name]: 1 }, shift);

            if (
                context.decide(
                    "<=",
                    subtractAffine(index, bound),
                    context.measures,
                    2
                ) === true
            ) {
                return bound;
            }
        }
    }

    return null;
}

function applicableVariant(effect, call, context) {
    return (effect.variants ?? []).find(variant =>
        variant.requires.every(requirement => {
            const value = instantiateAffine(
                requirement.affine,
                effect.parameters,
                call.arguments ?? [],
                context
            );

            return value != null &&
                context.decide(
                    requirement.strict ? ">" : ">=",
                    value,
                    context.measures,
                    2
                ) === true;
        })
    ) ?? null;
}

function writeTargets(statement) {
    if (statement?.type === NodeTypes.ASSIGNMENT) {
        return statement.left?.type === NodeTypes.ACCESS ? [statement.left] : [];
    }

    if (statement?.type === NodeTypes.READ_STATEMENT) {
        return (statement.identifiers ?? []).filter(target =>
            target?.type === NodeTypes.ACCESS
        );
    }

    return [];
}

/**
 * Llamadas de la propia instrucción (no de las instrucciones anidadas, que
 * se visitan con su contexto).
 */
function callsIn(statement) {
    const calls = [];
    const parts =
        statement?.type === NodeTypes.ASSIGNMENT
            ? [statement.right, statement.left]
            : [
                NodeTypes.IF_STATEMENT,
                NodeTypes.WHILE_STATEMENT,
                NodeTypes.FOR_STATEMENT
            ].includes(statement?.type)
                ? [
                    statement.condition,
                    statement.initializer,
                    statement.increment,
                    ...(statement.elseIfBranches ?? []).map(branch => branch.condition)
                ]
                : [statement];

    walkEvaluated(parts, current => {
        if (current.type === NodeTypes.FUNCTION_CALL) {
            calls.push(current);
        }
    });

    return calls;
}

function affineEquals(left, right) {
    return affineKey(left) === affineKey(right);
}

function requirementsKey(requires) {
    return requires
        .map(requirement => `${affineKey(requirement.affine)}:${requirement.strict}`)
        .sort()
        .join("|");
}

function arraysKey(arrays) {
    return [...arrays]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([array, writes]) => [
            array,
            writes.grows,
            writes.bounds.map(affineKey).sort()
        ]);
}

function effectKey(effect) {
    return JSON.stringify([
        arraysKey(effect.arrays),
        effect.rows,
        effect.variants.map(variant => [
            requirementsKey(variant.requires),
            arraysKey(variant.arrays)
        ])
    ]);
}

export function lengthPreservingFunctions(ast) {
    const functions = new Map(
        (ast?.statements ?? [])
            .filter(statement => statement.type === NodeTypes.FUNCTION_DECLARATION)
            .map(node => [node.identifier?.name, node])
    );
    const preserving = new Set(
        [...functions].filter(([, node]) => locallyPreserving(node)).map(([name]) => name)
    );
    let changed = true;

    while (changed) {
        changed = false;

        for (const name of [...preserving]) {
            const calls = arrayCalls(functions.get(name));

            if (calls.some(callee =>
                !READ_ONLY.has(callee) && !preserving.has(callee) && !isMemoryCall(callee)
            )) {
                preserving.delete(name);
                changed = true;
            }
        }
    }

    return preserving;
}

function locallyPreserving(node) {
    const arrays = new Set(
        (node.parameters ?? [])
            .filter(parameter => (parameter.dimensions?.length ?? 0) > 0)
            .map(parameter => parameter.identifier?.name)
            .filter(Boolean)
    );
    let preserving = true;

    walkEvaluated(node.body, current => {
        if (
            current.type === NodeTypes.ASSIGNMENT &&
            current.left?.type === NodeTypes.IDENTIFIER &&
            arrays.has(current.left.name)
        ) {
            preserving = false;
        }

        if (current.type === NodeTypes.READ_STATEMENT) {
            for (const target of current.identifiers ?? current.targets ?? []) {
                const name = target?.type === NodeTypes.ACCESS
                    ? target.identifier?.name
                    : target?.name;

                if (arrays.has(name)) {
                    preserving = false;
                }
            }
        }
    });

    return preserving;
}

/**
 * Funciones a las que el cuerpo pasa algún arreglo (por nombre).
 */
function arrayCalls(node) {
    const callees = [];

    walkEvaluated(node?.body, current => {
        if (
            current.type === NodeTypes.FUNCTION_CALL &&
            (current.arguments ?? []).some(argument =>
                argument?.type === NodeTypes.IDENTIFIER
            )
        ) {
            callees.push(current.identifier?.name);
        }
    });

    return callees;
}
