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
    resizedArrays,
    scaleAffine,
    subtractAffine,
    symbolAffine,
    toAffine,
    writtenArrays
} from "./FactContext.js";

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
// Candidatos de región por ciclo. Los hechos de la entrada van primero; el
// límite acota el costo de ciclos muy anidados sin afectar la solidez: un
// invariante con menos candidatos sólo es más débil.
const MAX_REGION_CANDIDATES = 32;

export function createFactEnvironment({
    parameterArrays = new Set(),
    readOnlyCalls = new Set(),
    lengthPreservingCalls = new Set(),
    arrayEffects = null,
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
    const environment = {
        measures,

        isReachable,

        empty() {
            return FactContext.empty(measures);
        },

        changedIn(node) {
            return changedSymbols(node, parameterArrays, nonResizingCalls);
        },

        writtenIn(node) {
            return writtenArrays(node, readOnlyCalls);
        },

        /**
         * Arreglos que las llamadas de `node` pueden alargar con los hechos
         * de `context`: una función que escribe `A[k]` exige `k < LONG(A)`
         * (ver `arrayEffects` en SizeEffects.js) y quien llama debe
         * demostrarlo con sus argumentos.
         */
        resizedBy(node, context) {
            const names = new Set();

            if (arrayEffects == null) {
                return names;
            }

            walkCalls(node, call => {
                const effect = arrayEffects.get(call.identifier?.name);

                if (effect == null) {
                    return;
                }

                for (const position of effect.parameters.keys()) {
                    const argument = call.arguments?.[position];

                    if (
                        argument?.type === NodeTypes.IDENTIFIER &&
                        callMayGrow(effect, call, position, context)
                    ) {
                        names.add(argument.name);
                    }
                }
            });

            return names;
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
                            environment.loopHead(statement, current)
                                .assume(statement.condition),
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
                            environment.loopHead(statement, initialized)
                                .assume(statement.condition),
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
                case NodeTypes.ASSIGNMENT:
                    return withReturnRange(
                        context.assign(statement.left, statement.right),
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
                    context: rest.assume(condition)
                });
                rest = rest.assume(negation(condition));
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
                head.assume(loop.condition)
            );

            return loop.type === NodeTypes.FOR_STATEMENT
                ? environment.step(loop.increment, end)
                : end;
        },

        loopExit(loop, head) {
            return head.assume(negation(loop.condition));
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
        const progress = monotone.map(variable => variable.fact);
        const seen = new Set(
            [...stable, ...progress].map(factKey)
        );
        let candidates = [];

        let regionCandidates = 0;

        // La definición de una variable que el ciclo asigna casi nunca es
        // invariante, y como candidata absorbe los hechos relacionales (con
        // i = p - 1 y j = p, «i ≤ j - 1» se vuelve una constante).
        for (const fact of [
            ...entryFacts.filter(fact =>
                affected(fact) &&
                !(fact.kind === "definition" && changed.has(fact.name))
            ),
            ...templates(loop, entry, monotone, written)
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
        const facts = applicable.flatMap(bounds => [
            ...(bounds.lower ?? []).map(instantiate).filter(Boolean)
                .map(low => ({ affine: subtractAffine(value, low), strict: false })),
            ...(bounds.upper ?? []).map(instantiate).filter(Boolean)
                .map(high => ({ affine: subtractAffine(high, value), strict: false }))
        ]);

        return facts.length === 0
            ? next
            : next.withInequalities(facts);
    }

    function resizedLengths(node) {
        return [...resizedArrays(node, parameterArrays, nonResizingCalls)]
            .map(lengthSymbol);
    }

    return environment;
}

/**
 * La llamada puede alargar el arreglo que recibe en `position`: ninguna
 * versión del efecto de la función (la general o una con precondiciones que
 * los argumentos cumplen) garantiza que sus escrituras caen dentro.
 */
export function callMayGrow(effect, call, position, context) {
    const parameter = effect.parameters[position];
    const array = call.arguments?.[position]?.name;
    const args = call.arguments ?? [];
    const safe = arrays => {
        const writes = arrays.get(parameter);

        return writes == null ||
            (
                !writes.grows &&
                writes.bounds.every(bound => {
                    const value = instantiateAffine(bound, effect.parameters, args, context);

                    return value != null &&
                        context.decide(
                            "<",
                            subtractAffine(value, symbolAffine(lengthSymbol(array))),
                            context.measures,
                            2
                        ) === true;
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

    for (const [key, value] of Object.entries(node)) {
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

        if (Object.keys(start.coefficients).some(symbol => changed.has(symbol))) {
            continue;
        }

        const difference = subtractAffine(symbolAffine(name), start);

        variables.push({
            name,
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

        if (!isIdentityRegion(region)) {
            continue;
        }

        // Las variantes desplazadas en una posición salen de recortar o
        // extender estas regiones en el ciclo interno que las necesite.
        for (const variable of monotone) {
            const boundary = symbolAffine(variable.name);

            if (variable.sign > 0) {
                const done = shift(boundary, -1);

                candidates.push(
                    { ...region, from: boundary },
                    {
                        ...region,
                        to: done,
                        low: region.from,
                        high: done
                    }
                );
            } else {
                const done = shift(boundary, 1);

                candidates.push(
                    { ...region, to: boundary },
                    {
                        ...region,
                        from: done,
                        low: done,
                        high: region.to
                    }
                );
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

    for (const [key, item] of Object.entries(value)) {
        if (key !== "location" && item != null && typeof item === "object") {
            walk(item, visitor);
        }
    }
}
