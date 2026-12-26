import {
    costExpressionKey
} from "../algebra/CostExpression.js";
import {
    SymbolicValueResolver
} from "../iteration/SymbolicValueResolver.js";
import { Octagon } from "../abstract-domain/Octagon.js";
import {
    CostExpressionFactory as Cost
} from "../algebra/CostExpressionFactory.js";
import { programPoint } from "../algebra/InternalNameMark.js";

/**
 * Estado SSA interno del análisis de complejidad.
 *
 * Las versiones identifican definiciones, pero nunca sustituyen los nombres
 * fuente dentro de las expresiones de costo. De este modo `n#2` no puede
 * filtrarse accidentalmente al clasificador asintótico.
 */
export class SSAEnvironment {

    constructor({
        resolver = new SymbolicValueResolver(),
        bindings = new Map(),
        allocator = null
    } = {}) {
        this.resolver = resolver;
        this.bindings = new Map(bindings);
        this.allocator = allocator ??
            new SSAVersionAllocator();
    }

    clone() {
        return new SSAEnvironment({
            resolver: this.resolver.clone(),
            bindings: this.bindings,
            allocator: this.allocator
        });
    }

    isReachable() {
        return this.resolver.isReachable();
    }

    defineParameter(name, node = null) {
        this.resolver.define(name);
        this.bindings.set(
            name,
            createBinding({
                name,
                version:
                    this.allocator.parameter(
                        name
                    ),
                expression:
                    this.resolver.get(name),
                abstractValue:
                    this.resolver
                        .getAbstract(name),
                definitions:
                    node == null ? [] : [node],
                source: "parameter"
            })
        );

        return this;
    }

    assign(name, expression, node) {
        this.resolver.assign(
            name,
            expression
        );
        this.bindings.set(
            name,
            createBinding({
                name,
                version:
                    this.allocator.definition(
                        node,
                        name
                    ),
                expression:
                    this.resolver.get(name),
                abstractValue:
                    this.resolver
                        .getAbstract(name),
                definitions: [node],
                source: "assignment"
            })
        );

        return this;
    }

    defineUnknown(name, node) {
        this.resolver.defineUnknown(name, programPoint(node));
        this.bindings.set(
            name,
            createBinding({
                name,
                version:
                    this.allocator.definition(
                        node,
                        name
                    ),
                expression:
                    this.resolver.get(name),
                abstractValue:
                    this.resolver
                        .getAbstract(name),
                definitions: [node],
                source: "input"
            })
        );

        return this;
    }

    assume(condition, truth) {
        this.resolver.assume(
            condition,
            truth
        );

        return this;
    }

    /**
     * Al salir de un ciclo, el símbolo de cada variable que éste escribe deja
     * de designar su valor en una vuelta: recibe el del punto de salida.
     */
    leaveLoop(joinKey) {
        const { environment } = this.resolver;

        for (const [name, binding] of this.bindings) {
            if (binding.phiJoinKey !== joinKey) {
                continue;
            }

            environment.defineUnknown(name, blockPoint(joinKey, true), {
                value: this.resolver.getAbstract(name),
                relations: environment.relations
            });
            this.bindings.set(name, renamedBinding(binding, this.resolver));
        }

        return this;
    }

    get(name) {
        return this.bindings.get(name) ??
            null;
    }

    resolve(node) {
        return this.resolver.resolve(node);
    }

    resolveAlternatives(node) {
        return resolveExpressionAlternatives(
            node,
            this
        );
    }

    /**
     * Si los dos estados dicen lo mismo: las mismas definiciones con los mismos
     * valores y los mismos hechos.
     */
    equals(other) {
        return this === other || (
            this.isReachable() === other.isReachable() &&
            this.bindings.size === other.bindings.size &&
            [...this.bindings].every(([name, binding]) =>
                sameBinding(binding, other.bindings.get(name))
            ) &&
            this.resolver.environment.hasSameFacts(other.resolver.environment)
        );
    }

    snapshot() {
        return new SSAStateSnapshot({
            environment:
                this.resolver.snapshot(),
            bindings:
                [...this.bindings.values()],
            reachable:
                this.isReachable()
        });
    }

