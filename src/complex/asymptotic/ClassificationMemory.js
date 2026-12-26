import { isCostName } from "../algebra/CostName.js";
import { memoizeByIdentity } from "../algebra/IdentityMemo.js";
import { calledNames } from "../algebra/CostExpressionParts.js";

/**
 * El orden de una expresión sólo depende de ella y de su contexto, salvo que
 * contenga el costo de una función: resolverlo depende de qué funciones se están
 * resolviendo y deja constancia de cada llamada.
 */
const callsFunctions = memoizeByIdentity(expression =>
    [...calledNames(expression)].some(isCostName)
);

/**
 * Recuerda la clasificación de cada expresión en cada contexto.
 *
 * @template Order
 * @param {(expression: object, context: object) => Order} classify
 * @returns {(expression: object, context: object) => Order}
 */
export function rememberClassification(classify) {
    const ordersByContext = new WeakMap();

    return (expression, context) => {
        if (callsFunctions(expression)) {
            return classify(expression, context);
        }

        let orders = ordersByContext.get(context);

        if (orders === undefined) {
            orders = new Map();
            ordersByContext.set(context, orders);
        }

        let order = orders.get(expression);

        if (order === undefined) {
            order = classify(expression, context);
            orders.set(expression, order);
        }

        return order;
    };
}

const variantsByContext = new WeakMap();

/**
 * El contexto con otros valores. Con la misma clave devuelve el mismo objeto,
 * para que se reutilice lo clasificado en él.
 *
 * @param {object} context
 * @param {string} key Distingue los cambios de los demás del mismo contexto.
 * @param {() => object} changes
 */
export function deriveContext(context, key, changes) {
    let variants = variantsByContext.get(context);

    if (variants === undefined) {
        variants = new Map();
        variantsByContext.set(context, variants);
    }

    let variant = variants.get(key);

    if (variant === undefined) {
        variant = { ...context, ...changes() };
        variants.set(key, variant);
    }

    return variant;
}
