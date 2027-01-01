import { LENGTH_VALUE } from "../LibraryCallContracts.js";
import { lengthSymbol, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { roundingOf } from "../../standard-library/Rounding.js";
import {
    addAffine,
    constantAffine,
    isConstant,
    scaleAffine,
    subtractAffine,
    symbolAffine
} from "../algebra/AffineForm.js";

// Para decidir un camino se exige igualdad, no equivalencia asintótica.
// En particular no se pueden borrar redondeos, redondear fracciones o
// identificar dos llamadas opacas por tener el mismo nombre.
function safe(form) {
    return form && Number.isSafeInteger(form.constant) &&
        Object.values(form.coefficients).every(Number.isSafeInteger) ? form : null;
}

function exactAffine(expr) {
    switch (expr?.kind) {
        case "constant": return safe(constantAffine(expr.value));
        case "symbol": return symbolAffine(expr.name);
        case "group": return exactAffine(expr.expression);
        case "call": {
            if (expr.args.length !== 1) return null;
            const [arg] = expr.args;
            if (expr.name === S.LENGTH && arg.kind === "symbol") return symbolAffine(lengthSymbol(arg.name));
            const rounding = arg.kind === "constant" ? roundingOf(expr.name) : null;
            return rounding && safe(constantAffine(rounding.round(arg.value)));
        }
        case "difference": {
            const a = exactAffine(expr.left);
            const b = exactAffine(expr.right);
            return a && b && safe(subtractAffine(a, b));
        }
        case "sum":
        case "product": {
            const sum = expr.kind === "sum";
            let value = constantAffine(sum ? 0 : 1);
            for (const part of sum ? expr.terms : expr.factors) {
                const next = exactAffine(part);
                if (!next) return null;
                if (sum) value = safe(addAffine(value, next));
                else if (isConstant(next)) value = safe(scaleAffine(value, next.constant));
                else if (isConstant(value)) value = safe(scaleAffine(next, value.constant));
                else return null;
                if (!value) return null;
            }
            return value;
        }
        default: return null;
    }
}

export function instantiate(form, bindings) {
    if (!safe(form)) return null;
    let result = constantAffine(form.constant);
    for (const [key, coefficient] of Object.entries(form.coefficients)) {
        const value = bindings.get(key);
        if (!value) return null;
        result = safe(addAffine(result, scaleAffine(value, coefficient)));
        if (!result) return null;
    }
    return result;
}

export function bindArguments(parameters, args, outer = null) {
    const bindings = new Map();
    const put = (name, value) => {
        const actual = outer ? instantiate(value, outer) : value;
        if (actual) bindings.set(name, actual);
    };
    parameters.forEach((name, i) => {
        const arg = args[i];
        put(name, exactAffine(arg));
        if (arg?.kind === "symbol") put(lengthSymbol(name), symbolAffine(lengthSymbol(arg.name)));
        if (arg?.kind === "call" && arg.name === LENGTH_VALUE) put(lengthSymbol(name), exactAffine(arg.args[0]));
    });
    return bindings;
}

// El rechazo es local a la llamada. Una condición que no se puede
// traducir no descarta el retorno, ni vuelve obligatorio otro camino.
export function compatibleReturns(summary, args, facts) {
    if (summary.returns.length < 2) return summary.returns;
    const bindings = bindArguments(summary.parameters, args.map(arg => arg.expression));
    return summary.returns.filter(item => item.constraints.every(constraint => {
        const left = instantiate(exactAffine(constraint.left), bindings);
        const right = instantiate(exactAffine(constraint.right), bindings);
        if (!left || !right) return true;
        const difference = safe(subtractAffine(left, right));
        return !difference || facts.decide(constraint.operator, difference) !== false;
    }));
}

/**
 * Hechos afines de una restricción de camino (`p < r` da `r - p > 0`).
 */
export function constraintFacts(constraint, outer = null) {
    const actual = value => outer ? instantiate(value, outer) : value;
    const left = actual(exactAffine(constraint.left));
    const right = actual(exactAffine(constraint.right));

    if (left == null || right == null) {
        return [];
    }

    const difference = addAffine(left, scaleAffine(right, -1));

    switch (constraint.operator) {
        case ">":
            return [{ affine: difference, strict: true }];
        case ">=":
            return [{ affine: difference, strict: false }];
        case "<":
            return [{ affine: scaleAffine(difference, -1), strict: true }];
        case "<=":
            return [{ affine: scaleAffine(difference, -1), strict: false }];
        case "==":
            return [
                { affine: difference, strict: false },
                { affine: scaleAffine(difference, -1), strict: false }
            ];
        default:
            return [];
    }
}

// En un empate, caminos distintos pueden devolver el mismo valor. Por
// ejemplo si i <= n, el segundo retorno de min(i,n) exige a su vez
// i >= n. Para usar i se prueba la igualdad en CADA camino factible.
export function commonReturn(summary, args, facts, paths, values) {
    if (values.length < 2 || values.length > 8 || !paths.some(item => item.constraints.length)) return null;
    const forms = values.map(value => exactAffine(value.expression));
    if (!forms.every(Boolean)) return null;
    const bindings = bindArguments(summary.parameters, args.map(arg => arg.expression));
    const contexts = paths.map(path => facts.withInequalities(
        path.constraints.flatMap(item => constraintFacts(item, bindings))
    ));
    const index = forms.findIndex(candidate => forms.every((form, i) => {
        const difference = safe(subtractAffine(candidate, form));
        return difference && contexts[i].decide("==", difference) === true;
    }));
    return values[index] ?? null;
}

/**
 * `maximum` si todo camino devuelve la mayor de las alternativas de la función;
 * `minimum`, si la menor. Se decide con sus parámetros: vale para cualquier
 * argumento.
 */
export function extremumOfReturns({ returns }, facts) {
    const forms = returns.map(item => exactAffine(item.expression));

    if (returns.length < 2 || returns.length > 8 || forms.includes(null)) {
        return null;
    }

    const contexts = returns.map(item => facts.withInequalities(
        item.constraints.flatMap(constraint => constraintFacts(constraint))
    ));
    const always = operator => contexts.every((context, index) =>
        forms.every((form, other) => other === index ||
            context.decide(operator, subtractAffine(forms[index], form)) === true)
    );

    return always(">=") ? "maximum" : always("<=") ? "minimum" : null;
}
