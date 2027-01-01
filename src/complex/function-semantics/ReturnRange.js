import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { FactContext } from "../scenario/FactContext.js";
import { createFactEnvironment } from "../scenario/FactTransfer.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { addAffine, constantAffine, subtractAffine, symbolAffine } from "../algebra/AffineForm.js";
import { toAffine } from "../scenario/AffineReading.js";
import { memoizeByIdentity } from "../algebra/IdentityMemo.js";

const OFFSETS = Object.freeze([-1, 0, 1]);
const READ_ONLY_CALLS = new Set([S.LENGTH]);

/**
 * Rango del valor devuelto en función de los parámetros.
 *
 * Los hechos de cada `retornar` (con los invariantes de ciclo del contexto de
 * hechos) se comparan con cada parámetro escalar que la función no reasigna,
 * desplazado en -1, 0 o 1. Una cota vale si vale en todos los `retornar`.
 * Por ejemplo, PARTICION(A, p, r) devuelve `i + 1` con `i ≥ p - 1` (i sólo
 * avanza desde p - 1) e `i ≤ j - 1 ≤ r - 1`: su valor está en `[p, r]`.
 *
 * Las decisiones son exactas: no usan el razonamiento a escala, porque el
 * rango debe valer para cualquier entrada. Las variantes agregan cotas que
 * valen bajo una precondición `x ≤ y` entre dos parámetros; quien llama debe
 * demostrarla.
 *
 * @returns {{ lower: object[], upper: object[], variants: object[] } | null}
 */
export const inferReturnRange = memoizeByIdentity(functionNode => {
    const parameters = (functionNode?.parameters ?? [])
        .filter(parameter => (parameter.dimensions?.length ?? 0) === 0)
        .map(parameter => parameter.identifier?.name)
        .filter(Boolean);
    const arrays = new Set(
        (functionNode?.parameters ?? [])
            .filter(parameter => (parameter.dimensions?.length ?? 0) > 0)
            .map(parameter => parameter.identifier?.name)
            .filter(Boolean)
    );
    const assigned = assignedNames(functionNode?.body);
    const stable = parameters.filter(name => !assigned.has(name));

    // Sólo vale la pena para funciones que devuelven expresiones afines que
    // no son arreglos (los ordenamientos devuelven A).
    if (stable.length === 0 || !returnsScalarAffine(functionNode, arrays)) {
        return null;
    }

    const environment = createFactEnvironment({
        parameterArrays: arrays,
        readOnlyCalls: READ_ONLY_CALLS
    });
    const unconditional = boundsUnder(functionNode, environment, stable, []);

    if (unconditional == null) {
        return null;
    }

    // Con una precondición entre dos parámetros (p ≤ r) pueden valer más
    // cotas: si p > r, PARTICION no recorre nada y devuelve p.
    const variants = [];

    const complete =
        unconditional.lower.length === stable.length &&
        unconditional.upper.length === stable.length;

    for (const low of complete ? [] : stable) {
        for (const high of stable) {
            if (low === high) {
                continue;
            }

            const requires = [{
                affine: subtractAffine(symbolAffine(high), symbolAffine(low)),
                strict: false
            }];
            const bounds = boundsUnder(functionNode, environment, stable, requires);

            if (
                bounds != null &&
                (
                    bounds.lower.length > unconditional.lower.length ||
                    bounds.upper.length > unconditional.upper.length
                )
            ) {
                variants.push(Object.freeze({ requires, ...bounds }));
            }
        }
    }

    if (
        unconditional.lower.length === 0 &&
        unconditional.upper.length === 0 &&
        variants.length === 0
    ) {
        return null;
    }

    return Object.freeze({
        lower: unconditional.lower,
        upper: unconditional.upper,
        variants: Object.freeze(variants)
    });
});

