import { evaluatedEntries, logicalValue } from "../ir/ExpressionEvaluation.js";
import {
    NodeTypes
} from "../../ast/core/NodeTypes.js";
import { semanticGuard } from "../ir/SemanticExpression.js";
import {
    CostExpressionFactory as Cost
} from "../algebra/CostExpressionFactory.js";
import {
    simplifyCostExpression
} from "../algebra/CostExpressionSimplifier.js";
import {
    applyAbstractFunctionEffect,
    binaryAbstractValue,
    compareAbstractValues,
    constantAbstractValue,
    createAbstractConstraint,
    createAbstractInterval,
    unaryAbstractValue,
    unknownAbstractValue,
    withAbstractExpression
} from "../abstract-domain/index.js";
import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import {
    SymbolicEnvironment
} from "./SymbolicEnvironment.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { calledValueName, programPoint } from "../algebra/InternalNameMark.js";
import { givesSameBlock } from "../memory/MemoryNames.js";
import { gathersElements, LENGTH_VALUE, resultLength, writesNewLength } from "../LibraryCallContracts.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { scaleAffine, subtractAffine, symbolAffine } from "../algebra/AffineForm.js";
import { toAffine } from "../scenario/AffineReading.js";
import { FLIPPED_COMPARISON, isComparison, NEGATED_COMPARISON } from "../ir/ComparisonOperators.js";

/**
 * Mantiene valores simbólicos y hechos abstractos conocidos antes de cada
 * instrucción. La expresión histórica se conserva para el cálculo de costo;
 * intervalos, signos y restricciones sólo agregan pruebas seguras.
 */
export class SymbolicValueResolver {

    static fromSnapshot(
        snapshot,
        options = {}
    ) {
        return new SymbolicValueResolver(
            SymbolicEnvironment.fromSnapshot(
                snapshot
            ),
            options
        );
    }

    constructor(
        environment =
            new SymbolicEnvironment(),
        options = {}
    ) {
        this.environment =
            environment instanceof
                SymbolicEnvironment
                ? environment
                : new SymbolicEnvironment(
                    environment
                );
        this.structuralLengths = options.structuralLengths;
        this.functionSummaryResolver =
            options.functionSummaryResolver ??
            null;
    }

    clone() {
        return new SymbolicValueResolver(
            this.environment.clone(),
            {
                structuralLengths: this.structuralLengths,
                functionSummaryResolver:
                    this.functionSummaryResolver
            }
        );
    }

    merge(resolvers, point) {
        this.environment.merge(
            resolvers.map(resolver =>
                resolver.environment
            ),
            point
        );

        return this;
    }

    snapshot() {
        return this.environment
            .snapshot();
    }

    define(
        name,
        expression = Cost.symbol(name),
        options = {}
    ) {
        return this.environment.define(
            name,
            expression,
            options
        );
    }

    enterLoop(names, point) {
        this.environment.enterLoop(names, point);
    }

    defineUnknown(name, point) {
        return this.environment.defineUnknown(name, point);
    }

    assign(name, astExpression) {
        const source = unwrapGroup(astExpression);

        // Un bloque de memoria se conoce por la variable que lo guarda.
        if (source?.givesPointer === true && !givesSameBlock(source.identifier.name)) {
            return this.defineUnknown(name, programPoint(source));
        }

        const value = this.resolveAbstract(
            astExpression
        );
        const dependencies =
            this.resolveDependencies(
                astExpression
            );

        this.define(
            name,
            value.expression,
            {
                dependencies,
                source: "assignment",
                relations: assignRelations(this.environment.relations, name, astExpression),
                abstractValue: value
            }
        );

        return value.expression;
    }

    get(name) {
        return this.environment.get(name);
    }

    getAbstract(name) {
        return this.environment.getAbstract(name);
    }

    getBinding(name) {
        return this.environment
            .getBinding(name);
    }

    has(name) {
        return this.environment.has(name);
    }

    isReachable() {
        return this.environment.reachable;
    }

    getConstraints() {
        return this.environment
            .getConstraints();
    }

    /**
     * Conserva la condición de camino, refina intervalos directos y
     * propaga relaciones numéricas entre los valores actuales.
     */
    assume(condition, truth = true) {
        this.assumeCondition(
            condition,
            truth
        );

        return this;
    }

