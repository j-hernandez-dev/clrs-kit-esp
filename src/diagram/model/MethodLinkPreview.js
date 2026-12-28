import { isReceiverNameOf, receiverNameOf } from "../../ast/declarations/ReceiverNames.js";

/**
 * Qué ocurrirá al aceptar los métodos que se eligieron en el formulario de una estructura: cómo
 * queda cada firma, qué llamadas cambian y qué impide aceptar. El formulario lo enseña y el Host
 * lo comprueba con los mismos datos.
 *
 * @typedef {import("../../language/refactoring/MethodLinking.js").LinkableFunction} LinkableFunction
 * @typedef {{ name: string, signature: string|null, notes: readonly string[], problem: string|null }} MethodLinkRow
 * `signature`: null si la función ya no está en el archivo.
 */

/** Cuántas líneas se nombran; las demás se cuentan. */
const MAXIMUM_LINES = 5;

/** Los nombres que guarda el campo de los métodos: uno por línea, y cada línea termina en un salto. */
export const readMethodNames = value => value === "" ? [] : value.replace(/\n$/u, "").split("\n");
export const writeMethodNames = names => names.map(name => `${name}\n`).join("");

/**
 * @param {{
 *   functions: readonly LinkableFunction[], structure: string|null, name: string, fields: readonly string[],
 *   methods: readonly string[]
 * }} form
 * `structure`: su nombre actual, o null si es nueva. `name`: el que se escribió. `fields`: los nombres de sus
 * campos. `methods`: una por lista, o una cadena vacía si la lista no tiene ninguna.
 * @returns {{ rows: (MethodLinkRow|null)[], released: MethodLinkRow[], isValid: boolean }}
 * `rows`: una por lista. `released`: los métodos que vuelven a ser funciones.
 */
export function describeMethodLinks({ functions, structure, name, fields, methods }) {
    const byName = new Map(functions.map(item => [item.name, item]));
    const isOwn = item => structure !== null && item.structure === structure;
    const shown = name.trim() === "" ? "…" : name.trim();
    const kept = methods.map(method => byName.get(method)).filter(item => item !== undefined);
    const rows = methods.map((method, index) => {
        if (method === "") { return null; }

        const item = byName.get(method);

        if (item === undefined) { return row(method, null, [], `La función «${method}» ya no está en el archivo.`); }
        if (methods.indexOf(method) < index) { return row(method, null, [], `«${method}» ya está en otra lista.`); }

        const own = item.method ?? item.name;
        const clash = fields.includes(own) ? `«${own}» es también el nombre de un campo.`
            : kept.some(other => other !== item && (other.method ?? other.name) === own) ? `Hay otro método que se llama «${own}».` : null;

        return isOwn(item)
            ? row(method, `${shown}.${own}(${item.parameters.join(", ")})`, [], clash)
            : describeLink(item, shown, clash);
    });
    const released = functions.filter(item => isOwn(item) && !methods.includes(item.name)).map(describeRelease);

    return { rows, released, isValid: [...rows, ...released].every(item => (item?.problem ?? null) === null) };
}

const row = (name, signature, notes, problem) => Object.freeze({ name, signature, notes: Object.freeze(notes), problem });

/** Una función que pasará a ser un método. */
function describeLink({ name, structure, parameters, callLines, keptLines, obstacles }, target, clash) {
    const [first, ...rest] = parameters;
    const isReceived = first !== undefined && isReceiverNameOf(first, target);
    const find = kind => obstacles.find(obstacle => obstacle.kind === kind);
    const [value, own, assigned] = ["value", "receiver", "assigned"].map(find);
    const problem = structure !== null ? `«${name}» es un método de «${structure}».`
        : value ? `«${name}» se usa sin llamarla en la línea ${value.line}, y un método sólo se puede llamar.`
            : own ? `«${name}» ya usa el nombre «este» en la línea ${own.line}.`
                : isReceived && assigned ? `«${name}» da otro valor a «${first}» en la línea ${assigned.line}, y «este» no se puede cambiar.` : clash;
    const signature = `${target}.${name}(${(isReceived ? rest : parameters).join(", ")})`;

    if (isReceived || callLines.length === 0) { return row(name, signature, describeCalls(callLines, keptLines), problem); }

    return row(name, signature, [
        `No recibe «${receiverNameOf(target)}», así que no se sabe con qué estructura se usa: ` +
            `habrá que cambiar a mano ${listCalls(callLines)}.`
    ], problem);
}

/** Un método que volverá a ser una función. */
function describeRelease({ name, method, parameters, receiver, callLines, keptLines, obstacles }) {
    return row(name, `${method}(${[...receiver === null ? [] : [receiver], ...parameters].join(", ")})`, describeCalls(callLines, keptLines),
        obstacles.some(({ kind }) => kind === "taken")
            ? `«${name}» no puede volver a ser una función: ya hay algo que se llama «${method}».` : null);
}

function describeCalls(callLines, keptLines) {
    const changed = callLines.length - keptLines.length;

    return [
        ...(changed > 0 ? [changed === 1 ? "Cambiará 1 llamada." : `Cambiarán ${changed} llamadas.`] : []),
        ...(keptLines.length > 0 ? [`No se sabe cómo escribir ${listCalls(keptLines)}: habrá que cambiarla${keptLines.length === 1 ? "" : "s"} a mano.`] : [])
    ];
}

/** «la llamada de la línea 12», «las llamadas de las líneas 12, 15 y 20» */
function listCalls(callLines) {
    const lines = [...new Set(callLines)];
    const named = lines.slice(0, MAXIMUM_LINES);
    const rest = lines.length - named.length;
    const items = rest > 0 ? [...named, `${rest} más`] : named;
    const text = items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} y ${items.at(-1)}`;

    return `${callLines.length === 1 ? "la llamada" : "las llamadas"} de ${lines.length === 1 ? "la línea" : "las líneas"} ${text}`;
}
