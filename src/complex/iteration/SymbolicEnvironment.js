import {
    requireCostExpression
} from "../algebra/CostExpression.js";
import {
    CostExpressionFactory as Cost
} from "../algebra/CostExpressionFactory.js";
import {
    areCostExpressionsEquivalent,
    canonicalizeCostExpression
} from "../algebra/CostExpressionCanonicalizer.js";
import {
    createAbstractValue,
    joinAbstractValues,
    refineAbstractValue,
    symbolicAbstractValue,
    withAbstractExpression
} from "../abstract-domain/index.js";
import {
    requireAbstractConstraint
} from "../abstract-domain/index.js";
import { Octagon } from "../abstract-domain/Octagon.js";
import { unknownValueName } from "../algebra/InternalNameMark.js";

export class SymbolicEnvironment {

    static fromSnapshot(snapshot) {
        if (
            snapshot?.kind !==
            "symbolic-environment"
        ) {
            throw new TypeError(
                "A symbolic environment snapshot is required."
            );
        }

        return new SymbolicEnvironment(
            new Map(
                snapshot.bindings.map(
                    binding => [
                        binding.name,
                        binding
                    ]
                )
            ),
            snapshot.constraints,
            snapshot.reachable,
            snapshot.relations
        );
    }

    constructor(
        bindings = new Map(),
        constraints = [],
        reachable = true,
        relations = Octagon.empty()
    ) {
        this.bindings =
            new Map(
                [...bindings.entries()]
                    .map(([name, value]) => [
                        name,
                        isBinding(value)
                            ? value
                            : createBinding(
                                name,
                                value
                            )
                    ])
            );
        this.constraints =
            new Map(
                [...constraints]
                    .map(constraint => {
                        requireAbstractConstraint(
                            constraint
                        );

                        return [
                            constraint.key,
                            constraint
                        ];
                    })
            );
        this.reachable = Boolean(reachable);
        this.relations = relations;
    }

    clone() {
        const copy = new SymbolicEnvironment();

        copy.bindings = new Map(this.bindings);
        copy.constraints = new Map(this.constraints);
        copy.reachable = this.reachable;
        copy.relations = this.relations;

        return copy;
    }

    define(
        name,
        expression = Cost.symbol(name),
        options = {}
    ) {
        const binding =
            createBinding(
                name,
                expression,
                options
            );

        this.bindings.set(
            name,
            binding
        );
        // Los símbolos relacionales nombran el valor actual, no la
        // expresión histórica usada por las fórmulas de costo.
        if (options.relations != null) {
            this.relations = options.relations;
        } else {
            this.relations = this.relations.forget(new Set([name]));
        }

        return binding.expression;
    }

    /**
     * Al empezar una vuelta de un ciclo, el símbolo de cada variable que éste
     * escribe designa su valor en esa vuelta. Un valor anterior que se
     * expresaba con esos símbolos deja de poder escribirse así: `t = i` antes
     * del ciclo no es la `i` de cada vuelta.
     */
    enterLoop(names, point) {
        const written = new Set(names);

        for (const name of written) {
            this.bindings.delete(name);
        }

        this.relations = this.relations.forget(written);
        this.forgetConstraintsOn(written);

        for (const [name, binding] of [...this.bindings]) {
            if ([...collectCostSymbols(binding.expression)].some(symbol => written.has(symbol))) {
                this.defineUnknown(name, point, {
                    value: binding.abstractValue,
                    relations: this.relations
                });
            }
        }
    }

    /**
     * `name` recibe en `point` un valor que no se puede expresar con los
     * demás. `value` y `relations` son los hechos que se conocen de él.
     */
    defineUnknown(name, point, { value = null, relations = null } = {}) {
        const symbol = Cost.symbol(unknownValueName(name, point));

        return this.define(name, symbol, {
            dependencies: [name],
            exact: false,
            source: "unknown-value",
            relations,
            abstractValue: value == null ? null : withAbstractExpression(value, symbol)
        });
    }