    resolveDependencies(
        node,
        dependencies = new Set()
    ) {
        if (
            node == null ||
            typeof node !== "object"
        ) {
            return dependencies;
        }

        if (
            node.type ===
            NodeTypes.IDENTIFIER
        ) {
            dependencies.add(node.name);
            const binding =
                this.getBinding(node.name);

            for (
                const dependency
                of binding?.dependencies ?? []
            ) {
                dependencies.add(dependency);
            }

            return dependencies;
        }

        for (
            const [key, value]
            of evaluatedEntries(node)
        ) {
            if (
                key === "location" ||
                key === "type"
            ) {
                continue;
            }

            if (Array.isArray(value)) {
                for (const item of value) {
                    this.resolveDependencies(
                        item,
                        dependencies
                    );
                }
            } else {
                this.resolveDependencies(
                    value,
                    dependencies
                );
            }
        }

        return dependencies;
    }

    resolve(node) {
        return this.resolveAbstract(node)
            .expression;
    }

    resolveAbstract(node) {
        if (
            node == null ||
            typeof node !== "object"
        ) {
            return unknownAbstractValue();
        }

        switch (node.type) {
            case NodeTypes.NUMBER_LITERAL:
            case NodeTypes.SCIENTIFIC_LITERAL:
                return constantAbstractValue(
                    Number(node.value)
                );
            case NodeTypes.BOOLEAN_LITERAL:
                return constantAbstractValue(
                    node.value === "TRUE" || node.value === true
                        ? 1
                        : 0
                );
            case NodeTypes.IDENTIFIER:
                return this.getAbstract(
                    node.name
                );
            case NodeTypes.GROUP_EXPRESSION:
                return this.resolveGroupAbstract(
                    node
                );
            case NodeTypes.UNARY:
                return this.resolveUnaryAbstract(
                    node
                );
            case NodeTypes.LOGICAL_NOT:
                return this.resolveLogicalNotAbstract(
                    node
                );
            case NodeTypes.LOGICAL_EXPRESSION:
                return this.resolveLogicalAbstract(
                    node
                );
            case NodeTypes.BINARY_EXPRESSION:
                return this.resolveBinaryAbstract(
                    node
                );
            case NodeTypes.FUNCTION_CALL:
                return this.resolveCallAbstract(
                    node
                );
            case NodeTypes.ACCESS:
                return unknownAbstractValue();
            default:
                return unknownAbstractValue();
        }
    }

    resolveGroupAbstract(node) {
        const value = this.resolveAbstract(
            node.expression
        );

        return withAbstractExpression(
            value,
            Cost.group(value.expression)
        );
    }

    resolveUnaryAbstract(node) {
        const operand = this.resolveAbstract(
            node.operand
        );
        const expression = node.operator === "+"
            ? operand.expression
            : node.operator === "-"
                ? simplifyCostExpression(
                    Cost.product([
                        Cost.constant(-1),
                        operand.expression
                    ])
                )
                : Cost.unknown();

        return unaryAbstractValue(
            node.operator,
            operand,
            expression
        );
    }

    resolveBinaryAbstract(node) {
        const left = this.resolveAbstract(
            node.left
        );
        const right = this.resolveAbstract(
            node.right
        );

        if (isComparison(node.operator)) {
            const comparison =
                compareAbstractValues(
                    left,
                    right,
                    node.operator
                ) ?? this.environment.relations.decide(node.operator, differenceOf(node));

            return comparison == null
                ? unknownAbstractValue()
                : constantAbstractValue(
                    comparison ? 1 : 0
                );
        }

        const expression = binaryExpression(
            node.operator,
            left.expression,
            right.expression
        );

        return binaryAbstractValue(
            node.operator,
            left,
            right,
            expression
        );
    }

    resolveLogicalNotAbstract(node) {
        const truth = this.evaluateCondition(
            node.operand
        );

        return truth == null
            ? unknownAbstractValue()
            : constantAbstractValue(
                truth ? 0 : 1
            );
    }

    resolveLogicalAbstract(node) {
        const truth = logicalValue(node.operator,
            this.evaluateCondition(node.left),
            () => this.evaluateCondition(node.right));
        return truth == null ? unknownAbstractValue() : constantAbstractValue(Number(truth));
    }