    widen(joinKey) {
        this.resolver.environment.relations = Octagon.empty();
        this.resolver.environment.constraints =
            new Map();

        for (const [name, binding] of this.bindings) {
            // Un símbolo propio (la entrada o el valor de la vuelta) ya es
            // estable: sólo se olvida lo que se sabía de él.
            if (binding.expression.kind === "symbol") {
                this.resolver.define(name, binding.expression, {
                    exact: false,
                    source: "cfg-widening"
                });
            } else {
                this.resolver.defineUnknown(name, blockPoint(joinKey));
            }

            const symbolic = this.resolver
                .getBinding(name);

            this.bindings.set(
                name,
                createBinding({
                    name,
                    version:
                        this.allocator.phi(
                            `widen:${joinKey}`,
                            name
                        ),
                    expression:
                        symbolic.expression,
                    abstractValue:
                        symbolic.abstractValue,
                    definitions:
                        binding.definitions,
                    source:
                        "cfg-widening",
                    phi: true,
                    phiJoinKey:
                        `widen:${joinKey}`
                })
            );
        }

        return this;
    }

    static merge(environments, allocator, joinKey) {
        const candidates = environments
            .filter(environment =>
                environment?.isReachable()
            );

        if (candidates.length === 0) {
            const unreachable =
                new SSAEnvironment({
                    allocator
                });

            unreachable.resolver
                .environment.reachable = false;
            return unreachable;
        }

        if (candidates.length === 1) {
            return candidates[0].clone();
        }

        const resolver = candidates[0]
            .resolver.clone()
            .merge(
                candidates.map(
                    candidate =>
                        candidate.resolver
                ),
                blockPoint(joinKey)
            );
        const bindings = new Map();

        for (const [name, incoming] of commonBindings(candidates)) {
            const versions = new Set(
                incoming.map(binding =>
                    binding.version
                )
            );

            bindings.set(
                name,
                versions.size === 1
                    ? incoming[0]
                    : phiBinding({
                        name,
                        incoming,
                        resolver,
                        allocator,
                        joinKey
                    })
            );
        }

        return new SSAEnvironment({
            resolver,
            bindings,
            allocator
        });
    }

    /**
     * Estado al empezar cada vuelta de un ciclo: lo que éste no escribe vale lo
     * mismo que a la entrada y lo que escribe, el valor de esa vuelta, que
     * nombra el propio símbolo de la variable. Mientras ninguna vuelta llegue
     * al final, sólo cuenta la entrada.
     *
     * @param {SSAEnvironment[]} entries Estados que llegan desde fuera.
     * @param {SSAEnvironment[]} repeats Estados al terminar una vuelta.
     * @param {Set<string>} written Variables que escribe el ciclo.
     */
    static mergeLoop(entries, repeats, written, allocator, joinKey) {
        const entry = SSAEnvironment.merge(entries, allocator, joinKey);
        const again = repeats.filter(environment => environment?.isReachable());

        if (!entry.isReachable() || again.length === 0) {
            return entry;
        }

        const candidates = [entry, ...again];
        const { resolver } = entry;
        const { environment } = resolver;

        environment.enterLoop(written, blockPoint(joinKey));
        environment.keepCommonFacts(candidates.map(candidate =>
            candidate.resolver.environment
        ));

        const bindings = new Map();

        for (const [name, binding] of entry.bindings) {
            if (!written.has(name)) {
                bindings.set(name, renamedBinding(binding, resolver));
                continue;
            }

            if (!again.every(candidate => candidate.bindings.has(name))) {
                continue;
            }

            resolver.define(name, Cost.symbol(name), {
                exact: false,
                relations: environment.relations,
                source: "loop-phi"
            });
            bindings.set(name, phiBinding({
                name,
                incoming: candidates.map(candidate => candidate.bindings.get(name)),
                resolver,
                allocator,
                joinKey
            }));
        }

        return new SSAEnvironment({
            resolver,
            bindings,
            allocator
        });
    }
}

class SSAStateSnapshot {

    constructor({
        environment,
        bindings = [],
        reachable = true
    }) {
        this.kind = "ssa-state";
        this.environment = environment;
        this.bindings = Object.freeze([
            ...bindings
        ]);
        this.reachable = Boolean(reachable);

        Object.freeze(this);
    }

    get(name) {
        return this.bindings.find(
            binding =>
                binding.name === name
        ) ?? null;
    }

    getConstraints() {
        return this.environment
            .getConstraints();
    }

    createResolver(options = {}) {
        return SymbolicValueResolver
            .fromSnapshot(
                this.environment,
                options
            );
    }

    resolve(node, options = {}) {
        return this.createResolver(options)
            .resolve(node);
    }

    resolveAlternatives(node, options = {}) {
        if (node?.type === "Identifier") {
            return this.get(node.name)
                ?.alternatives ??
                [this.resolve(node, options)];
        }

        return [this.resolve(node, options)];
    }
}