    /**
     * Las restricciones guardan valores resueltos: dentro de un ciclo, el
     * símbolo `m` nombra el valor de `m` al empezar la vuelta. Al cambiar de
     * vuelta las restricciones viejas sobre `m` ya no hablan del valor nuevo
     * y se descartan.
     */
    forgetConstraintsOn(names) {
        const forgotten = new Set(names);

        if (forgotten.size === 0) {
            return this;
        }

        for (const [key, constraint] of this.constraints) {
            const symbols = new Set();

            for (const side of [constraint.left, constraint.right]) {
                if (side != null && typeof side === "object") {
                    collectCostSymbols(side, symbols);
                }
            }

            if ([...symbols].some(symbol => forgotten.has(symbol))) {
                this.constraints.delete(key);
            }
        }

        return this;
    }

    has(name) {
        return this.bindings.has(name);
    }

    get(name) {
        return this.getBinding(name)
            ?.expression ??
            Cost.symbol(name);
    }

    getAbstract(name) {
        return this.getBinding(name)
            ?.abstractValue ??
            symbolicAbstractValue(name);
    }

    getBinding(name) {
        return this.bindings.get(name) ??
            null;
    }

    assume(constraint) {
        requireAbstractConstraint(constraint);

        if (this.reachable) {
            this.constraints.set(
                constraint.key,
                constraint
            );
        }

        return this;
    }

    refine(name, interval) {
        const current = this.getAbstract(name);
        const refined = refineAbstractValue(
            current,
            interval
        );

        if (refined == null) {
            this.reachable = false;
            return null;
        }

        const binding = this.getBinding(name);

        this.define(
            name,
            current.expression,
            {
                dependencies:
                    binding?.dependencies ??
                    new Set([name]),
                exact: binding?.exact ??
                    current.exact,
                source:
                    binding?.source ??
                    "constraint-refinement",
                relations: this.relations,
                abstractValue: refined
            }
        );

        return refined;
    }

    getConstraints() {
        return [...this.constraints.values()];
    }

    /**
     * Unión de las ramas que llegan a `point`. Una variable con valores
     * distintos recibe ahí un valor desconocido nuevo.
     */
    merge(environments, point) {
        const candidates =
            environments
                .map(environment =>
                    environment instanceof
                        SymbolicEnvironment
                        ? environment
                        : environment.environment
                )
                .filter(environment =>
                    environment?.reachable
                );

        if (candidates.length === 0) {
            this.bindings = new Map();
            this.constraints = new Map();
            this.relations = Octagon.empty();
            this.reachable = false;
            return this;
        }

        const commonNames =
            [...candidates[0]
                .bindings.keys()]
                .filter(name =>
                    candidates.every(
                        environment =>
                            environment.has(name)
                    )
                );
        const merged = new Map();
        // Definida sólo en algunas ramas: en las demás conserva el valor con
        // el que empezó la vuelta, que nombra su propio símbolo.
        const partial = new Set(
            candidates.flatMap(environment =>
                [...environment.bindings.keys()]
            ).filter(name => !commonNames.includes(name))
        );

        for (const name of commonNames) {
            const bindings =
                candidates.map(environment =>
                    environment.getBinding(name)
                );
            const first = bindings[0];
            const equivalent = bindings.every(binding =>
                areCostExpressionsEquivalent(
                    binding.expression,
                    first.expression
                )
            );
            const expression = equivalent
                ? first.expression
                : Cost.symbol(unknownValueName(name, point));
            const abstractValue =
                joinAbstractValues(
                    bindings.map(binding =>
                        binding.abstractValue
                    ),
                    expression
                );

            merged.set(
                name,
                createBinding(
                    name,
                    abstractValue.expression,
                    {
                        dependencies:
                            new Set([
                                ...(equivalent ? [] : [name]),
                                ...bindings.flatMap(binding =>
                                    binding.dependencies
                                )
                            ]),
                        exact:
                            equivalent &&
                            bindings.every(binding =>
                                binding.exact
                            ),
                        source: "branch-merge",
                        abstractValue
                    }
                )
            );
        }

        this.bindings = merged;
        this.relations = Octagon.join(candidates.map(candidate => candidate.relations));
        this.constraints = commonConstraints(
            candidates
        );
        this.reachable = true;

        for (const name of partial) {
            this.defineUnknown(name, point, { relations: this.relations });
        }

        return this;
    }

