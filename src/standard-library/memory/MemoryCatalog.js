import { defineFunction, defineParameter, describeForEditor } from "../FunctionDefinition.js";
import { MemoryFunctionName as M, MemoryTypeName as T } from "../LibraryNames.js";
import { StandardLibraryReturnType } from "../StandardLibraryCatalog.js";

const { VOID, NUMBER, BOOLEAN, POINTER } = StandardLibraryReturnType;

/** Si el primer argumento de una función debe ser un tipo, o también puede serlo. */
export const TypeArgument = Object.freeze({ REQUIRED: "required", ACCEPTED: "accepted" });

const TYPE = defineParameter("tipo", `Qué guarda cada elemento, como \`${T.INTEGER_32}\`, o una estructura del programa.`,
    { type: TypeArgument.REQUIRED });
const COUNT = defineParameter("cantidad", "Cuántos elementos, no cuántos bytes. Sin ella, uno.");
const BLOCK = defineParameter("bloque", "El puntero que devolvió la reserva.");
const LENT = defineParameter("bloque", "Un bloque con propiedad, algo que posee u otro préstamo.");
const SHARED = defineParameter("bloque", `Un bloque de \`${M.RESERVE_SHARED}\`, por medio de un dueño, un préstamo o una referencia débil.`);
const OR_NULL = { returnLabel: "Puntero o NULO" };
const AMOUNT = defineParameter("cantidad", "Cuántos elementos, no cuántos bytes.");
const TARGET = defineParameter("destino", "Un puntero al primer elemento que se escribe.");

/**
 * Contratos de `clrs.lib.mem`: sus firmas y su ayuda. Todavía no declaran costo.
 */
