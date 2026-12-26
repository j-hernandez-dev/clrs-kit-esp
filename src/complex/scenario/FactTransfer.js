import { evaluatedEntries } from "../ir/ExpressionEvaluation.js";
import { scalarTemplates } from "./LoopInvariants.js";
import { NodeTypes } from "../../ast/core/NodeTypes.js";
import {
    addAffine,
    changedSymbols,
    factKey,
    factSymbols,
    FactContext,
    INDEX_SYMBOL,
    isIdentityRegion,
    joinContexts,
    lengthSymbol,
    MAX_REGION_CANDIDATES,
    mayGrowArray,
    resizedArrays,
    scaleAffine,
    subtractAffine,
    symbolAffine,
    toAffine,
    writtenArrays
} from "./FactContext.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";

/**
 * Propagación de hechos en orden de ejecución.
 *
 * El entorno de una función sabe qué arreglos son parámetros, qué llamadas
 * sólo leen sus argumentos y qué instrucciones son alcanzables. Ofrece:
 *
 * - `step`: el contexto después de una instrucción (`retornar` deja un
 *   contexto inalcanzable);
 * - `branchContexts` y la unión de ramas de un `si`;
 * - `loopHead`: un invariante del ciclo inferido al estilo Houdini. Los
 *   candidatos son los hechos de la entrada que el ciclo puede invalidar y
 *   plantillas derivadas de las variables monótonas (regiones ya recorridas,
 *   guardas relajadas por un paso). Se descarta todo candidato que una vuelta
 *   no preserva hasta llegar a un punto fijo; lo que queda vale al inicio de
 *   cada vuelta.
 */
const MAX_HOUDINI_ROUNDS = 24;
const RESIZING_CALLS = new Set([S.APPEND, S.INSERT, S.REMOVE]);

export function resizesFirstArgument(name) {
    return RESIZING_CALLS.has(name);
}

// Una cota demostrada para un alias seguro vale para el mismo objeto.
// Una coincidencia posible sólo autoriza invalidar, nunca probar.
export function writeMayGrow(context, target, refs) {
    return !context.unreachable &&
        [...refs.definite].every(name => mayGrowArray(context, target, name));
}

/**
 * De los nombres que pueden referirse al arreglo escrito, los que la escritura puede
 * alargar. Si `e < Longitud(A)`, `B[e] = v` no alarga A: o B es A y la posición ya
 * existe, o es otro arreglo.
 */
export function grownNames(context, target, refs, names = refs.names) {
    return writeMayGrow(context, target, refs)
        ? new Set([...names].filter(name => mayGrowArray(context, target, name)))
        : new Set();
}

