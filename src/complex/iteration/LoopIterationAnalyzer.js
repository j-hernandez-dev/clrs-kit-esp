import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { IterationProgression } from "./IterationAnalysis.js";
import { analyzeRelationalLoop } from "./RelationalLoopAnalysis.js";
import { analyzeNonlinearLoop } from "./NonlinearLoopAnalysis.js";
import {
    normalizeCondition,
    boundChanges,
    dependenciesChange,
    identifierName,
    collectIdentifierNames,
    collectWrittenNames
} from "./LoopControlVariables.js";
import { analyzeBodyPaths, evaluateBooleanCondition } from "./LoopBodyPathAnalysis.js";
import { findWhileControl, parseUpdate } from "./LoopControlUpdates.js";
import {
    analyzeProgression,
    analyzeRelationalInterval,
    analyzeNonlinearProgression,
    createKnownIteration,
    createUnknownIteration
} from "./LoopProgressionAnalysis.js";

export class LoopIterationAnalyzer {

    analyzeFor(node, resolver) {
        const variable =
            identifierName(
                node.initializer?.left
            );

        if (variable == null) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_INITIALIZER_UNSUPPORTED",
                "No se pudo identificar la variable de control del ciclo."
            );
        }

        const bodyPaths =
            analyzeBodyPaths(
                node.body,
                resolver
            );
        if (bodyPaths.allPathsExit) {
            return createKnownIteration({
                node,
                variable,
                progression:
                    IterationProgression.UNKNOWN,
                iterations:
                    Cost.constant(1),
                exact: false,
                boundKind: "upper",
                pathAnalysis: bodyPaths,
                terminationEvidence: [
                    "Todos los caminos factibles salen de la función durante la primera iteración."
                ]
            });
        }

        const condition =
            normalizeCondition(
                node.condition,
                variable
            );

        if (condition == null) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_CONDITION_UNSUPPORTED",
                "La condición del ciclo no tiene una comparación reconocible."
            );
        }

        const incrementVariable =
            identifierName(
                node.increment?.left
            );

        if (incrementVariable !== variable) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_INCREMENT_MISMATCH",
                "El incremento no modifica la variable de control."
            );
        }

        const bodyWrites =
            collectWrittenNames(
                node.body
            );

        if (bodyWrites.has(variable)) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_CONTROL_VARIABLE_MUTATED",
                "El cuerpo modifica la variable de control del ciclo."
            );
        }

        if (
            boundChanges(
                condition.bound,
                bodyWrites
            )
        ) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_BOUND_MUTATED",
                "El límite del ciclo cambia durante la iteración."
            );
        }

        const update =
            parseUpdate(
                node.increment.right,
                variable,
                resolver,
                condition
            );

        const startValue =
            resolver.resolveAbstract(
                node.initializer.right
            );
        const boundValue =
            resolver.resolveAbstract(
                condition.bound
            );

        return analyzeProgression({
            node,
            variable,
            condition,
            update,
            start: startValue.expression,
            bound: boundValue.expression,
            startValue,
            boundValue,
            updateExact:
                !bodyPaths.hasEarlyExit,
            boundKind:
                bodyPaths.hasEarlyExit
                    ? "upper"
                    : "tight",
            pathAnalysis: bodyPaths
        });
    }

    analyzeWhile(node, resolver) {
        const conditionValue =
            evaluateBooleanCondition(
                node.condition,
                resolver
            );
        const bodyPaths =
            analyzeBodyPaths(
                node.body,
                resolver
            );
        const bodyWrites =
            collectWrittenNames(
                node.body
            );
        const conditionChanges =
            [...collectIdentifierNames(
                node.condition
            )].some(name =>
                bodyWrites.has(name)
            );

        if (conditionValue === false) {
            return createKnownIteration({
                node,
                variable: null,
                progression:
                    IterationProgression.UNKNOWN,
                iterations:
                    Cost.constant(0),
                exact: true,
                pathAnalysis: bodyPaths,
                terminationEvidence: [
                    "La condición inicial es siempre falsa."
                ]
            });
        }

        if (bodyPaths.allPathsExit) {
            return createKnownIteration({
                node,
                variable: null,
                progression:
                    IterationProgression.UNKNOWN,
                iterations:
                    Cost.constant(1),
                exact:
                    conditionValue === true,
                boundKind:
                    conditionValue === true
                        ? "tight"
                        : "upper",
                pathAnalysis: bodyPaths,
                terminationEvidence: [
                    "Todos los caminos factibles salen de la función durante la primera iteración."
                ]
            });
        }

        if (
            conditionValue === true &&
            !conditionChanges
        ) {
            const conditional =
                bodyPaths.hasEarlyExit;
            const code =
                conditional
                    ? "CLRS_ITERATION_TERMINATION_CONDITIONAL"
                    : "CLRS_ITERATION_NON_TERMINATING";
            const message =
                conditional
                    ? "La condición del ciclo es siempre verdadera y sólo algunos caminos salen de la función."
                    : "La condición del ciclo es siempre verdadera y ningún camino factible produce una salida.";

            return createUnknownIteration(
                node,
                code,
                message,
                null,
                { pathAnalysis: bodyPaths }
            );
        }

        const relational = analyzeRelationalLoop(
            node,
            resolver
        );

        if (relational != null) {
            return analyzeRelationalInterval({
                node,
                relational,
                pathAnalysis: bodyPaths
            });
        }

        const nonlinear = analyzeNonlinearLoop(
            node,
            resolver
        );

        if (nonlinear != null) {
            const mutatedBound =
                [...collectIdentifierNames(
                    node.condition
                )].some(name =>
                    name !==
                        nonlinear.variable &&
                    bodyWrites.has(name)
                );

            if (mutatedBound) {
                return createUnknownIteration(
                    node,
                    "CLRS_ITERATION_BOUND_MUTATED",
                    "El límite de la guarda no lineal cambia durante la iteración.",
                    nonlinear.variable,
                    { pathAnalysis: bodyPaths }
                );
            }

            return analyzeNonlinearProgression({
                node,
                nonlinear,
                pathAnalysis: bodyPaths
            });
        }

        const discovery =
            findWhileControl(
                node,
                resolver
            );

        if (discovery.candidate == null) {
            return createUnknownIteration(
                node,
                discovery.code,
                discovery.message,
                null,
                {
                    pathAnalysis:
                        discovery
                            .pathAnalysis ??
                        bodyPaths
                }
            );
        }

        const {
            variable,
            condition,
            update,
            dependencies,
            movingBoundNames,
            updateExact,
            updateBoundKind,
            pathAnalysis,
            updates,
            controlUpdate = null,
            rounded = false
        } = discovery.candidate;

        if (
            boundChanges(
                condition.bound,
                bodyWrites,
                variable,
                movingBoundNames
            )
        ) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_BOUND_MUTATED",
                "El límite del ciclo cambia durante la iteración.",
                variable,
                { pathAnalysis }
            );
        }

        if (
            dependenciesChange(
                dependencies,
                bodyWrites,
                variable
            )
        ) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_STEP_MUTATED",
                "El valor utilizado para actualizar la variable de control cambia dentro del ciclo.",
                variable,
                { pathAnalysis }
            );
        }

        const startValue =
            resolver.getAbstract(variable);
        const boundValue =
            resolver.resolveAbstract(
                condition.bound
            );

        return analyzeProgression({
            node,
            variable,
            condition,
            update,
            start: startValue.expression,
            bound: boundValue.expression,
            startValue,
            boundValue,
            updateExact,
            boundKind:
                updateBoundKind,
            pathAnalysis,
            updates,
            controlUpdate,
            rounded
        });
    }
}

// Las utilidades siguen disponibles desde el punto de entrada anterior.
export { collectIdentifierNames, collectWrittenNames } from "./LoopControlVariables.js";