    hasSameFacts(other) {
        return this.constraints.size === other.constraints.size &&
            [...this.constraints.keys()].every(key => other.constraints.has(key)) &&
            this.relations.equals(other.relations);
    }

    /** Hechos que valen en todos los estados que llegan a este punto. */
    keepCommonFacts(environments) {
        this.relations = Octagon.join(environments.map(environment => environment.relations));

        for (const key of this.constraints.keys()) {
            if (!environments.every(environment => environment.constraints.has(key))) {
                this.constraints.delete(key);
            }
        }
    }

    entries() {
        return [...this.bindings.values()];
    }

    snapshot() {
        return new SymbolicEnvironmentSnapshot(
            this.entries(),
            this.getConstraints(),
            this.reachable,
            this.relations
        );
    }
}

class SymbolicEnvironmentSnapshot {

    constructor(
        bindings = [],
        constraints = [],
        reachable = true,
        relations = Octagon.empty()
    ) {
        this.kind = "symbolic-environment";
        this.bindings =
            Object.freeze([
                ...bindings
            ]);
        this.constraints =
            Object.freeze([
                ...constraints
            ]);
        this.relations = relations;
        this.reachable = Boolean(reachable);

        Object.freeze(this);
    }

    get(name) {
        return this.bindings.find(
            binding =>
                binding.name === name
        ) ?? null;
    }

    has(name) {
        return this.get(name) != null;
    }

    getConstraints() {
        return this.constraints;
    }
}

function createBinding(
    name,
    expression,
    options = {}
) {
    requireCostExpression(
        expression,
        `symbolic binding ${name}`
    );

    const canonical =
        canonicalizeCostExpression(
            expression
        );
    const dependencies =
        options.dependencies == null
            ? collectCostSymbols(canonical)
            : new Set(options.dependencies);
    const abstractValue =
        options.abstractValue == null
            ? createAbstractValue({
                expression: canonical,
                exact: options.exact !== false
            })
            : withAbstractExpression(
                options.abstractValue,
                canonical,
                {
                    exact:
                        options.exact ??
                        options.abstractValue.exact
                }
            );

    return Object.freeze({
        kind: "symbolic-binding",
        name,
        expression: canonical,
        abstractValue,
        dependencies:
            Object.freeze([
                ...dependencies
            ]),
        exact:
            options.exact ??
            abstractValue.exact,
        source:
            options.source ??
            "assignment"
    });
}

function commonConstraints(environments) {
    const first = environments[0];
    const common = new Map();

    for (const constraint of first.getConstraints()) {
        if (
            environments.every(environment =>
                environment.constraints.has(
                    constraint.key
                )
            )
        ) {
            common.set(
                constraint.key,
                constraint
            );
        }
    }

    return common;
}

function collectCostSymbols(
    expression,
    names = new Set()
) {
    if (expression.kind === "symbol") {
        names.add(expression.name);
        return names;
    }

    for (const value of Object.values(expression)) {
        if (Array.isArray(value)) {
            for (const item of value) {
                if (
                    item != null &&
                    typeof item === "object" &&
                    typeof item.kind === "string"
                ) {
                    collectCostSymbols(
                        item,
                        names
                    );
                }
            }
        } else if (
            value != null &&
            typeof value === "object" &&
            typeof value.kind === "string"
        ) {
            collectCostSymbols(
                value,
                names
            );
        }
    }

    return names;
}

function isBinding(value) {
    return value?.kind ===
        "symbolic-binding";
}