export function createFactEnvironment({
    parameterArrays = new Set(),
    readOnlyCalls = new Set([S.LENGTH]),
    lengthPreservingCalls = new Set(),
    arrayEffects = null,
    references = null,
    returnRanges = null,
    isReachable = () => true,
    measures
} = {}) {
    // Llamadas que pueden escribir elementos pero no cambian longitudes. Las
    // funciones con efectos conocidos (`arrayEffects`) se deciden en cada
    // llamada con `resizedBy`.
    const nonResizingCalls = new Set([
        ...readOnlyCalls,
        ...lengthPreservingCalls,
        ...(arrayEffects?.keys() ?? [])
    ]);
    const guardEffects = new WeakMap();
    const environment = {
        measures,

        isReachable,

        empty() {
            return FactContext.empty(measures);
        },

        changedIn(node) {
            const changed = changedSymbols(node, parameterArrays, nonResizingCalls, references);
            // Las funciones con resumen se excluyen del barrido sintáctico.
            // Sus efectos (incluidas filas) también deben participar en la
            // prueba inductiva, no sólo invalidar hechos tras la llamada.
            for (const name of environment.resizedBy(node, environment.empty())) {
                changed.add(lengthSymbol(name));
            }
            return changed;
        },

        writtenIn(node) {
            return writtenArrays(node, readOnlyCalls, references);
        },

        /**
         * Arreglos que las llamadas de `node` pueden alargar con los hechos
         * de `context`: una función que escribe `A[k]` exige `k < Longitud(A)`
         * (ver `arrayEffects` en SizeEffects.js) y quien llama debe
         * demostrarlo con sus argumentos.
         */
        resizedBy(node, context) {
            return new Set(environment.resizeEffects(node, context).flatMap(effect => [...effect.names]));
        },

        // Conservar cada sitio: dos llamadas sobre A no son una sola
        // escritura. Una puede tener un índice fijo y la otra no.
        resizeEffects(node, context) {
            const effects = [];
            if (arrayEffects == null) {
                return effects;
            }

            walkCalls(node, call => {
                if (!isReachable(call)) return;
                const effect = arrayEffects.get(call.identifier?.name);

                if (effect == null && !resizesFirstArgument(call.identifier?.name)) {
                    return;
                }

                // No hay una obligación que acote lo que escribe en un arreglo global.
                const outer = effect == null ? null : references?.changedBy(call);
                if (outer?.size) effects.push({ call, position: -1, names: outer, definite: new Set() });

                for (const { position, indexes } of effect?.rows ?? []) {
                    const refs = references?.argument(call.arguments[position], indexes);
                    if (refs) effects.push({ call, position, indexes, names: refs.names, definite: refs.definite });
                }
                for (const position of effect?.parameters.keys() ?? [0]) {
                    const argument = call.arguments?.[position];
                    if (effect && !effect.arrays.has(effect.parameters[position])) continue;
                    const refs = references?.argument(argument);
                    if (!effect || callMayGrow(effect, call, position, context, refs)) {
                        const names = refs?.names ?? new Set(
                            argument?.type === NodeTypes.IDENTIFIER ? [argument.name] : []
                        );
                        effects.push({ call, position, names, definite: refs?.definite ?? names });
                    }
                }
            });

            return effects;
        },

        /**
         * Recorre las instrucciones con el contexto de cada una e informa a
         * `onSite(statement, context)` de cada asignación y llamada.
         */
        visitSites(statements, context, onSite) {
            let current = context;

            for (const statement of statements ?? []) {
                if (current.unreachable || !isReachable(statement)) {
                    break;
                }

                onSite(statement, current);

                switch (statement?.type) {
                    case NodeTypes.IF_STATEMENT:
                        for (const branch of environment.branchContexts(statement, current)) {
                            environment.visitSites(branch.statements, branch.context, onSite);
                        }
                        break;
                    case NodeTypes.WHILE_STATEMENT:
                        environment.visitSites(
                            statement.body?.statements,
                            environment.afterGuard(environment.loopHead(statement, current), statement.condition),
                            onSite
                        );
                        break;
                    case NodeTypes.FOR_STATEMENT: {
                        const initialized = current.assign(
                            statement.initializer?.left,
                            statement.initializer?.right
                        );

                        environment.visitSites(
                            statement.body?.statements,
                            environment.afterGuard(environment.loopHead(statement, initialized), statement.condition),
                            onSite
                        );
                        break;
                    }
                    default:
                        break;
                }

                current = environment.step(statement, current);
            }
        },

        /**
         * Contexto después de una instrucción.
         */
        step(statement, context) {
            if (context.unreachable || !isReachable(statement)) {
                return context;
            }

            switch (statement?.type) {
                case NodeTypes.RETURN_STATEMENT:
                    return FactContext.unreachable(context.measures);
                case NodeTypes.ASSIGNMENT: {
                    let next = context.assign(statement.left, statement.right);
                    if (references && statement.left.type === NodeTypes.ACCESS) {
                        const target = statement.left;
                        const refs = references.receiver(target);
                        const aliases = [...refs.names].filter(name =>
                            target.indexes.length > 1 || name !== target.identifier.name
                        );
                        if (aliases.length) {
                            next = next.withoutRegionsOf(new Set(aliases))
                                .kill([...grownNames(context, target, refs, aliases)].map(lengthSymbol));
                        }
                    }
                    return withReturnRange(
                        next,
                        statement,
                        context
                    )
                        .kill([
                            ...resizedLengths(statement.right),
                            ...[...environment.resizedBy(statement.right, context)]
                                .map(lengthSymbol)
                        ])
                        .withoutRegionsOf(
                            environment.writtenIn(statement.right)
                        );
                }
                case NodeTypes.IF_STATEMENT:
                    return joinContexts(
                        environment
                            .branchContexts(statement, context)
                            .map(branch =>
                                environment.block(branch.statements, branch.context)
                            ),
                        context.measures
                    );
                case NodeTypes.WHILE_STATEMENT:
                    return environment.loopExit(
                        statement,
                        environment.loopHead(statement, context)
                    );
                case NodeTypes.FOR_STATEMENT: {
                    const initialized = context.assign(
                        statement.initializer?.left,
                        statement.initializer?.right
                    );

                    return environment.loopExit(
                        statement,
                        environment.loopHead(statement, initialized)
                    );
                }
                default:
                    return context
                        .kill([
                            ...environment.changedIn(statement),
                            ...[...environment.resizedBy(statement, context)]
                                .map(lengthSymbol)
                        ])
                        .withoutRegionsOf(environment.writtenIn(statement));
            }
        },

        block(statements, context) {
            let current = context;

            for (const statement of statements ?? []) {
                if (current.unreachable) {
                    break;
                }

                current = environment.step(statement, current);
            }

            return current;
        },

        // Una guarda se evalúa antes de entrar, continuar o salir. Una
        // llamada en ella puede cambiar la medida incluso en la ruta falsa.
        // No reutilizar una comparación que puede mezclar dos longitudes.
        afterGuard(context, condition, truth = true) {
            if (context.unreachable || !condition) return context;
            if (!guardEffects.has(condition)) {
                guardEffects.set(condition, {
                    changed: environment.changedIn(condition),
                    written: environment.writtenIn(condition)
                });
            }
            const { changed, written } = guardEffects.get(condition);
            const clean = context.withoutRegionsOf(written);
            return changed.size ? clean.kill(changed) : clean.assume(truth ? condition : negation(condition));
        },

        /**
         * Contexto al inicio de cada rama de un `si`, incluida la ruta que no
         * toma ninguna cuando no hay `sino`.
         */
        branchContexts(statement, context) {
            const branches = [];
            let rest = context;

            for (const [condition, body] of [
                [statement.condition, statement.thenBlock?.statements],
                ...(statement.elseIfBranches ?? []).map(branch => [
                    branch.condition,
                    branch.block?.statements
                ])
            ]) {
                branches.push({
                    condition,
                    statements: body ?? [],
                    before: rest,
                    context: environment.afterGuard(rest, condition)
                });
                rest = environment.afterGuard(rest, condition, false);
            }

            branches.push({
                condition: null,
                statements: statement.elseBlock?.statements ?? [],
                context: rest
            });

            return branches;
        },

        /**
         * Invariante al inicio de cada vuelta. `entry` es el contexto antes de
         * la primera evaluación de la guarda (en un `para`, después de su
         * inicialización).
         */
        loopHead(loop, entry) {
            if (entry.unreachable) {
                return entry;
            }

            // El invariante sólo depende del ciclo y de los hechos de entrada:
            // se reutiliza en las rondas de un ciclo externo y en el recorrido
            // del visitante.
            const key = entry.facts().map(factKey).sort().join("|");
            let cached = heads.get(loop);

            if (cached == null) {
                cached = new Map();
                heads.set(loop, cached);
            }

            if (!cached.has(key)) {
                cached.set(key, inferLoopHead(loop, entry));
            }

            return cached.get(key);
        },

        /**
         * Contexto al terminar una vuelta que empezó en `head`.
         */
        iterationEnd(loop, head) {
            const end = environment.block(
                loop.body?.statements,
                environment.afterGuard(head, loop.condition)
            );

            return loop.type === NodeTypes.FOR_STATEMENT
                ? environment.step(loop.increment, end)
                : end;
        },

        loopExit(loop, head) {
            return environment.afterGuard(head, loop.condition, false);
        }
    };
    const heads = new WeakMap();

    /**
     * Houdini: se parte de todos los candidatos que valen a la entrada y se
     * descartan los que una vuelta no preserva, hasta un punto fijo.
     */
    function inferLoopHead(loop, entry) {
        const changed = environment.changedIn(loop);
        const written = environment.writtenIn(loop);
        const affected = fact =>
            [...factSymbols(fact)].some(symbol => changed.has(symbol)) ||
            (fact.kind === "region" && written.has(fact.array));
        const entryFacts = entry.facts();
        const stable = entryFacts.filter(fact => !affected(fact));
        const monotone = monotoneVariables(loop, entry, changed);
        const progress = monotone.filter(variable => !variable.conditional).map(variable => variable.fact);
        const seen = new Set(
            [...stable, ...progress].map(factKey)
        );
        let candidates = [];
        // El presupuesto prioriza los hechos de entrada. Descartar candidatos
        // sólo hace más débil el invariante inferido, no lo invalida.
        let regionCandidates = 0;

        // La definición de una variable que el ciclo asigna casi nunca es
        // invariante, y como candidata absorbe los hechos relacionales (con
        // i = p - 1 y j = p, «i ≤ j - 1» se vuelve una constante).
        for (const fact of [
            ...monotone.filter(variable => variable.conditional).map(variable => variable.fact),
            ...entryFacts.filter(fact =>
                affected(fact) &&
                !(fact.kind === "definition" && changed.has(fact.name))
            ),
            ...templates(loop, entry, monotone, written),
            ...scalarTemplates(loop, entry, changed, monotone)
        ]) {
            const key = factKey(fact);

            if (
                seen.has(key) ||
                (
                    fact.kind === "region" &&
                    regionCandidates >= MAX_REGION_CANDIDATES
                )
            ) {
                continue;
            }

            seen.add(key);

            // Los hechos de la entrada valen; las plantillas, sólo si la
            // entrada las implica.
            if (!entryFacts.includes(fact) && !entry.entails(fact)) {
                continue;
            }

            if (fact.kind === "region") {
                regionCandidates++;
            }

            candidates.push(fact);
        }

        for (let round = 0; round < MAX_HOUDINI_ROUNDS; round++) {
            // Minimizar no cambia lo que describe el contexto, pero evita
            // que los ciclos internos hereden regiones redundantes.
            const head = FactContext.fromFacts(
                [...stable, ...progress, ...candidates],
                entry.measures
            ).minimized();
            const end = environment.iterationEnd(loop, head);
            const kept = candidates.filter(fact => end.entails(fact));

            if (kept.length === candidates.length) {
                return head;
            }

            candidates = kept;
        }

        return FactContext.fromFacts(
            [...stable, ...progress],
            entry.measures
        );
    }

    /**
     * `x = F(…)` con un rango de retorno conocido (ReturnRange.js): `x`
     * queda entre sus cotas instanciadas con los argumentos, incluidas las
     * de las versiones cuya precondición los argumentos cumplen.
     */
    function withReturnRange(next, statement, before) {
        const call = statement.right;
        const entry = call?.type === NodeTypes.FUNCTION_CALL
            ? returnRanges?.get(call.identifier?.name)
            : null;
        const target = statement.left;

        if (
            entry?.range == null ||
            target?.type !== NodeTypes.IDENTIFIER ||
            next.unreachable
        ) {
            return next;
        }

        const args = call.arguments ?? [];
        const instantiate = affine =>
            instantiateAffine(affine, entry.parameters, args, before);
        const applicable = [
            entry.range,
            ...(entry.range.variants ?? []).filter(variant =>
                variant.requires.every(requirement => {
                    const value = instantiate(requirement.affine);

                    return value != null &&
                        before.decide(
                            requirement.strict ? ">" : ">=",
                            value,
                            before.measures,
                            2
                        ) === true;
                })
            )
        ];
        const value = symbolAffine(target.name);
        // Después de x = F(x), el nombre x ya no designa el argumento
        // anterior. Sólo conservar las cotas expresadas con valores vigentes.
        const current = bound => bound && !(target.name in bound.coefficients) &&
            !(lengthSymbol(target.name) in bound.coefficients);
        const facts = applicable.flatMap(bounds => [
            ...(bounds.lower ?? []).map(instantiate).filter(current)
                .map(low => ({ affine: subtractAffine(value, low), strict: false })),
            ...(bounds.upper ?? []).map(instantiate).filter(current)
                .map(high => ({ affine: subtractAffine(high, value), strict: false }))
        ]);

        return facts.length === 0
            ? next
            : next.withInequalities(facts);
    }

    function resizedLengths(node) {
        return [...resizedArrays(node, parameterArrays, nonResizingCalls, references)]
            .map(lengthSymbol);
    }

    return environment;
}

