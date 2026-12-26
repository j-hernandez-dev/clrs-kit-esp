/** El costo desconocido que hereda quien contiene a otro: va después de su causa. */
const GENERIC_CODE = "CLRS_ASYMPTOTIC_UNKNOWN_COST";

/**
 * Motivos por los que un nodo no tiene orden en esos escenarios, buscados también en
 * sus instrucciones: las causas concretas, cada una en su línea, y al final el costo
 * desconocido genérico que propagan.
 *
 * Un escenario con orden no tiene nada pendiente, aunque dentro haya algo que sólo se
 * resolvió al sumarlo: por eso los escenarios son los que quedaron sin orden.
 *
 * @param {{ get(node: object): readonly object[] }|null|undefined} model
 * @param {object} root
 * @param {readonly ("best"|"worst")[]} scenarios
 */
export function pendingReasons(model, root, scenarios) {
    const found = new Map();
    const collect = node => {
        for (const reason of model.get(node) ?? []) {
            const isGeneric = reason.code === GENERIC_CODE;
            const key = JSON.stringify([
                isGeneric, reason.code, reason.message, isGeneric ? null : reason.location?.startLine
            ]);

            if ((reason.scenario === "both" || scenarios.includes(reason.scenario)) && !found.has(key)) {
                found.set(key, reason);
            }
        }

        (node.instructions ?? []).forEach(collect);
    };

    if (model != null && scenarios.length > 0) {
        collect(root);
    }

    const reasons = [...found.values()];

    return [
        ...reasons.filter(({ code }) => code !== GENERIC_CODE),
        ...reasons.filter(({ code }) => code === GENERIC_CODE)
    ];
}
