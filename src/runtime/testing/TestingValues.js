/**
 * Cómo se comparan y se muestran los valores de CLRS en una prueba.
 *
 * La función es autocontenida: su fuente se incluye en el JavaScript de los
 * programas que usan `clrs.lib.tst`. No puede usar nada de este módulo.
 */
export function createTestingValues() {
    const TEXT_LIMIT = 200;
    const ITEM_LIMIT = 30;
    const DEPTH_LIMIT = 8;
    // Las cadenas cortas se comparan de un vistazo.
    const SHORT_TEXT = 12;

    const KINDS = {
        number: "un número",
        string: "una cadena",
        boolean: "un valor lógico",
        array: "un arreglo",
        function: "una función",
        null: "NULO",
        undefined: "un valor indefinido"
    };

    const kindOf = value => value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    const describeKind = value => KINDS[kindOf(value)] ?? "un valor desconocido";

    /** Leer una posición vacía de un arreglo de CLRS puede crearla: aquí sólo se mira. */
    const itemAt = (array, index) => Object.getOwnPropertyDescriptor(array, index)?.value;

    const isSame = (left, right) => left === right || (Number.isNaN(left) && Number.isNaN(right));

    /** El nombre que la función tiene en CLRS, o null. */
    function functionName(value) {
        const emitted = /^\$clrs\$[0-9a-z]+\$[a-z]\$([0-9a-f]+)$/u.exec(value.name);

        return emitted == null
            ? value.name || null
            : emitted[1].match(/../gu).map(code => String.fromCodePoint(Number.parseInt(code, 16))).join("");
    }

    function quote(text) {
        const visible = text.length > TEXT_LIMIT ? text.slice(0, TEXT_LIMIT) : text;
        const escaped = visible
            .replaceAll("\\", "\\\\")
            .replaceAll("\"", "\\\"")
            .replaceAll("\n", "\\n")
            .replaceAll("\r", "\\r")
            .replaceAll("\t", "\\t");

        return `"${escaped}"` + (visible === text ? "" : `… (${text.length} caracteres)`);
    }

    /** El valor como se escribe en CLRS, recortado si es muy largo. */
    function describe(value) {
        const open = new Set();
        let available = ITEM_LIMIT;

        const write = item => {
            switch (kindOf(item)) {
                case "string":
                    return quote(item);
                case "boolean":
                    return item ? "VERDAD" : "FALSO";
                case "null":
                    return "NULO";
                case "undefined":
                    return "indefinido";
                case "function":
                    return functionName(item) ?? KINDS.function;
                case "array":
                    return writeArray(item);
                default:
                    return String(item);
            }
        };
        const writeArray = array => {
            if (open.has(array) || open.size >= DEPTH_LIMIT) {
                return "[…]";
            }

            const items = [];
            open.add(array);
            for (let index = 0; index < array.length; index += 1) {
                if (available <= 0) {
                    items.push(`… ${array.length - index} más`);
                    break;
                }
                available -= 1;
                items.push(write(itemAt(array, index)));
            }
            open.delete(array);

            return `[${items.join(", ")}]`;
        };

        return write(value);
    }

    /**
     * La primera diferencia, en el orden en que se leen los elementos, o null.
     * `path` son las posiciones que llevan a ella. No es recursiva, para
     * admitir listas enlazadas largas, y admite arreglos que se contienen.
     */
    function findDifference(expected, actual) {
        const compared = new Map();
        const pending = [];

        const compare = (left, right) => {
            if (!Array.isArray(left) || !Array.isArray(right)) {
                return isSame(left, right)
                    ? null
                    : { path: pending.map(item => item.index), expected: left, actual: right };
            }
            if (left !== right && !compared.get(left)?.has(right)) {
                compared.set(left, (compared.get(left) ?? new Set()).add(right));
                pending.push({ left, right, index: -1 });
            }
            return null;
        };

        let difference = compare(expected, actual);

        while (difference == null && pending.length > 0) {
            const current = pending.at(-1);
            const { left, right } = current;

            current.index += 1;
            if (current.index < Math.min(left.length, right.length)) {
                difference = compare(itemAt(left, current.index), itemAt(right, current.index));
            } else {
                pending.pop();
                if (left.length !== right.length) {
                    difference = {
                        path: pending.map(item => item.index),
                        lengths: [left.length, right.length]
                    };
                }
            }
        }

        return difference;
    }

    const describePath = path =>
        path.length === 1 ? `posición ${path[0]}` : `posición [${path.join("][")}]`;
    const countItems = count => count === 1 ? "1 elemento" : `${count} elementos`;

    /** Las líneas que explican una diferencia, después de los dos valores. */
    function explain(difference) {
        const { path, lengths, expected, actual } = difference;
        const inside = path.length > 0;

        if (lengths != null) {
            const text = `l arreglo esperado tiene ${countItems(lengths[0])} y el obtenido, ${lengths[1]}.`;

            return [inside ? `En la ${describePath(path)}, e${text}` : `E${text}`];
        }

        const lines = inside
            ? [`Primera diferencia: ${describePath(path)}, se esperaba ${describe(expected)} y se obtuvo ${describe(actual)}.`]
            : [];
        const hint = explainValues(expected, actual);

        return hint == null ? lines : [...lines, hint];
    }

    /** Lo que no se ve a simple vista entre dos valores distintos, o null. */
    function explainValues(expected, actual) {
        if (actual === undefined) {
            return "Un valor es indefinido si se lee una posición que no existe o si la función no retorna nada.";
        }
        if (kindOf(expected) !== kindOf(actual)) {
            return expected === null || actual === null
                ? null
                : `Son de tipos distintos: se esperaba ${describeKind(expected)} y se obtuvo ${describeKind(actual)}.`;
        }
        if (typeof expected === "number") {
            const size = Math.max(1, Math.abs(expected), Math.abs(actual));

            return Number.isFinite(size) && Math.abs(expected - actual) <= size * 1e-9
                ? "Sólo cambian los últimos decimales, que las operaciones no conservan exactos: usa AfirmarAproximado."
                : null;
        }
        return typeof expected === "string" ? explainTexts(expected, actual) : null;
    }

    function explainTexts(expected, actual) {
        const simplify = [
            ["Sólo cambian los espacios.", text => text.replace(/\s+/gu, "")],
            ["Sólo cambian las mayúsculas y las minúsculas.", text => text.toLowerCase()],
            ["Sólo cambian los acentos.", text => text.normalize("NFD").replace(/\p{M}/gu, "")]
        ];
        const only = simplify.find(([, change]) => change(expected) === change(actual));

        if (only != null) {
            return only[0];
        }
        if (Math.max(expected.length, actual.length) <= SHORT_TEXT) {
            return null;
        }

        let index = 0;
        while (index < expected.length && expected[index] === actual[index]) {
            index += 1;
        }

        return index === 0 ? null : `Las cadenas son iguales hasta la posición ${index - 1}.`;
    }

    return { kindOf, describeKind, describe, functionName, itemAt, findDifference, explain };
}