/**
 * La llamada puede alargar el arreglo que recibe en `position`: ninguna
 * versión del efecto de la función (la general o una con precondiciones que
 * los argumentos cumplen) garantiza que sus escrituras caen dentro.
 */
export function callMayGrow(effect, call, position, context, refs = null) {
    const parameter = effect.parameters[position];
    const arraysAtSite = refs ? [...refs.definite] : [call.arguments?.[position]?.name];
    const args = call.arguments ?? [];
    const safe = arrays => {
        const writes = arrays.get(parameter);

        return writes == null ||
            (
                !writes.grows &&
                writes.bounds.every(bound => {
                    const value = instantiateAffine(bound, effect.parameters, args, context);

                    return value != null && arraysAtSite.some(array =>
                        context.decide(
                            "<",
                            subtractAffine(value, symbolAffine(lengthSymbol(array))),
                            context.measures,
                            2
                        ) === true);
                })
            );
    };

    if (safe(effect.arrays)) {
        return false;
    }

    return !(effect.variants ?? []).some(variant =>
        variant.requires.every(requirement => {
            const value = instantiateAffine(requirement.affine, effect.parameters, args, context);

            return value != null &&
                context.decide(
                    requirement.strict ? ">" : ">=",
                    value,
                    context.measures,
                    2
                ) === true;
        }) &&
        safe(variant.arrays)
    );
}

