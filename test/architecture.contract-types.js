// @ts-check

import { applicationSuccess, requirePort } from "../src/api/shared/application.js";
import { normalizeExecutionFlow } from "../src/api/shared/visualization.js";
import { getDiagramEditFields } from "../src/diagram/editing/DiagramEditSchema.js";

// Este fixture no se ejecuta. tsc debe aceptar los usos correctos y rechazar
// los marcados; también falla si un contrato se degrada a `any`.
export function verifyContractTypes() {
    applicationSuccess("ok").value.toUpperCase();
    // @ts-expect-error El tipo del valor no se pierde al envolver el resultado.
    applicationSuccess("ok").value.toFixed();

    const port = requirePort({ read: () => "source" }, "reader", ["read"]);
    port.read().toUpperCase();
    // @ts-expect-error La validación conserva el tipo del puerto.
    port.read().toFixed();

    const fields = getDiagramEditFields("return");
    fields[0].name.toUpperCase();
    // @ts-expect-error No se pueden mutar los campos del esquema.
    fields[0].required = false;

    const flow = normalizeExecutionFlow({ kind: "wait", contextId: 1, functionName: "ElegirArchivo" });
    if (flow) {
        flow.contextId.toFixed();
        // @ts-expect-error El tipo de evento debe pertenecer al vocabulario de ejecución.
        flow.kind = "unknown-event";
    }
}