export class SSAVersionAllocator {

    constructor() {
        this.nextVersion = 1;
        this.parameters = new Map();
        this.definitions = new WeakMap();
        this.phis = new Map();
    }

    parameter(name) {
        if (!this.parameters.has(name)) {
            this.parameters.set(
                name,
                this.nextVersion++
            );
        }

        return this.parameters.get(name);
    }

    definition(node, name) {
        let versions =
            this.definitions.get(node);

        if (versions == null) {
            versions = new Map();
            this.definitions.set(
                node,
                versions
            );
        }

        if (!versions.has(name)) {
            versions.set(
                name,
                this.nextVersion++
            );
        }

        return versions.get(name);
    }

    phi(joinKey, name) {
        const key = `${joinKey}:${name}`;

        if (!this.phis.has(key)) {
            this.phis.set(
                key,
                this.nextVersion++
            );
        }

        return this.phis.get(key);
    }
}

/** Variables definidas en todos los estados, con sus definiciones en cada uno. */
function commonBindings(candidates) {
    return [...candidates[0].bindings.keys()]
        .map(name => [
            name,
            candidates.map(candidate => candidate.bindings.get(name))
        ])
        .filter(([, incoming]) => !incoming.includes(undefined));
}

/** Una variable que llega con definiciones distintas a un mismo punto. */
function phiBinding({ name, incoming, resolver, allocator, joinKey }) {
    const { expression, abstractValue } = resolver.getBinding(name);

    return createBinding({
        name,
        version: allocator.phi(joinKey, name),
        expression,
        abstractValue,
        definitions: incoming.flatMap(binding => binding.definitions),
        alternatives: incoming.flatMap(binding => binding.alternatives),
        source: "phi",
        phi: true,
        phiJoinKey: joinKey
    });
}

function sameBinding(left, right) {
    return left === right || (
        right != null &&
        left.version === right.version &&
        sameExpression(left.expression, right.expression) &&
        left.alternatives.length === right.alternatives.length &&
        left.alternatives.every((value, index) => sameExpression(value, right.alternatives[index])) &&
        left.abstractValue.interval.lower === right.abstractValue.interval.lower &&
        left.abstractValue.interval.upper === right.abstractValue.interval.upper
    );
}

function sameExpression(left, right) {
    return left === right || costExpressionKey(left) === costExpressionKey(right);
}

/** La misma definición cuando su valor se escribe ahora con otro símbolo. */
function renamedBinding(binding, resolver) {
    const expression = resolver.get(binding.name);

    return sameExpression(expression, binding.expression)
        ? binding
        : createBinding({
            ...binding,
            expression,
            abstractValue: resolver.getAbstract(binding.name),
            alternatives: null
        });
}

/**
 * Punto del programa donde se unen los caminos que llegan a un bloque. Una
 * variable de un ciclo tiene un valor al llegar a él y otro al salir.
 */
function blockPoint(joinKey, leaving = false) {
    const [, number] = /:b(\d+)/u.exec(joinKey) ?? [null, 0];

    return 2 * Number(number) + (leaving ? 1 : 0);
}

function createBinding({
    name,
    version,
    expression,
    abstractValue,
    definitions = [],
    alternatives = null,
    source,
    phi = false,
    phiJoinKey = null
}) {
    const normalizedAlternatives =
        alternatives == null
            ? [expression]
            : alternatives;

    return Object.freeze({
        kind: "ssa-binding",
        name,
        version,
        displayName: `${name}#${version}`,
        expression,
        abstractValue,
        definitions:
            Object.freeze([
                ...new Set(definitions)
            ]),
        alternatives:
            Object.freeze(
                deduplicateAlternatives(
                    normalizedAlternatives
                )
            ),
        source,
        phi: Boolean(phi),
        phiJoinKey
    });
}

function deduplicateAlternatives(values) {
    const unique = new Map();

    for (const value of values) {
        unique.set(
            costExpressionKey(value),
            value
        );
    }

    return [...unique.values()];
}

function resolveExpressionAlternatives(
    node,
    environment
) {
    if (node?.type === "Identifier") {
        return environment.get(node.name)
            ?.alternatives ??
            [environment.resolve(node)];
    }

    // La expansión combinatoria de expresiones compuestas pertenece a la IR
    // de recurrencias. El CFG conserva la alternativa exacta cuando el
    // argumento es el nombre unido por φ y mantiene una expresión segura para
    // el resto.
    return [environment.resolve(node)];
}
