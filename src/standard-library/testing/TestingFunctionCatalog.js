import { defineFunction, defineParameter, describeForEditor } from "../FunctionDefinition.js";
import { TestingFunctionName as T } from "../LibraryNames.js";
import { StandardLibraryReturnType } from "../StandardLibraryCatalog.js";

const { VOID, NEVER, STRING, ARRAY } = StandardLibraryReturnType;

const EXPECTED = defineParameter("esperado", "El valor correcto. Va primero.");
const ACTUAL = defineParameter("obtenido", "El valor que produjo el código que se prueba.");
const CONDITION = defineParameter("condicion", "Una comparación, una variable lógica o una llamada que devuelve un valor lógico.");

/**
 * Contratos de `clrs.lib.tst`: sus firmas y su ayuda. No declaran costo, porque
 * comprueban un programa y no forman parte de su algoritmo.
 */
export const TESTING_FUNCTION_DEFINITIONS = Object.freeze({
    ...defineFunction(
        T.ASSERT_EQUAL, [EXPECTED, ACTUAL], VOID,
        "Afirma que los dos valores son iguales. En los arreglos compara todo el contenido, también el de los anidados."
    ),
    ...defineFunction(
        T.ASSERT_NOT_EQUAL,
        [defineParameter("noEsperado", "El valor que no debe aparecer. Va primero."), ACTUAL], VOID,
        "Afirma que los dos valores son distintos. En los arreglos compara todo el contenido, también el de los anidados."
    ),
    ...defineFunction(
        T.ASSERT_TRUE, [CONDITION], VOID,
        "Afirma que la condición es `VERDAD`."
    ),
    ...defineFunction(
        T.ASSERT_FALSE, [CONDITION], VOID,
        "Afirma que la condición es `FALSO`."
    ),
    ...defineFunction(
        T.ASSERT_CLOSE,
        [EXPECTED, ACTUAL, defineParameter("tolerancia", "La diferencia máxima que se admite, por ejemplo `0.001`.")], VOID,
        "Afirma que la diferencia entre dos números no supera la tolerancia. Es para números con decimales, " +
        "que rara vez son exactamente iguales: `0.1 + 0.2` no es `0.3`."
    ),
    ...defineFunction(
        T.ASSERT_CONTAINS,
        [
            defineParameter("elemento", "El elemento del arreglo o el texto de la cadena."),
            defineParameter("coleccion", "El arreglo o la cadena donde se busca.")
        ], VOID,
        "Afirma que un arreglo tiene el elemento, o que una cadena tiene el texto."
    ),
    ...defineFunction(
        T.ASSERT_ERROR,
        [
            defineParameter("funcion", "El nombre de la función, sin paréntesis."),
            defineParameter("argumentos", "Un arreglo con sus argumentos; vacío si no recibe ninguno.")
        ], STRING,
        "Llama a la función y afirma que se produce un error. Devuelve el mensaje del error.\n\n" +
        `Ejemplo: \`${T.ASSERT_ERROR}(Retirar, [100, 500])\`.`
    ),
    ...defineFunction(
        T.FAIL_TEST, [defineParameter("mensaje", "Por qué falla la prueba.")], NEVER,
        "Hace fallar la prueba con un mensaje. Es para los lugares a los que no se debe llegar."
    ),
    ...defineFunction(
        T.SKIP_TEST, [defineParameter("motivo", "Por qué se omite la prueba.")], NEVER,
        "Termina la prueba sin aprobarla ni fallarla."
    ),
    ...defineFunction(
        T.SET_INPUT, [defineParameter("lineas", "Un arreglo con un elemento por cada dato, en el orden en que se leen: cadenas, números o valores lógicos.")], VOID,
        "Prepara lo que recibirán los siguientes `leer`, en lugar de pedirlo en la terminal. " +
        "Sustituye a la preparación anterior.\n\n" +
        `Ejemplo: \`${T.SET_INPUT}(["Ana", 30])\`.`
    ),
    ...defineFunction(
        T.GET_OUTPUT, [], ARRAY,
        "Obtiene las líneas escritas con `escribir` hasta ese momento, en un arreglo de cadenas."
    )
});

/** Lo mismo, con la forma que usa la ayuda del editor para cualquier función de biblioteca. */
export const TESTING_EDITOR_HELP = describeForEditor(TESTING_FUNCTION_DEFINITIONS);