/**
 * Expresión afín en los parámetros de una función, con los argumentos de una
 * llamada en su lugar.
 */
export function instantiateAffine(affine, parameters, args, context) {
    let value = { coefficients: {}, constant: affine.constant };

    for (const [name, coefficient] of Object.entries(affine.coefficients)) {
        const position = parameters.indexOf(name);
        const argument = position < 0
            ? null
            : context.affineOf(args[position]);

        if (argument == null) {
            return null;
        }

        value = addAffine(value, scaleAffine(argument, coefficient));
    }

    return value;
}

/**
 * Llamadas a funciones dentro de un nodo, sin entrar en declaraciones.
 */
function walkCalls(node, visitor) {
    if (Array.isArray(node)) {
        node.forEach(item => walkCalls(item, visitor));
        return;
    }

    if (node == null || typeof node !== "object") {
        return;
    }

    if (node.type === NodeTypes.FUNCTION_DECLARATION) {
        return;
    }

    if (node.type === NodeTypes.FUNCTION_CALL) {
        visitor(node);
    }

    for (const [key, value] of evaluatedEntries(node)) {
        if (key !== "location" && value != null && typeof value === "object") {
            walkCalls(value, visitor);
        }
    }
}

function negation(condition) {
    return {
        type: NodeTypes.LOGICAL_NOT,
        operand: condition
    };
}

