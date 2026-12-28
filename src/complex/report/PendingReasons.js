/** El costo desconocido que hereda quien contiene a otro: va después de su causa. */
const GENERIC_CODE = "CLRS_ASYMPTOTIC_UNKNOWN_COST";
/** La categoría de los motivos que están en la memoria (ver `UnknownComplexityCatalog`). */
const MEMORY = "memory";
/** Lo que ocurre porque no se sabe cuántos nodos hay. */
const CONSEQUENCES = new Set([
    GENERIC_CODE, "CLRS_RECURRENCE_MEASURE_UNPROVEN", "CLRS_CALL_GRAPH_MEASURE_UNRESOLVED",
    "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED", "CLRS_SCENARIO_RECURSIVE_BEST_UNPROVEN"
]);

/**
 * Motivos por los que un nodo no tiene orden en esos escenarios, buscados también en
 * sus instrucciones: las causas concretas, cada una en su línea, y al final el costo
 * desconocido genérico que propagan.
 *
 * Un escenario con orden no tiene nada pendiente, aunque dentro haya algo que sólo se
 * resolvió al sumarlo: por eso los escenarios son los que quedaron sin orden.
 *
 * Quien contiene a una instrucción no repite el motivo que hereda de ella.
 *
 * Si la causa está en la memoria, lo que el análisis no pudo hacer después no la explica mejor.
 *
 * @param {{ get(node: object): readonly object[] }|null|undefined} model
 * @param {object} root
 * @param {readonly ("best"|"worst")[]} scenarios
 */
export function pendingReasons(model, root, scenarios) {
    const collect = node => {
        const inner = (node.instructions ?? []).flatMap(collect);
        const own = (model.get(node) ?? []).filter(({ code, message, scenario }) =>
            (scenario === "both" || scenarios.includes(scenario)) &&
            (code === GENERIC_CODE || !inner.some(reason => reason.code === code && reason.message === message)));

        return [...own, ...inner];
    };
    const found = new Map();

    for (const reason of model != null && scenarios.length > 0 ? collect(root) : []) {
        const key = JSON.stringify([
            reason.code, reason.message, reason.code === GENERIC_CODE ? null : reason.location?.startLine
        ]);

        if (!found.has(key)) { found.set(key, reason); }
    }

    const all = [...found.values()];
    const reasons = all.some(({ category }) => category === MEMORY) ? all.filter(({ code }) => !CONSEQUENCES.has(code)) : all;

    return [
        ...reasons.filter(({ code }) => code !== GENERIC_CODE),
        ...reasons.filter(({ code }) => code === GENERIC_CODE)
    ];
}