    resolveCallAbstract(node) {
        if (givesSameBlock(node.identifier.name)) {
            return this.resolveAbstract(node.arguments[0]);
        }
        if (node.identifier.name === S.LENGTH) {
            const size = this.structuralLengths?.get(node.arguments[0]);
            if (size?.kind === "constant") return constantAbstractValue(size.value);
            if (size) return applyAbstractFunctionEffect(
                { kind: "size" }, [this.resolveAbstract(node.arguments[0])], size
            );
        }
        // De una cadena o un arreglo nuevos se sabe lo que miden, que es lo que
        // importa a un ciclo que los recorre. Si cambian después lo dice MeasureStability.
        const size = gathersElements(node) || writesNewLength(node) ? resultLength(node, this.lengthFacts(node)) : null;
        if (size) return unknownAbstractValue(Cost.call(LENGTH_VALUE, [simplifyCostExpression(size)]));
        const args = (node.arguments ?? [])
            .map(argument =>
                this.resolveAbstract(argument)
            );
        const definition =
            getStandardLibraryDefinition(
                node.identifier.name
            );

        if (definition == null) {
            const resolved =
                this.functionSummaryResolver
                    ?.resolveCall(
                        node.identifier.name,
                        args,
                        {
                            node,
                            constraints:
                                this.getConstraints()
                        }
                    ) ??
                null;

            if (resolved != null) {
                return resolved;
            }
        }

        const isOpaque = [undefined, StandardLibrarySymbolicEffect.OPAQUE]
            .includes(definition?.symbolicEffect.kind);

        return applyAbstractFunctionEffect(
            definition?.symbolicEffect,
            args,
            Cost.call(
                isOpaque
                    ? calledValueName(node.identifier.name, programPoint(node))
                    : node.identifier.name,
                args.map(argument =>
                    argument.expression
                )
            )
        );
    }

    /** Lo que se sabe de lo que recibe una llamada. Una cadena no cambia; un arreglo con nombre, sí, así que de él no se dice nada. */
    lengthFacts(call) {
        const valueOf = node => this.resolveAbstract(node).expression;
        return {
            length: name => {
                const value = call.identifier.name === S.FILL ? null : valueOf({ type: NodeTypes.IDENTIFIER, name });
                if (value?.kind === "symbol") return Cost.call(S.LENGTH, [value]);
                return value?.kind === "call" && value.name === LENGTH_VALUE ? value.args[0] : null;
            },
            rows: () => null,
            number: node => valueOf(node).value ?? null,
            valueOf
        };
    }

    // Al excluir código del informe sólo usamos hechos del punto actual.
    // Una conjunción imposible es falsa; si es imposible negar todos los
    // disyuntos, la disyunción es verdadera. No se ejecutan llamadas.
    flowTruth(node) {
        if (node.type === NodeTypes.IDENTIFIER) return this.evaluateCondition(node);
        const relations = this.environment.relations;
        if (node.type === NodeTypes.BINARY_EXPRESSION) {
            return relations.decide(node.operator, differenceOf(node));
        }
        if (node.type !== NodeTypes.LOGICAL_EXPRESSION) return null;
        const truth = node.operator === "&&";
        const pending = [node];
        let state = relations;
        for (let i = 0; i < 64 && pending.length; i++) {
            const part = semanticGuard(pending.pop());
            if (part.type === NodeTypes.LOGICAL_EXPRESSION && part.operator === node.operator) {
                pending.push(part.right, part.left);
            } else if (part.type === NodeTypes.BINARY_EXPRESSION && isComparison(part.operator)) {
                const operator = truth ? part.operator : NEGATED_COMPARISON[part.operator];
                const difference = differenceOf(part);
                if (state.decide(operator, difference) === false) return !truth;
                state = constrain(state, difference, operator);
                if (state.bottom) return !truth;
            }
        }
        return null;
    }

    evaluateCondition(source) {
        const node = semanticGuard(source);
        if (
            node?.type ===
            NodeTypes.LOGICAL_NOT
        ) {
            const value = this.evaluateCondition(
                node.operand
            );

            return value == null
                ? null
                : !value;
        }

        if (
            node?.type ===
            NodeTypes.LOGICAL_EXPRESSION
        ) {
            return logicalValue(node.operator,
                this.evaluateCondition(node.left),
                () => this.evaluateCondition(node.right));
        }

        if (
            node?.type ===
                NodeTypes.BINARY_EXPRESSION &&
            isComparison(
                node.operator
            )
        ) {
            return compareAbstractValues(
                this.resolveAbstract(node.left),
                this.resolveAbstract(node.right),
                node.operator
            ) ?? this.environment.relations.decide(node.operator, differenceOf(node));
        }

        const expression = this.resolve(node);
        const numeric = constantNumber(expression);

        return numeric == null
            ? null
            : Boolean(numeric);
    }