/**
 * Variables que el ciclo sólo cambia con `v = v + c`, siempre con el mismo
 * signo, y cuyo valor a la entrada se conoce. Nunca cruzan su valor inicial:
 * con paso positivo, `v ≥ v₀`; con negativo, `v ≤ v₀`.
 */
function monotoneVariables(loop, entry, changed) {
    const steps = new Map();
    const invalid = new Set();
    const assignments = [];

    collect(loop.body, assignments, invalid);

    if (loop.type === NodeTypes.FOR_STATEMENT && loop.increment != null) {
        assignments.push(loop.increment);
    }

    for (const assignment of assignments) {
        const name = assignment.left?.name;
        const value = toAffine(assignment.right);
        const others = value == null
            ? []
            : Object.entries(value.coefficients).filter(
                ([symbol]) => symbol !== name
            );

        if (
            value == null ||
            value.coefficients[name] !== 1 ||
            others.length > 0 ||
            value.constant === 0
        ) {
            invalid.add(name);
            continue;
        }

        const sign = Math.sign(value.constant);
        const previous = steps.get(name);

        if (previous != null && previous.sign !== sign) {
            invalid.add(name);
            continue;
        }

        steps.set(name, {
            sign,
            magnitude: Math.max(
                previous?.magnitude ?? 0,
                Math.abs(value.constant)
            )
        });
    }

    const variables = [];

    for (const [name, step] of steps) {
        if (invalid.has(name) || !entry.definitions.has(name)) {
            continue;
        }

        const start = entry.definitions.get(name);

        // Si el inicio depende de una medida quizá mutable (i = Longitud(A)-1),
        // i ≤ Longitud(A)-1 es candidato, no premisa. Una vuelta debe demostrar
        // que lo preserva: un intercambio en rango sí; acortar A puede no.
        const conditional = Object.keys(start.coefficients).some(symbol => changed.has(symbol));

        const difference = subtractAffine(symbolAffine(name), start);

        variables.push({
            name,
            conditional,
            sign: step.sign,
            magnitude: step.magnitude,
            start,
            fact: {
                kind: "inequality",
                affine: step.sign > 0
                    ? difference
                    : scaleAffine(difference, -1),
                strict: false
            }
        });
    }

    return variables;
}

