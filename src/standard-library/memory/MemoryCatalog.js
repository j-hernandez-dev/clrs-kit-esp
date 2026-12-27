import { defineFunction, defineParameter, describeForEditor } from "../FunctionDefinition.js";
import { MemoryFunctionName as M, MemoryTypeName as T } from "../LibraryNames.js";
import { StandardLibraryReturnType } from "../StandardLibraryCatalog.js";

const { VOID, NUMBER, UNKNOWN } = StandardLibraryReturnType;

/** Si el primer argumento de una función debe ser un tipo, o también puede serlo. */
export const TypeArgument = Object.freeze({ REQUIRED: "required", ACCEPTED: "accepted" });

const TYPE = defineParameter("tipo", `Qué guarda cada elemento, como \`${T.INTEGER_32}\` o \`${T.REAL_64}\`.`,
    { type: TypeArgument.REQUIRED });
const COUNT = defineParameter("cantidad", "Cuántos elementos, no cuántos bytes. Sin ella, uno.");
const BLOCK = defineParameter("bloque", "El puntero que devolvió la reserva.");
const POINTER = { returnLabel: "Puntero o NULO" };

/**
 * Contratos de `clrs.lib.mem`: sus firmas y su ayuda. Todavía no declaran costo.
 */
export const MEMORY_FUNCTION_DEFINITIONS = Object.freeze({
    ...defineFunction(
        M.RESERVE, [TYPE, COUNT], UNKNOWN,
        "Reserva un bloque de memoria y devuelve un puntero a su comienzo, o `NULO` si no hay memoria. " +
        "Sus elementos no tienen valor hasta que se les asigna uno. En C: `malloc`.\n\n" +
        `Ejemplo: \`datos = ${M.RESERVE}(${T.INTEGER_32}, 100)\`. Se usa como un arreglo, \`datos[0] = 150\`, ` +
        `y se libera con \`${M.RELEASE}(datos)\`.`,
        POINTER
    ),
    ...defineFunction(
        M.RESERVE_ZEROED, [TYPE, COUNT], UNKNOWN,
        `Lo mismo que \`${M.RESERVE}\`, con todos sus elementos en cero, \`FALSO\` o \`NULO\`. En C: \`calloc\`.`,
        POINTER
    ),
    ...defineFunction(
        M.RESERVE_ALIGNED,
        [TYPE, defineParameter("cantidad", "Cuántos elementos, no cuántos bytes."),
            defineParameter("alineacion", "Una potencia de dos, como `64`.")], UNKNOWN,
        `Lo mismo que \`${M.RESERVE}\`, en una dirección múltiplo de \`alineacion\`. En C: \`aligned_alloc\`.`,
        POINTER
    ),
    ...defineFunction(
        M.RESIZE, [BLOCK, defineParameter("cantidad", "Cuántos elementos tendrá.")], UNKNOWN,
        "Cambia el tamaño de un bloque y conserva los elementos que caben. Devuelve otro puntero: los anteriores dejan de " +
        "servir, aunque el bloque no se mueva. Si no hay memoria devuelve `NULO` y el bloque sigue como estaba. En C: `realloc`.",
        POINTER
    ),
    ...defineFunction(
        M.RELEASE, [BLOCK], VOID,
        "Libera un bloque. Después no se puede usar ningún puntero a él. Con `NULO` no hace nada. En C: `free`."
    ),
    ...defineFunction(
        M.SIZE, [defineParameter("algo", "Un tipo, o el puntero que devolvió una reserva.", { type: TypeArgument.ACCEPTED })], NUMBER,
        "Los bytes que ocupa un tipo o un bloque. En C: `sizeof`."
    ),
    ...defineFunction(
        M.ALIGNMENT, [TYPE], NUMBER,
        "De qué número debe ser múltiplo la dirección de un tipo. En C: `alignof`."
    ),
    ...defineFunction(
        M.IN_USE, [], NUMBER,
        "Los bytes reservados y sin liberar en ese momento."
    ),
    ...defineFunction(
        M.PEAK, [], NUMBER,
        "El máximo de bytes sin liberar a la vez desde que empezó el programa."
    )
});

export const MEMORY_EDITOR_HELP = describeForEditor(MEMORY_FUNCTION_DEFINITIONS);

const integers = (bits, minimum, maximum, c, rust) =>
    describeType(bits / 8, `Un entero de ${minimum} a ${maximum}.`, c, rust);

/** Qué guarda cada tipo. */
export const MEMORY_TYPE_HELP = Object.freeze({
    [T.INTEGER_8]: integers(8, "-128", "127", "int8_t", "i8"),
    [T.INTEGER_16]: integers(16, "-32 768", "32 767", "int16_t", "i16"),
    [T.INTEGER_32]: integers(32, "-2 147 483 648", "2 147 483 647", "int32_t", "i32"),
    [T.NATURAL_8]: integers(8, "0", "255", "uint8_t", "u8"),
    [T.NATURAL_16]: integers(16, "0", "65 535", "uint16_t", "u16"),
    [T.NATURAL_32]: integers(32, "0", "4 294 967 295", "uint32_t", "u32"),
    [T.REAL_32]: describeType(4, "Un número con decimales y unas 7 cifras exactas: `0.1` se lee como `0.10000000149011612`.", "float", "f32"),
    [T.REAL_64]: describeType(8, "Un número con decimales, como los de CLRS.", "double", "f64"),
    [T.BOOLEAN]: describeType(1, "`VERDAD` o `FALSO`.", "bool", "bool"),
    [T.CHARACTER]: describeType(4, "Una letra o un símbolo, también `ñ` o `😀`.", "char32_t", "char"),
    [T.POINTER]: describeType(8, "Un puntero a cualquier bloque, o `NULO`.", "void *", "*mut")
});

function describeType(bytes, description, c, rust) {
    return `${description}\n\nOcupa ${bytes === 1 ? "1 byte" : `${bytes} bytes`}. En C: \`${c}\`. En Rust: \`${rust}\`.`;
}