    assumeCondition(source, truth) {
        const node = semanticGuard(source);
        if (!this.isReachable()) {
            return;
        }

        if (
            node?.type ===
            NodeTypes.LOGICAL_NOT
        ) {
            this.assumeCondition(
                node.operand,
                !truth
            );
            return;
        }

        if (
            node?.type ===
            NodeTypes.LOGICAL_EXPRESSION
        ) {
            if (
                node.operator === "&&" &&
                truth ||
                node.operator === "||" &&
                !truth
            ) {
                this.assumeCondition(
                    node.left,
                    truth
                );
                this.assumeCondition(
                    node.right,
                    truth
                );
            }

            return;
        }

        if (
            node?.type !==
                NodeTypes.BINARY_EXPRESSION ||
            !isComparison(
                node.operator
            )
        ) {
            return;
        }

        // Suponer la condición falsa es suponer su negación (`a < b` falso
        // es `a >= b`, `m == 2` falso es `m != 2`), no intercambiar los
        // operandos.
        const operator = truth
            ? node.operator
            : NEGATED_COMPARISON[node.operator];
        const left = this.resolveAbstract(
            node.left
        );
        const right = this.resolveAbstract(
            node.right
        );
        const evaluated =
            compareAbstractValues(
                left,
                right,
                operator
            );

        const difference = differenceOf(node);
        const relations = this.environment.relations;
        if (evaluated === false || relations.decide(operator, difference) === false) {
            this.environment.reachable = false;
            return;
        }

        this.environment.relations = constrain(relations, difference, operator);
        if (this.environment.relations.bottom) {
            this.environment.reachable = false;
            return;
        }
        this.environment.assume(
            createAbstractConstraint({
                left: left.expression,
                operator,
                right: right.expression
            })
        );
        this.refineDirectComparison(
            node.left,
            operator,
            right,
            node.right
        );
    }

    refineDirectComparison(
        leftNode,
        operator,
        rightValue,
        rightNode
    ) {
        if (
            leftNode?.type ===
            NodeTypes.IDENTIFIER
        ) {
            this.refineIdentifier(
                leftNode.name,
                operator,
                rightValue.interval
            );
            return;
        }

        if (
            rightNode?.type ===
            NodeTypes.IDENTIFIER
        ) {
            this.refineIdentifier(
                rightNode.name,
                FLIPPED_COMPARISON[operator],
                this.resolveAbstract(
                    leftNode
                ).interval
            );
        }
    }

    refineIdentifier(name, operator, interval) {
        let refinement = null;

        switch (operator) {
            case "<":
            case "<=":
                refinement = createAbstractInterval(
                    -Infinity,
                    interval.upper
                );
                break;
            case ">":
            case ">=":
                refinement = createAbstractInterval(
                    interval.lower,
                    Infinity
                );
                break;
            case "==":
                refinement = interval;
                break;
            default:
                return;
        }

        this.environment.refine(
            name,
            refinement
        );
    }
}

// En el CFG no hay memoria de alias: las relaciones con Longitud se
// reservan al contexto de hechos, donde sí se invalidan por efectos.
function differenceOf(node) {
    const left = toAffine(node.left, false);
    const right = toAffine(node.right, false);
    return left && right ? subtractAffine(left, right) : null;
}

function constrain(relations, difference, operator) {
    if (!difference || operator === "!=") return relations;
    const facts = [];
    if (operator === ">" || operator === ">=" || operator === "==") {
        facts.push({ affine: difference, strict: operator === ">" });
    }
    if (operator === "<" || operator === "<=" || operator === "==") {
        facts.push({ affine: scaleAffine(difference, -1), strict: operator === "<" });
    }
    return relations.extend(facts);
}

function assignRelations(relations, name, expression) {
    const value = toAffine(expression, false);
    if (value && Object.hasOwn(value.coefficients, name)) {
        if (Object.keys(value.coefficients).length === 1) {
            return relations.shift(name, value.coefficients[name], value.constant);
        }
        return relations.forget(new Set([name]));
    }
    const remaining = relations.forget(new Set([name]));
    return value ? constrain(remaining, subtractAffine(symbolAffine(name), value), "==") : remaining;
}

function binaryExpression(
    operator,
    left,
    right
) {
    switch (operator) {
        case "+":
            return Cost.sum([
                left,
                right
            ]);
        case "-":
            return Cost.difference(
                left,
                right
            );
        case "*":
            return Cost.product([
                left,
                right
            ]);
        case "/":
            return Cost.quotient(
                left,
                right
            );
        case "^":
            return Cost.power(
                left,
                right
            );
        default:
            return Cost.unknown();
    }
}

function constantNumber(expression) {
    const simplified =
        simplifyCostExpression(expression);

    return simplified.kind ===
        "constant"
        ? simplified.value
        : null;
}