function collect(node, assignments, invalid) {
    for (const name of readTargets(node)) {
        invalid.add(name);
    }

    walk(node, current => {
        if (
            current.type === NodeTypes.ASSIGNMENT &&
            current.left?.type === NodeTypes.IDENTIFIER
        ) {
            assignments.push(current);
        }
    });
}

function readTargets(node) {
    const names = new Set();

    walk(node, current => {
        if (current.type === NodeTypes.READ_STATEMENT) {
            for (const target of current.identifiers ?? current.targets ?? []) {
                if (target?.type === NodeTypes.IDENTIFIER) {
                    names.add(target.name);
                }
            }
        }
    });

    return names;
}

/**
 * Candidatos de invariante que no aparecen tal cual en la entrada:
 *
 * - guardas relajadas por un paso (`i >= 0` con `i = i - 1` da `i >= -1`);
 * - para cada región identidad de un arreglo que el ciclo escribe y cada
 *   variable monótona `v`: la parte aún no recorrida conserva la identidad
 *   (`[v + k, hasta]` si `v` crece) y la ya recorrida guarda orígenes dentro
 *   de sí misma (`[desde, v + k - 1]` con orígenes en ese mismo rango);
 * - cada región de un arreglo escrito, recortada o extendida en una
 *   posición (con la cota relajada en uno).
 *
 * Sólo se conservan los que la entrada implica.
 */