function boundsUnder(functionNode, environment, stable, requires) {
    const returns = [];
    const end = collectReturns(
        functionNode.body?.statements ?? [],
        environment.empty().withInequalities(requires),
        environment,
        returns
    );

    // Un camino que termina sin `retornar` no devuelve un valor acotado.
    if (!end.unreachable || returns.length === 0) {
        return null;
    }

    const values = returns.map(({ context, expression }) =>
        expression == null ? null : { context, value: context.affineOf(expression) }
    );

    if (values.some(item => item?.value == null)) {
        return null;
    }

    const lower = [];
    const upper = [];

    // De la cota más estrecha a la más holgada.
    for (const name of stable) {
        for (const offset of [...OFFSETS].reverse()) {
            const bound = addAffine(symbolAffine(name), constantAffine(offset));

            if (values.every(({ context, value }) =>
                context.decide(">=", subtractAffine(value, bound), undefined, 2) === true
            )) {
                lower.push(bound);
                break;
            }
        }

        for (const offset of OFFSETS) {
            const bound = addAffine(symbolAffine(name), constantAffine(offset));

            if (values.every(({ context, value }) =>
                context.decide("<=", subtractAffine(value, bound), undefined, 2) === true
            )) {
                upper.push(bound);
                break;
            }
        }
    }

    return Object.freeze({
        lower: Object.freeze(lower),
        upper: Object.freeze(upper)
    });
}

function collectReturns(statements, initial, environment, returns) {
    let context = initial;

    for (const statement of statements ?? []) {
        if (context.unreachable) {
            break;
        }

        switch (statement?.type) {
            case NodeTypes.RETURN_STATEMENT:
                if (!statement.isAbrupt) { returns.push({ context, expression: statement.expression ?? null }); }
                return FactContext.unreachable();
            case NodeTypes.IF_STATEMENT:
                for (const branch of environment.branchContexts(statement, context)) {
                    collectReturns(branch.statements, branch.context, environment, returns);
                }
                break;
            case NodeTypes.WHILE_STATEMENT:
                collectReturns(
                    statement.body?.statements,
                    environment.afterGuard(environment.loopHead(statement, context), statement.condition),
                    environment,
                    returns
                );
                break;
            case NodeTypes.FOR_STATEMENT: {
                const initialized = context.assign(
                    statement.initializer?.left,
                    statement.initializer?.right
                );

                collectReturns(
                    statement.body?.statements,
                    environment.afterGuard(environment.loopHead(statement, initialized), statement.condition),
                    environment,
                    returns
                );
                break;
            }
            default:
                break;
        }

        context = environment.step(statement, context);
    }

    return context;
}

function returnsScalarAffine(functionNode, arrays) {
    let found = false;
    let valid = true;
    const visit = value => {
        if (!valid || value == null || typeof value !== "object") {
            return;
        }

        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }

        if (value.type === NodeTypes.RETURN_STATEMENT && value.isAbrupt) {
            return;
        }
        if (value.type === NodeTypes.RETURN_STATEMENT) {
            const expression = value.expression;

            if (
                expression == null ||
                toAffine(expression) == null ||
                (expression.type === NodeTypes.IDENTIFIER && arrays.has(expression.name))
            ) {
                valid = false;
            } else {
                found = true;
            }

            return;
        }

        for (const [key, item] of Object.entries(value)) {
            if (key !== "location") {
                visit(item);
            }
        }
    };

    visit(functionNode?.body);

    return found && valid;
}

function assignedNames(node) {
    const names = new Set();
    const visit = value => {
        if (value == null || typeof value !== "object") {
            return;
        }

        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }

        if (
            value.type === NodeTypes.ASSIGNMENT &&
            value.left?.type === NodeTypes.IDENTIFIER
        ) {
            names.add(value.left.name);
        }

        if (value.type === NodeTypes.READ_STATEMENT) {
            for (const target of value.identifiers ?? value.targets ?? []) {
                if (target?.type === NodeTypes.IDENTIFIER) {
                    names.add(target.name);
                }
            }
        }

        for (const [key, item] of Object.entries(value)) {
            if (key !== "location") {
                visit(item);
            }
        }
    };

    visit(node);

    return names;
}
