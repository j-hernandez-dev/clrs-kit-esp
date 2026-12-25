/**
 * Los mensajes de la biblioteca de pruebas donde sólo se ve una línea: junto al
 * código y en la barra del diagrama.
 */

/** Une los dos valores en la primera línea. Las demás quedan como estaban. */
export function joinComparedValues(message) {
    // Delante puede ir por qué se ejecutaba esa afirmación: cargar el programa o pedir los casos.
    const prefix = cause => cause == null ? "" : `${cause.trimEnd()} `;

    return message
        .replace(/^(.+\n)?Se esperaba {2}(.*)\nSe obtuvo {4}(.*)/u, (_, cause, ...values) => `${prefix(cause)}Se esperaba ${values[0]} y se obtuvo ${values[1]}.`)
        .replace(/^(.+\n)?Se buscaba {2}(.*)\nEn {10}(.*)/u, (_, cause, ...values) => `${prefix(cause)}Se buscaba ${values[0]} en ${values[1]}.`);
}

/** El mensaje completo en una sola línea. */
export function toSingleLine(message) {
    return joinComparedValues(message)
        .split("\n")
        .map(line => line.trim())
        .filter(line => line !== "")
        .join(" ");
}