function templates(loop, entry, monotone, written) {
    const candidates = [];
    const steps = new Map(
        monotone.map(variable => [variable.name, variable])
    );

    const guardFacts = FactContext.empty()
        .assume(loop.condition)
        .inequalities;

    for (const fact of guardFacts) {
        const relax = Object.entries(fact.affine.coefficients)
            .map(([name, coefficient]) =>
                steps.has(name)
                    ? Math.abs(coefficient) * steps.get(name).magnitude
                    : 0
            )
            .reduce((total, value) => Math.max(total, value), 0);

        if (relax > 0) {
            candidates.push({
                kind: "inequality",
                affine: addAffine(fact.affine, constant(relax)),
                strict: false
            });
        }
    }

    // Diferencias entre variables monótonas: si `j` avanza en cada vuelta y
    // `i` sólo a veces, `i - j` no supera su valor inicial (en la partición,
    // i ≤ j - 1). Houdini descarta la dirección que no se preserve.
    for (const first of monotone) {
        for (const second of monotone) {
            if (first.name >= second.name || first.sign !== second.sign) {
                continue;
            }

            const difference = subtractAffine(
                symbolAffine(first.name),
                symbolAffine(second.name)
            );
            const initial = subtractAffine(first.start, second.start);

            candidates.push(
                {
                    kind: "inequality",
                    affine: subtractAffine(initial, difference),
                    strict: false
                },
                {
                    kind: "inequality",
                    affine: subtractAffine(difference, initial),
                    strict: false
                }
            );
        }
    }

    // Un acceso A[j+d] propone una frontera desplazada. No se acepta
    // ninguna plantilla sin comprobar la entrada y cada vuelta que continúa.
    const offsets = new Map();
    if (entry.regions.length && written.size) walk(loop.body, node => {
        if (node.type !== NodeTypes.ACCESS || node.indexes.length !== 1) return;
        const at = toAffine(node.indexes[0]);
        if (!at || !Number.isSafeInteger(at.constant) || Math.abs(at.constant) !== 1) return;
        const names = Object.keys(at.coefficients);
        if (names.length !== 1 || at.coefficients[names[0]] !== 1 || !steps.has(names[0])) return;
        const key = node.identifier.name + ":" + names[0];
        if (!offsets.has(key)) offsets.set(key, new Set());
        offsets.get(key).add(at.constant);
    });

    for (const region of entry.regions) {
        if (!written.has(region.array)) {
            continue;
        }

        candidates.push(
            { ...region, from: shift(region.from, 1) },
            { ...region, to: shift(region.to, -1) }
        );

        if (region.high != null && !(INDEX_SYMBOL in region.high.coefficients)) {
            candidates.push({
                ...region,
                to: shift(region.to, 1),
                high: shift(region.high, 1)
            });
        }

        if (region.low != null && !(INDEX_SYMBOL in region.low.coefficients)) {
            candidates.push({
                ...region,
                from: shift(region.from, -1),
                low: shift(region.low, -1)
            });
        }

        for (const variable of monotone) {
            const boundary = symbolAffine(variable.name);
            const done = shift(boundary, -variable.sign);
            if (!isIdentityRegion(region)) {
                // Lo que queda por visitar mantiene sus cotas anteriores.
                const edge = shift(boundary, variable.sign);
                candidates.push(variable.sign < 0 ? { ...region, to: edge } : { ...region, from: edge });
                continue;
            }
            const displacements = offsets.get(region.array + ":" + variable.name);
            if (displacements) {
                // El valor que empezó en la frontera puede avanzar con ella.
                candidates.push({ ...region, from: boundary, to: boundary, low: variable.start, high: variable.start });
            }
            for (const offset of [0, ...(displacements ?? [])]) {
                const next = shift(boundary, offset);
                const past = shift(done, offset);
                if (variable.sign > 0) {
                    candidates.push({ ...region, from: next },
                        { ...region, to: past, low: region.from, high: past });
                } else {
                    candidates.push({ ...region, to: next },
                        { ...region, from: past, low: past, high: region.to });
                }
            }
        }
    }

    return candidates;
}

function shift(affine, amount) {
    return addAffine(affine, constant(amount));
}

function constant(value) {
    return { coefficients: {}, constant: value };
}

function walk(value, visitor) {
    if (Array.isArray(value)) {
        value.forEach(item => walk(item, visitor));
        return;
    }

    if (value == null || typeof value !== "object") {
        return;
    }

    if (typeof value.type === "string") {
        visitor(value);
    }

    for (const [key, item] of evaluatedEntries(value)) {
        if (key !== "location" && item != null && typeof item === "object") {
            walk(item, visitor);
        }
    }
}
