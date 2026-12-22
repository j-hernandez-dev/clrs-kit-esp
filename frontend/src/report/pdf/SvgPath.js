const ARGUMENTS = Object.freeze({ M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, Z: 0 });

/**
 * Pasa el atributo `d` de un trazo a comandos M, L, C y Z con coordenadas
 * absolutas, los únicos que dibuja un PDF. No admite arcos: KaTeX no los usa.
 *
 * @param {string} data
 * @returns {[string, ...number[]][]}
 */
export function parseSvgPath(data) {
    const tokens = data.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/giu) ?? [];
    const commands = [];
    let x = 0;
    let y = 0;
    let start = [0, 0];
    let control = null;
    let command = "";

    for (let index = 0; index < tokens.length;) {
        if (/^[a-z]$/iu.test(tokens[index])) {
            command = tokens[index];
            index += 1;
        }

        const name = command.toUpperCase();
        const count = ARGUMENTS[name];
        const values = tokens.slice(index, index + count).map(Number);
        if (count == null || values.length < count || values.some(Number.isNaN)) {
            throw new Error(`Trazo no admitido: ${command}`);
        }
        index += count;

        const relative = command !== name;
        const points = name === "H" ? [values[0] + (relative ? x : 0), y]
            : name === "V" ? [x, values[0] + (relative ? y : 0)]
                : values.map((value, position) => value + (relative ? (position % 2 === 0 ? x : y) : 0));

        if (name === "Z") {
            commands.push(["Z"]);
            [x, y] = start;
            control = null;
            continue;
        }

        const from = [x, y];
        [x, y] = points.slice(-2);
        if (name === "M") {
            commands.push(["M", x, y]);
            start = [x, y];
            // Las parejas que siguen a un movimiento son líneas.
            command = relative ? "l" : "L";
            control = null;
        } else if (name === "C" || name === "S") {
            const first = name === "C"
                ? points.slice(0, 2)
                : control == null ? from : [2 * from[0] - control[0], 2 * from[1] - control[1]];
            control = points.slice(-4, -2);
            commands.push(["C", ...first, ...control, x, y]);
        } else if (name === "Q") {
            const [qx, qy] = points;
            commands.push(["C",
                from[0] + (qx - from[0]) * 2 / 3, from[1] + (qy - from[1]) * 2 / 3,
                x + (qx - x) * 2 / 3, y + (qy - y) * 2 / 3, x, y]);
            control = null;
        } else {
            commands.push(["L", x, y]);
            control = null;
        }
    }

    return commands;
}
