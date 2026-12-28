import { MemoryTypeName, StandardFunctionName } from "../standard-library/LibraryNames.js";
import { VALUE_RULES } from "./ValueRules.js";

/**
 * Los tipos de `clrs.lib.mem`: cuánto ocupa cada uno y qué admite.
 *
 * Es autocontenida, como `createValueRules`: su fuente se incluye en el JavaScript de
 * los programas que usan la biblioteca y no puede usar nada de este módulo.
 *
 * Los bytes van en orden *little-endian* en cualquier equipo. Un tipo ocupa lo mismo
 * que su alineación. Cómo se guarda cada formato está en `createMemoryBytes`.
 *
 * @typedef {{ name: string|null, type: MemoryType, offset: number }} MemoryPart
 * @typedef {{
 *   name: string,
 *   size: number,
 *   alignment: number,
 *   isPointer: boolean,
 *   format: string|null,
 *   fields: ReadonlyMap<string, MemoryPart>|null,
 *   parts: ReadonlyArray<MemoryPart>,
 *   explain: (value: unknown) => string|null
 * }} MemoryType
 * `format`: cómo se guarda, o null si es una estructura.
 * `fields`: los de una estructura, por su nombre, o null si es un tipo simple.
 * `parts`: lo que guarda un elemento: sus campos o, en un tipo simple, él mismo.
 * `explain`: por qué no se puede guardar ese valor, o null si cabe.
 *
 * @param {{
 *   names: Record<string, string>,
 *   floorName: string,
 *   values: ReturnType<typeof import("./ValueRules.js").createValueRules>,
 *   group: (number: number) => string
 * }} options
 * `names`: nombres públicos de los tipos. `floorName`: el de la función que quita los decimales.
 * `group`: un número con sus cifras separadas de tres en tres.
 * @returns {Readonly<Record<string, MemoryType>>} con las mismas claves que `names`
 */
export function createMemoryTypes({ names, floorName, values, group }) {
    const LARGEST_REAL32 = 3.4028234663852886e38;

    /** El valor si dice algo, como 3.5; si no, su clase: «una cadena». */
    const describe = value => typeof value === "number" || typeof value === "boolean" || value == null
        ? values.write(value)
        : values.describeKind(value);

    function define(key, size, rest) {
        const type = { name: names[key], size, alignment: size, isPointer: false, fields: null, parts: [], ...rest };

        type.parts = Object.freeze([Object.freeze({ name: null, type, offset: 0 })]);

        return Object.freeze(type);
    }

    function integer(key, format, size, isSigned) {
        const bits = size * 8;
        const minimum = isSigned ? -(2 ** (bits - 1)) : 0;
        const maximum = 2 ** (isSigned ? bits - 1 : bits) - 1;

        return define(key, size, {
            format,
            explain: value => Number.isInteger(value) && value >= minimum && value <= maximum
                ? null
                : `«${names[key]}» guarda enteros de ${group(minimum)} a ${group(maximum)}, y recibió ${describe(value)}.` +
                    (typeof value === "number" && Number.isFinite(value) && !Number.isInteger(value)
                        ? ` Para quitar los decimales usa «${floorName}».`
                        : "")
        });
    }

    return Object.freeze({
        INTEGER_8: integer("INTEGER_8", "int8", 1, true),
        INTEGER_16: integer("INTEGER_16", "int16", 2, true),
        INTEGER_32: integer("INTEGER_32", "int32", 4, true),
        NATURAL_8: integer("NATURAL_8", "uint8", 1, false),
        NATURAL_16: integer("NATURAL_16", "uint16", 2, false),
        NATURAL_32: integer("NATURAL_32", "uint32", 4, false),

        REAL_32: define("REAL_32", 4, {
            format: "float32",
            explain: value => typeof value !== "number"
                ? `«${names.REAL_32}» guarda números, y recibió ${describe(value)}.`
                // Un número finito que al redondearse deja de serlo.
                : Number.isFinite(value) && !Number.isFinite(Math.fround(value))
                    ? `«${names.REAL_32}» guarda números de hasta ${LARGEST_REAL32.toPrecision(3)}, y recibió ${describe(value)}. ` +
                        `«${names.REAL_64}» admite números mayores.`
                    : null
        }),
        REAL_64: define("REAL_64", 8, {
            format: "float64",
            explain: value => typeof value === "number"
                ? null
                : `«${names.REAL_64}» guarda números, y recibió ${describe(value)}.`
        }),

        BOOLEAN: define("BOOLEAN", 1, {
            format: "boolean",
            explain: value => typeof value === "boolean"
                ? null
                : `«${names.BOOLEAN}» guarda VERDAD o FALSO, y recibió ${describe(value)}.`
        }),
        CHARACTER: define("CHARACTER", 4, {
            format: "character",
            explain(value) {
                if (typeof value !== "string") {
                    return `«${names.CHARACTER}» guarda una letra o un símbolo, y recibió ${describe(value)}.`;
                }
                // Un símbolo como «😀» son dos posiciones de una cadena, pero un solo carácter.
                const first = value.codePointAt(0);

                return first !== undefined && value.length === (first > 0xFFFF ? 2 : 1)
                    ? null
                    : `«${names.CHARACTER}» guarda una sola letra o un solo símbolo, y recibió una cadena ` +
                        (value === "" ? "vacía." : `con ${group(Array.from(value).length)}.`);
            }
        }),

        POINTER: define("POINTER", 8, {
            isPointer: true,
            format: "pointer",
            explain: value => value == null || value.isMemoryPointer === true
                ? null
                : `«${names.POINTER}» guarda un puntero o NULO, y recibió ${describe(value)}.`
        })
    });
}

const TYPES = createMemoryTypes({
    names: MemoryTypeName,
    floorName: StandardFunctionName.FLOOR,
    values: VALUE_RULES,
    group: number => String(number).replace(/\B(?=(\d{3})+$)/gu, " ")
});

/**
 * Por qué no se puede guardar un valor en un tipo, con las palabras del programa, o null si cabe.
 *
 * @param {string} name el nombre del tipo
 * @param {unknown} value
 * @returns {string|null}
 */
export const explainMemoryValue = (name, value) => Object.values(TYPES).find(type => type.name === name).explain(value);
