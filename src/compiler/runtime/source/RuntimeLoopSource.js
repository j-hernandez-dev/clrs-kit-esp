// Comprobaciones de los ciclos «para» en ejecución.
//
// Como en CLRS (`by`), el paso es una magnitud positiva; la dirección la da
// «hasta» o «bajahasta». Un paso literal válido se emite sin comprobación.
// Un paso calculado se evalúa en cada vuelta y pasa por esta función antes
// de sumarse o restarse, para que un valor inválido detenga el programa con
// un mensaje claro en lugar de dejar el ciclo sin avanzar.
export function buildRuntimeLoops(programKey) {
    return `function checkForStep_${programKey}(value) {
    if (typeof value === "number" && value > 0) {
        return value;
    }

    const error = new Error(
        "El paso del ciclo «para» debe ser un número mayor que cero; en esta vuelta " +
        describeForStep_${programKey}(value) + "."
    );

    error.name = "CLRSUserError";
    throw error;
}

function describeForStep_${programKey}(value) {
    if (typeof value === "number") {
        return Number.isNaN(value) ? "no fue un número" : "valió " + String(value);
    }
    if (typeof value === "string") {
        return "fue una cadena";
    }
    if (typeof value === "boolean") {
        return "fue un valor lógico";
    }
    if (value === null || value === undefined) {
        return "fue nulo";
    }
    if (Array.isArray(value)) {
        return "fue un arreglo";
    }
    return "no fue un número";
}

`;
}
