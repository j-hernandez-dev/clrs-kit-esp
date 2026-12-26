import { formatInlineCost } from "../algebra/CostExpressionDisplay.js";

/**
 * Frases que explican los nombres de una fórmula que no están en el programa: las
 * vueltas de un ciclo (`i'`) y los valores acotados (`⟨F⟩`), éstos con su rango.
 *
 * @param {import("../algebra/ReadableNames.js").ReadableNames} names
 * @param {(text: string) => string} [code] Cómo se destaca un nombre o una fórmula.
 */
export function nameNotes(names, code = text => text) {
    return [
        ...names.turns.map(({ text, variable }) =>
            `${code(text)} numera las vueltas del ciclo de ${code(variable)}, desde 0.`
        ),
        ...names.values.map(({ text, name, returned, line, low, high }) => {
            const [from, to] = [low, high].map(end => code(formatInlineCost(end, names)));

            return `${code(text)} es el valor ${returned
                ? `que devolvió ${code(name)} en la línea ${line}`
                : `de ${code(name)} al salir del ciclo de la línea ${line}`
            }: ${from === to ? from : `entre ${from} y ${to}`}.`;
        })
    ];
}