export const MEMORY_FUNCTION_DEFINITIONS = Object.freeze({
    ...defineFunction(
        M.RESERVE, [TYPE, COUNT], POINTER,
        "Reserva un bloque de memoria y devuelve un puntero a su comienzo, o `NULO` si no hay memoria. " +
        "Sus elementos no tienen valor hasta que se les asigna uno. En C: `malloc`.\n\n" +
        `Ejemplo: \`datos = ${M.RESERVE}(${T.INTEGER_32}, 100)\`. Se usa como un arreglo, \`datos[0] = 150\`, ` +
        `y se libera con \`${M.RELEASE}(datos)\`.`,
        OR_NULL
    ),
    ...defineFunction(
        M.RESERVE_ZEROED, [TYPE, COUNT], POINTER,
        `Lo mismo que \`${M.RESERVE}\`, con todos sus elementos en cero, \`FALSO\` o \`NULO\`. En C: \`calloc\`.`,
        OR_NULL
    ),
    ...defineFunction(
        M.RESERVE_ALIGNED,
        [TYPE, AMOUNT, defineParameter("alineacion", "Una potencia de dos, como `64`.")], POINTER,
        `Lo mismo que \`${M.RESERVE}\`, en una dirección múltiplo de \`alineacion\`. En C: \`aligned_alloc\`.`,
        OR_NULL
    ),
    ...defineFunction(
        M.RESIZE, [BLOCK, defineParameter("cantidad", "Cuántos elementos tendrá.")], POINTER,
        "Cambia el tamaño de un bloque y conserva los elementos que caben. Devuelve otro puntero: los anteriores dejan de " +
        "servir, aunque el bloque no se mueva. Si no hay memoria devuelve `NULO` y el bloque sigue como estaba. En C: `realloc`.",
        OR_NULL
    ),
    ...defineFunction(
        M.RELEASE, [BLOCK], VOID,
        "Libera un bloque. Después no se puede usar ningún puntero a él. Con `NULO` no hace nada. En C: `free`."
    ),
    ...defineFunction(
        M.ADDRESS, [defineParameter("posicion", "Una posición de un bloque, como `datos[2]`, o un campo, como `nodo.clave`.")], POINTER,
        "Devuelve un puntero a una posición de un bloque o a un campo. En C: `&`.\n\n" +
        `Ejemplo: \`p = ${M.ADDRESS}(datos[2])\`. Después, \`*p\` es lo mismo que \`datos[2]\`, y \`p + 1\` apunta a \`datos[3]\`.`,
        { returnLabel: T.POINTER }
    ),
    ...defineFunction(
        M.SIZE, [defineParameter("algo", "Un tipo, una estructura o el puntero que devolvió una reserva.", { type: TypeArgument.ACCEPTED })], NUMBER,
        "Los bytes que ocupa un tipo, una estructura o un bloque. Los de una estructura incluyen los que quedan sin usar entre " +
        "sus campos. En C: `sizeof`."
    ),
    ...defineFunction(
        M.ALIGNMENT, [TYPE], NUMBER,
        "De qué número debe ser múltiplo la dirección de un tipo. La de una estructura es la mayor de sus campos. En C: `alignof`."
    ),
    ...defineFunction(
        M.OFFSET, [defineParameter("campo", "Una estructura y uno de sus campos, como `Nodo.siguiente`.")], NUMBER,
        "En qué byte de la estructura empieza un campo. En C: `offsetof`."
    ),
    ...defineFunction(
        M.COPY, [TARGET, defineParameter("origen", "Un puntero al primer elemento que se copia."), AMOUNT], VOID,
        `Copia elementos de un bloque a otro del mismo tipo. Las dos zonas no pueden pisarse: para eso está \`${M.MOVE}\`. En C: \`memcpy\`.`
    ),
    ...defineFunction(
        M.MOVE, [TARGET, defineParameter("origen", "Un puntero al primer elemento que se copia."), AMOUNT], VOID,
        "Copia elementos aunque las dos zonas se pisen, por ejemplo para desplazarlos dentro de un bloque. En C: `memmove`."
    ),
    ...defineFunction(
        M.FILL, [TARGET, defineParameter("valor", "El valor que se guarda en cada elemento."), AMOUNT], VOID,
        "Guarda el mismo valor en varios elementos. En C, `memset` lo hace byte a byte."
    ),
    ...defineFunction(
        M.COMPARE,
        [defineParameter("a", "Un puntero al comienzo de la primera zona."), defineParameter("b", "Un puntero al comienzo de la segunda."), AMOUNT], NUMBER,
        "Compara elementos en orden: `0` si son iguales; si no, `-1` o `1` según cuál es menor en la primera diferencia. En C: `memcmp`."
    ),
    ...defineFunction(
        M.FIND,
        [defineParameter("origen", "Un puntero al primer elemento donde se busca."), defineParameter("valor", "El valor que se busca."), AMOUNT], POINTER,
        "Busca un valor y devuelve un puntero al primer elemento que lo tiene, o `NULO`. En C: `memchr`.",
        OR_NULL
    ),
    ...defineFunction(
        M.RESERVE_OWNED, [TYPE, COUNT], POINTER,
        "Reserva un bloque con un dueño: la variable donde se guarda, o un campo o una posición de otro bloque con propiedad. Se libera solo cuando su dueño " +
        "termina o recibe otro valor. Sus elementos no tienen valor hasta que se les asigna uno. Si no hay memoria, el programa " +
        "se detiene. En Rust: `Box`.\n\n" +
        `Ejemplo: \`a = ${M.RESERVE_OWNED}(${T.INTEGER_32}, 100)\`. Con \`b = a\` tendría dos dueños y es un error: ` +
        `se elige entre \`b = ${M.TRANSFER}(a)\`, \`b = ${M.LEND}(a)\` y \`b = ${M.CLONE}(a)\`.`,
        { returnLabel: T.POINTER }
    ),
    ...defineFunction(
        M.TRANSFER, [defineParameter("bloque", "La variable, el campo o la posición que tiene la propiedad.")], POINTER,
        "Pasa la propiedad de un bloque a quien recibe el resultado. Después, la variable ya no se puede usar hasta que se le " +
        "asigna otro valor; un campo o una posición queda en `NULO`. Con `NULO` devuelve `NULO`. En Rust: un movimiento.\n\n" +
        `Ejemplo: \`Guardar(${M.TRANSFER}(a))\`.`,
        OR_NULL
    ),
    ...defineFunction(
        M.CLONE, [defineParameter("bloque", "Un bloque con propiedad.")], POINTER,
        "Crea otro bloque con propiedad y el mismo contenido. También clona lo que el bloque posee, como el resto de una lista. " +
        "Con `NULO` devuelve `NULO`. En Rust: `clone`.",
        OR_NULL
    ),
    ...defineFunction(
        M.LEND, [LENT], POINTER,
        "Presta un bloque para leerlo, sin que cambie de dueño. Puede haber varios a la vez, y mientras duran nadie puede cambiarlo. " +
        "Termina con la variable que lo guarda. Con `NULO` devuelve `NULO`. En Rust: `&`.\n\n" +
        `Ejemplo: \`MostrarLista(${M.LEND}(a))\`. Para recorrer una lista: \`actual = ${M.LEND}(actual.siguiente)\`.`,
        OR_NULL
    ),
    ...defineFunction(
        M.LEND_MUTABLE, [LENT], POINTER,
        "Presta un bloque para leerlo y cambiarlo. Es el único mientras dura: ni siquiera su dueño puede usarlo. Termina con la " +
        "variable que lo guarda. Con `NULO` devuelve `NULO`. En Rust: `&mut`.\n\n" +
        `Ejemplo: \`OrdenarLista(${M.LEND_MUTABLE}(a))\`.`,
        OR_NULL
    ),
    ...defineFunction(
        M.END_LOAN, [defineParameter("prestamo", "La variable que guarda el préstamo.")], VOID,
        "Termina un préstamo antes que su variable, para que el dueño pueda volver a usar el bloque. Con `NULO` no hace nada. " +
        "En Rust termina solo, después de su último uso."
    ),
    ...defineFunction(
        M.RESERVE_SHARED, [TYPE, COUNT], POINTER,
        "Reserva un bloque que puede tener varios dueños. Se libera solo cuando desaparece el último, y todos pueden leerlo y " +
        "cambiarlo. Si no hay memoria, el programa se detiene. En Rust: `Rc` con `RefCell`.\n\n" +
        `Ejemplo: \`a = ${M.RESERVE_SHARED}(${T.INTEGER_32})\` y después \`b = ${M.SHARE}(a)\`.`,
        { returnLabel: T.POINTER }
    ),
    ...defineFunction(
        M.SHARE, [SHARED], POINTER,
        "Añade un dueño a un bloque compartido. Con `NULO` devuelve `NULO`. En Rust: `Rc::clone`.",
        OR_NULL
    ),
    ...defineFunction(
        M.COUNT_OWNERS, [SHARED], NUMBER,
        "Cuántos dueños tiene un bloque compartido. Las referencias débiles no cuentan. En Rust: `Rc::strong_count`."
    ),
    ...defineFunction(
        M.WEAKEN, [SHARED], POINTER,
        "Apunta a un bloque compartido sin ser su dueño, para que dos bloques puedan señalarse sin que ninguno se quede sin " +
        "liberar. Se usa como un puntero y se copia con `=`. Con `NULO` devuelve `NULO`. En Rust: `Weak`.\n\n" +
        `Ejemplo: \`hijo.padre = ${M.WEAKEN}(padre)\`.`,
        OR_NULL
    ),
    ...defineFunction(
        M.IS_ALIVE, [defineParameter("referencia", "Una referencia débil.")], BOOLEAN,
        "`VERDAD` si el bloque al que apunta una referencia débil todavía existe. Con `NULO` devuelve `FALSO`. En Rust: `upgrade`."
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

/** Cuántos bytes ocupa cada tipo, que son también su alineación. Los da `createMemoryTypes`. */
export const MEMORY_TYPE_SIZES = Object.freeze({
    [T.INTEGER_8]: 1,
    [T.INTEGER_16]: 2,
    [T.INTEGER_32]: 4,
    [T.NATURAL_8]: 1,
    [T.NATURAL_16]: 2,
    [T.NATURAL_32]: 4,
    [T.REAL_32]: 4,
    [T.REAL_64]: 8,
    [T.BOOLEAN]: 1,
    [T.CHARACTER]: 4,
    [T.POINTER]: 8
});

/** Qué guarda cada tipo. */
export const MEMORY_TYPE_HELP = Object.freeze(Object.fromEntries([
    [T.INTEGER_8, "Un entero de -128 a 127.", "int8_t", "i8"],
    [T.INTEGER_16, "Un entero de -32 768 a 32 767.", "int16_t", "i16"],
    [T.INTEGER_32, "Un entero de -2 147 483 648 a 2 147 483 647.", "int32_t", "i32"],
    [T.NATURAL_8, "Un entero de 0 a 255.", "uint8_t", "u8"],
    [T.NATURAL_16, "Un entero de 0 a 65 535.", "uint16_t", "u16"],
    [T.NATURAL_32, "Un entero de 0 a 4 294 967 295.", "uint32_t", "u32"],
    [T.REAL_32, "Un número con decimales y unas 7 cifras exactas: `0.1` se lee como `0.10000000149011612`.", "float", "f32"],
    [T.REAL_64, "Un número con decimales, como los de CLRS.", "double", "f64"],
    [T.BOOLEAN, "`VERDAD` o `FALSO`.", "bool", "bool"],
    [T.CHARACTER, "Una letra o un símbolo, también `ñ` o `😀`.", "char32_t", "char"],
    [T.POINTER, "Un puntero a cualquier bloque, o `NULO`.", "void *", "*mut"]
].map(([name, description, c, rust]) => {
    const bytes = MEMORY_TYPE_SIZES[name];

    return [name, `${description}\n\nOcupa ${bytes === 1 ? "1 byte" : `${bytes} bytes`}. En C: \`${c}\`. En Rust: \`${rust}\`.`];
})));
