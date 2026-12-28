/**
 * Qué se puede hacer con cada valor de CLRS y cómo se escribe.
 *
 * El editor, el programa, el depurador y las pruebas aplican las mismas reglas con
 * los mismos mensajes. La función es autocontenida: su fuente se incluye en el
 * JavaScript generado, así que no puede usar nada de este módulo.
 */
export function createValueRules() {
    // Una posición mayor ya no pertenece al arreglo en JavaScript.
    const MAXIMUM_INDEX = 4294967294;
    const LINE_WIDTH = 72;
    const MAXIMUM_DEPTH = 500;
    const KINDS = {
        number: "un número",
        string: "una cadena",
        boolean: "un valor lógico",
        array: "un arreglo",
        function: "una función",
        null: "NULO"
    };

    const kindOf = value => value == null ? "null" : Array.isArray(value) ? "array" : typeof value;
    const describeKind = value => KINDS[kindOf(value)] ?? "un objeto de JavaScript";
    const isIndex = index => Number.isInteger(index) && index >= 0 && index <= MAXIMUM_INDEX;

    function fail(message) {
        const error = new Error(message);

        error.name = "CLRSUserError";
        throw error;
    }

    /** «un número», «un número o una cadena», «un número, una cadena o NULO» */
    function listKinds(kinds) {
        const names = kinds.map(kind => KINDS[kind] ?? "un objeto de JavaScript");

        return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} o ${names.at(-1)}`;
    }

    /** Por qué algo no tiene posiciones y qué hacer. `kinds` son las clases de valor que puede tener. */
    function explainTarget(name, kinds, isWrite) {
        switch (kinds.length === 1 ? kinds[0] : null) {
            case "null":
                return `«${name}» vale NULO y no tiene posiciones. Crea antes el arreglo con «${name} = []».`;
            case "string":
                return `«${name}» es una cadena y sus caracteres no se pueden cambiar. ` +
                    "Crea otra cadena, por ejemplo con «Reemplazar» o uniendo partes con «+».";
            case "function":
                return `«${name}» es una función y no tiene posiciones. ` +
                    "Para usar lo que devuelve, llámala y guarda el resultado en una variable.";
            default:
                return `«${name}» contiene ${listKinds(kinds)} y no tiene posiciones. ` +
                    (isWrite
                        ? `Para guardar valores por posición, crea antes el arreglo con «${name} = []».`
                        : "Sólo se leen posiciones de arreglos y cadenas.");
        }
    }

    function explainIndex(name, index) {
        if (typeof index !== "number") {
            return `El índice de «${name}» debe ser un número entero, y es ${describeKind(index)}.` +
                (typeof index === "string" && isIndex(Number(index)) && index.trim() !== "" ? " Conviértela con «ANumero»." : "");
        }

        if (index > MAXIMUM_INDEX) {
            return `El índice ${index} de «${name}» es demasiado grande para un arreglo.`;
        }

        return `El índice de «${name}» debe ser un número entero mayor o igual que cero, y es ${write(index)}.` +
            (index > 0 && !Number.isInteger(index) ? " Para obtener un entero de una división, usa «Piso»." : "");
    }

    /** Un objeto de JavaScript, como `process`, conserva sus reglas: un índice es una de sus propiedades. */
    const isForeign = value => kindOf(value) === "object" || (typeof value === "function" && !isOwnFunction(value));

    const canRead = (target, index) => Array.isArray(target) || typeof target === "string" ? isIndex(index) : isForeign(target);
    const canWrite = (target, index) => Array.isArray(target) ? isIndex(index) : isForeign(target);

    function reject(target, index, name, isWrite) {
        fail(Array.isArray(target) || (typeof target === "string" && !isWrite)
            ? explainIndex(name, index)
            : explainTarget(name, [kindOf(target)], isWrite));
    }

    /** `nombre[índice]`; una posición sin valor es NULO. */
    function readItem(target, index, name) {
        return canRead(target, index) ? target[index] ?? null : reject(target, index, name, false);
    }

    /** `nombre[índice] = valor`: sólo cambia un arreglo que ya existe. */
    function writeItem(target, index, value, name) {
        if (!canWrite(target, index)) {
            reject(target, index, name, true);
        }

        target[index] = value;
    }

    /** `nombre[fila]`, el arreglo al que llegan los primeros índices. */
    const nameRow = (name, indexes, depth) => name + indexes.slice(0, depth).map(index => `[${write(index)}]`).join("");

    /** `nombre[fila][columna]…` */
    function readCell(target, indexes, name) {
        let value = target;

        for (let depth = 0; depth < indexes.length; depth += 1) {
            value = canRead(value, indexes[depth])
                ? value[indexes[depth]] ?? null
                : reject(value, indexes[depth], nameRow(name, indexes, depth), false);
        }

        return value;
    }

    /** `nombre[fila][columna]… = valor`: cada fila debe ser ya un arreglo; tampoco se crea sola. */
    function writeCell(target, indexes, value, name) {
        const last = indexes.length - 1;
        let row = target;

        for (let depth = 0; depth <= last; depth += 1) {
            if (!canWrite(row, indexes[depth])) {
                reject(row, indexes[depth], nameRow(name, indexes, depth), true);
            }

            if (depth < last) {
                row = row[indexes[depth]];
            }
        }

        row[indexes[last]] = value;
    }

    /** El nombre de una función del programa, que en JavaScript va codificado, o null si no es suya. */
    function decodeName(name) {
        const emitted = /^\$clrs\$[0-9a-z]+\$[a-z]\$([0-9a-f]+)$/u.exec(name);

        return emitted == null
            ? null
            : emitted[1].match(/../gu).map(code => String.fromCodePoint(Number.parseInt(code, 16))).join("");
    }

    const isOwnFunction = value => decodeName(value.name) != null;

    /** El nombre que una función tiene en CLRS, o null. */
    const functionName = value => decodeName(value.name) ?? (value.name || null);

    function quote(text) {
        return `"${text
            .replaceAll("\"", "\\\"")
            .replaceAll("\n", "\\n")
            .replaceAll("\r", "\\r")
            .replaceAll("\t", "\\t")
            .replaceAll("\b", "\\b")}"`;
    }

    /** Un valor como se escribe en CLRS. Una matriz que no cabe en una línea lleva una fila en cada una. */
    function write(value, open = []) {
        switch (kindOf(value)) {
            case "null":
                return "NULO";
            case "boolean":
                return value ? "VERDAD" : "FALSO";
            case "string":
                return quote(value);
            case "number":
                return String(value === 0 ? 0 : value);
            case "function":
                return functionName(value) == null ? "[función]" : `[función ${functionName(value)}]`;
            case "array": {
                if (open.includes(value) || open.length >= MAXIMUM_DEPTH) {
                    return "[…]";
                }

                const inside = [...open, value];
                const items = Array.from(value, item => write(item, inside));
                const line = `[${items.join(", ")}]`;

                return value.some(Array.isArray) && (line.length > LINE_WIDTH || line.includes("\n"))
                    ? `[${items.join(`,\n${" ".repeat(inside.length)}`)}]`
                    : line;
            }
            default:
                return String(value);
        }
    }

    /** Un valor como texto: una cadena es ella misma. */
    function toText(value) {
        return typeof value === "string" ? value : write(value);
    }

    /** Una función de biblioteca sólo admite algunas clases de valor. */
    function rejectArgument(value, kinds, name) {
        fail(`«${name}» necesita ${listKinds(kinds)}, y recibió ${describeKind(value)}.`);
    }

    /**
     * Una llamada que no da un argumento por parámetro, como lo dice el editor: ver `CallArguments`. `minimum`: cuántos hacen falta, si los últimos se
     * pueden omitir. `place`: dónde están los que se dan.
     */
    function explainArguments(name, expected, received, { minimum = expected, place = "aquí" } = {}) {
        return `«${name}» ${expected === 0 ? "no recibe argumentos"
            : `recibe ${minimum === expected ? "" : `${minimum} o `}${expected} argumento${expected === 1 ? "" : "s"}`}, ` +
            `y ${place} ${received === 0 ? "no hay ninguno" : `hay ${received}`}.`;
    }

    /** Las funciones de biblioteca que el programa usa como valores, con cuántos argumentos admite cada una. */
    const arities = new WeakMap();

    /** El nombre de una función de biblioteca que no se llama: `F(Absoluto)`. */
    function asValue(target, minimum, maximum) {
        arities.set(target, { minimum, maximum });

        return target;
    }

    /** Por qué no se puede llamar a una función con esos argumentos, o null. De una de JavaScript no se sabe. */
    function findArgumentProblem(target, received, place) {
        const { minimum, maximum } = arities.get(target) ??
            (isOwnFunction(target) ? { minimum: target.length, maximum: target.length } : { minimum: 0, maximum: Infinity });

        return received >= minimum && received <= maximum ? null
            : explainArguments(functionName(target), maximum, received, { minimum, place });
    }

    /** `f(…)`, si `f` es una variable: qué función tiene sólo se sabe al llamarla. */
    function called(target, received, label) {
        if (typeof target !== "function") { fail(`«${label}» no es una función, así que no se puede llamar.`); }

        const problem = findArgumentProblem(target, received);

        if (problem !== null) { fail(`${functionName(target) === label ? "" : `«${label}» contiene «${functionName(target)}». `}${problem}`); }

        return target;
    }

    /** Un arreglo independiente en todos sus niveles; lo que comparte por dentro se sigue compartiendo en la copia. */
    function copy(value) {
        if (!Array.isArray(value)) {
            return value;
        }

        const copies = new Map([[value, new Array(value.length)]]);

        // El mapa crece mientras se recorre. No es recursiva, para admitir listas enlazadas largas.
        for (const [source, target] of copies) {
            source.forEach((item, index) => {
                if (Array.isArray(item) && !copies.has(item)) {
                    copies.set(item, new Array(item.length));
                }

                target[index] = Array.isArray(item) ? copies.get(item) : item;
            });
        }

        return copies.get(value);
    }

    /** Qué pasó con un archivo; un error que no es del disco se conserva. */
    function describeFileError(error, path) {
        const reasons = {
            ENOENT: `No existe la carpeta de «${path}».`,
            ENOTDIR: `No existe la carpeta de «${path}».`,
            EISDIR: `«${path}» es una carpeta, no un archivo.`,
            EACCES: `No hay permiso para usar «${path}».`,
            EPERM: `No hay permiso para usar «${path}».`,
            EBUSY: `Otro programa está usando «${path}».`,
            ENOSPC: `No queda espacio en el disco para «${path}».`,
            EROFS: `«${path}» está en un disco de sólo lectura.`
        };

        if (typeof error?.code !== "string" || error.name === "CLRSUserError") {
            return error;
        }

        const described = new Error(reasons[error.code] ?? `No se pudo usar el archivo «${path}» (${error.code}).`);

        described.name = "CLRSUserError";
        return described;
    }

    /** `a + b`: suma números o une textos. */
    function add(left, right) {
        const isScalar = value => typeof value === "number" || typeof value === "boolean" || value == null;

        return isScalar(left) && isScalar(right) ? left + right : toText(left) + toText(right);
    }

    return {
        add, asValue, called, copy, decodeName, describeFileError, describeKind, explainArguments, explainIndex, explainTarget, fail,
        findArgumentProblem, functionName, isIndex, kindOf, readCell, readItem, rejectArgument, toText, write, writeCell, writeItem
    };
}

/** Las reglas para quien no genera código. */
export const VALUE_RULES = Object.freeze(createValueRules());
