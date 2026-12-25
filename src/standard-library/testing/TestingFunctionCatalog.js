import { TestingFunctionName as T } from "../LibraryNames.js";
import { StandardLibraryReturnType } from "../StandardLibraryCatalog.js";

const { VOID, NEVER, STRING, ARRAY } = StandardLibraryReturnType;

const EXPECTED = parameter("esperado", "El valor correcto. Va primero.");
const ACTUAL = parameter("obtenido", "El valor que produjo el código que se prueba.");
const CONDITION = parameter("condicion", "Una comparación, una variable lógica o una llamada que devuelve un valor lógico.");

/**
 * Contratos de `clrs.lib.tst`: sus firmas y su ayuda. No declaran costo, porque
 * comprueban un programa y no forman parte de su algoritmo.
 */
export const TESTING_FUNCTION_DEFINITIONS = Object.freeze({
    ...definition(
        T.ASSERT_EQUAL, [EXPECTED, ACTUAL], VOID,
        "Afirma que los dos valores son iguales. En los arreglos compara todo el contenido, también el de los anidados."
    ),
    ...definition(
        T.ASSERT_NOT_EQUAL,
        [parameter("noEsperado", "El valor que no debe aparecer. Va primero."), ACTUAL], VOID,
        "Afirma que los dos valores son distintos. En los arreglos compara todo el contenido, también el de los anidados."
    ),
    ...definition(
        T.ASSERT_TRUE, [CONDITION], VOID,
        "Afirma que la condición es `VERDAD`."
    ),
    ...definition(
        T.ASSERT_FALSE, [CONDITION], VOID,
        "Afirma que la condición es `FALSO`."
    ),
    ...definition(
        T.ASSERT_CLOSE,
        [EXPECTED, ACTUAL, parameter("tolerancia", "La diferencia máxima que se admite, por ejemplo `0.001`.")], VOID,
        "Afirma que la diferencia entre dos números no supera la tolerancia. Es para números con decimales, " +
        "que rara vez son exactamente iguales: `0.1 + 0.2` no es `0.3`."
    ),
    ...definition(
        T.ASSERT_CONTAINS,
        [
            parameter("elemento", "El elemento del arreglo o el texto de la cadena."),
            parameter("coleccion", "El arreglo o la cadena donde se busca.")
        ], VOID,
        "Afirma que un arreglo tiene el elemento, o que una cadena tiene el texto."
    ),
    ...definition(
        T.ASSERT_ERROR,
        [
            parameter("funcion", "El nombre de la función, sin paréntesis."),
            parameter("argumentos", "Un arreglo con sus argumentos; vacío si no recibe ninguno.")
        ], STRING,
        "Llama a la función y afirma que se produce un error. Devuelve el mensaje del error.\n\n" +
        `Ejemplo: \`${T.ASSERT_ERROR}(Retirar, [100, 500])\`.`
    ),
    ...definition(
        T.FAIL_TEST, [parameter("mensaje", "Por qué falla la prueba.")], NEVER,
        "Hace fallar la prueba con un mensaje. Es para los lugares a los que no se debe llegar."
    ),
    ...definition(
        T.SKIP_TEST, [parameter("motivo", "Por qué se omite la prueba.")], NEVER,
        "Termina la prueba sin aprobarla ni fallarla."
    ),
    ...definition(
        T.SET_INPUT, [parameter("lineas", "Un arreglo con un elemento por cada dato, en el orden en que se leen: cadenas, números o valores lógicos.")], VOID,
        "Prepara lo que recibirán los siguientes `leer`, en lugar de pedirlo en la terminal. " +
        "Sustituye a la preparación anterior.\n\n" +
        `Ejemplo: \`${T.SET_INPUT}(["Ana", 30])\`.`
    ),
    ...definition(
        T.GET_OUTPUT, [], ARRAY,
        "Obtiene las líneas escritas con `escribir` hasta ese momento, en un arreglo de cadenas."
    )
});

/** Lo mismo, con la forma que usa la ayuda del editor para cualquier función de biblioteca. */
export const TESTING_EDITOR_HELP = Object.freeze(Object.fromEntries(
    Object.values(TESTING_FUNCTION_DEFINITIONS).map(({ name, signature, parameters, documentation, returnType }) => [
        name,
        Object.freeze({
            name,
            signature,
            parameters: Object.freeze(parameters.map(item => item.name)),
            parameterDocumentation: Object.freeze(parameters.map(item => item.description)),
            documentation,
            returnType
        })
    ])
));

function definition(name, parameters, returnType, documentation) {
    return {
        [name]: Object.freeze({
            name,
            signature: `${name}(${parameters.map(item => item.name).join(", ")})`,
            parameters: Object.freeze(parameters),
            returnType,
            documentation
        })
    };
}

function parameter(name, description) {
    return Object.freeze({ name, description });
}
