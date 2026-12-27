import {
    CLRS_STANDARD_LIBRARY_NAMES,
    getStandardLibraryDefinition
} from "./StandardLibraryCatalog.js";
import { GUI_EDITOR_HELP } from "./gui/GuiEditorCatalog.js";
import { MEMORY_EDITOR_HELP } from "./memory/MemoryCatalog.js";
import { TESTING_EDITOR_HELP } from "./testing/TestingFunctionCatalog.js";
import { LibraryModule, StandardFunctionName as S } from "./LibraryNames.js";

/** Nombre corriente de cada biblioteca que se puede incluir. */
export const LIBRARY_MODULE_LABEL = Object.freeze({
    [LibraryModule.STANDARD]: "Biblioteca estándar",
    [LibraryModule.GUI]: "Biblioteca de interfaz gráfica",
    [LibraryModule.TESTING]: "Biblioteca de pruebas",
    [LibraryModule.MEMORY]: "Biblioteca de memoria"
});

/** Qué contiene cada una. */
export const LIBRARY_MODULE_HELP = Object.freeze({
    [LibraryModule.STANDARD]:
        `${LIBRARY_MODULE_LABEL[LibraryModule.STANDARD]}: ` +
        "funciones de matemáticas, estadística, cadenas, arreglos, tipos y archivos.",
    [LibraryModule.GUI]:
        `${LIBRARY_MODULE_LABEL[LibraryModule.GUI]}: ventanas, controles, eventos, diálogos y temas. ` +
        "Al ejecutar un programa que la incluye se prepara GTK, aunque no use sus funciones.",
    [LibraryModule.TESTING]:
        `${LIBRARY_MODULE_LABEL[LibraryModule.TESTING]}: afirmaciones sobre resultados y errores, ` +
        "y entrada y salida preparadas para probar un programa completo.",
    [LibraryModule.MEMORY]:
        `${LIBRARY_MODULE_LABEL[LibraryModule.MEMORY]}: reservar, usar y liberar bloques de memoria, ` +
        "como en C, con errores que explican qué pasó."
});

const RAW_HELP = Object.freeze({
    [S.READ_FILE]: help(
        ["ruta"],
        "Lee el contenido de un archivo."
    ),
    [S.FILE_EXISTS]: help(
        ["ruta"],
        "Determina si un archivo existe."
    ),
    [S.FILE_SIZE]: help(
        ["ruta"],
        "Obtiene el tamaño de un archivo en bytes."
    ),
    [S.CREATE_FILE]: help(
        ["ruta"],
        "Crea un archivo vacío."
    ),
    [S.WRITE_FILE]: help(
        ["ruta", "contenido"],
        "Agrega contenido al final de un archivo."
    ),
    [S.DELETE_FILE]: help(
        ["ruta"],
        "Elimina un archivo."
    ),
    [S.ABSOLUTE]: help(
        ["numero"],
        "Obtiene el valor absoluto de un número."
    ),
    [S.MINIMUM]: help(
        ["a", "b"],
        "Obtiene el menor de dos números."
    ),
    [S.MAXIMUM]: help(
        ["a", "b"],
        "Obtiene el mayor de dos números."
    ),
    [S.ROUND]: help(
        ["numero"],
        "Redondea un número al entero más cercano."
    ),
    [S.FLOOR]: help(
        ["numero"],
        "Obtiene el entero inferior de un número."
    ),
    [S.SQUARE_ROOT]: help(
        ["numero"],
        "Calcula la raíz cuadrada de un número."
    ),
    [S.CUBE_ROOT]: help(
        ["numero"],
        "Calcula la raíz cúbica de un número."
    ),
    [S.EXPONENTIAL]: help(
        ["numero"],
        "Calcula el número de Euler elevado al valor indicado."
    ),
    [S.NATURAL_LOG]: help(
        ["numero"],
        "Calcula el logaritmo natural."
    ),
    [S.LOG10]: help(
        ["numero"],
        "Calcula el logaritmo en base 10."
    ),
    [S.LOG2]: help(
        ["numero"],
        "Calcula el logaritmo en base 2."
    ),
    [S.SINE]: help(
        ["radianes"],
        "Calcula el seno de un ángulo en radianes."
    ),
    [S.COSINE]: help(
        ["radianes"],
        "Calcula el coseno de un ángulo en radianes."
    ),
    [S.TANGENT]: help(
        ["radianes"],
        "Calcula la tangente de un ángulo en radianes."
    ),
    [S.ARCSINE]: help(
        ["numero"],
        "Calcula el arcoseno."
    ),
    [S.ARCCOSINE]: help(
        ["numero"],
        "Calcula el arcocoseno."
    ),
    [S.TO_RADIANS]: help(
        ["grados"],
        "Convierte grados a radianes."
    ),
    [S.TO_DEGREES]: help(
        ["radianes"],
        "Convierte radianes a grados."
    ),
    [S.PI]: help(
        [],
        "Obtiene el valor de π."
    ),
    [S.E]: help(
        [],
        "Obtiene el número de Euler."
    ),
    [S.RANDOM]: help(
        ["minimo", "maximo"],
        "Genera un número aleatorio entre dos límites."
    ),
    [S.MEAN]: help(
        ["arreglo"],
        "Calcula el promedio de un arreglo de números."
    ),
    [S.SUM]: help(
        ["arreglo"],
        "Calcula la suma de un arreglo de números."
    ),
    [S.MEDIAN]: help(
        ["arreglo"],
        "Calcula la mediana de un arreglo de números."
    ),
    [S.VARIANCE]: help(
        ["arreglo"],
        "Calcula la varianza de un arreglo de números."
    ),
    [S.LENGTH]: help(
        ["estructura"],
        "Obtiene la longitud de una cadena o un arreglo."
    ),
    [S.CHARACTER_AT]: help(
        ["cadena", "posicion"],
        "Obtiene el carácter ubicado en una posición."
    ),
    [S.SUBSTRING]: help(
        ["cadena", "inicio", "fin"],
        "Obtiene una subcadena dentro de un rango."
    ),
    [S.TO_UPPERCASE]: help(
        ["cadena"],
        "Convierte una cadena a mayúsculas."
    ),
    [S.TO_LOWERCASE]: help(
        ["cadena"],
        "Convierte una cadena a minúsculas."
    ),
    [S.TRIM]: help(
        ["cadena"],
        "Elimina los espacios al inicio y al final."
    ),
    [S.REPLACE]: help(
        ["cadena", "viejo", "nuevo"],
        "Reemplaza todas las apariciones de un texto."
    ),
    [S.SPLIT]: help(
        ["cadena", "separador"],
        "Divide una cadena utilizando un separador."
    ),
    [S.IS_NUMERIC_STRING]: help(
        ["cadena"],
        "Determina si una cadena representa un número."
    ),
    [S.IS_EMPTY]: help(
        ["cadena"],
        "Determina si una cadena está vacía."
    ),
    [S.STARTS_WITH]: help(
        ["cadena", "texto"],
        "Determina si una cadena comienza con otro texto."
    ),
    [S.ENDS_WITH]: help(
        ["cadena", "texto"],
        "Determina si una cadena termina con otro texto."
    ),
    [S.APPEND]: help(
        ["arreglo", "valor"],
        "Agrega un elemento al final de un arreglo."
    ),
    [S.REMOVE]: help(
        ["arreglo", "indice"],
        "Elimina el elemento ubicado en un índice."
    ),
    [S.INSERT]: help(
        ["arreglo", "indice", "valor"],
        "Inserta un elemento en un índice determinado."
    ),
    [S.INDEX_OF]: help(
        ["arreglo", "valor"],
        "Obtiene el índice de un elemento en un arreglo."
    ),
    [S.CONTAINS]: help(
        ["arreglo", "valor"],
        "Determina si un arreglo contiene un elemento."
    ),
    [S.SORT]: help(
        ["arreglo"],
        "Ordena un arreglo de forma ascendente."
    ),
    [S.REVERSE]: help(
        ["arreglo"],
        "Invierte el orden de los elementos de un arreglo."
    ),
    [S.COPY]: help(
        ["arreglo"],
        "Crea una copia independiente de un arreglo y de todos los que contiene."
    ),
    [S.JOIN]: help(
        ["arreglo", "separador"],
        "Une los elementos de un arreglo mediante un separador."
    ),
    [S.IS_NUMBER]: help(
        ["valor"],
        "Determina si un valor es de tipo número."
    ),
    [S.IS_STRING]: help(
        ["valor"],
        "Determina si un valor es de tipo cadena."
    ),
    [S.IS_BOOLEAN]: help(
        ["valor"],
        "Determina si un valor es de tipo lógico."
    ),
    [S.TO_NUMBER]: help(
        ["valor"],
        "Convierte un valor a número."
    ),
    [S.TO_STRING]: help(
        ["valor"],
        "Convierte un valor a cadena."
    ),
    [S.TO_BOOLEAN]: help(
        ["valor"],
        "Convierte un valor a lógico."
    ),
    [S.THROW_ERROR]: help(
        ["mensaje"],
        "Interrumpe el programa con un error definido por el usuario."
    )
});

export const CLRS_STANDARD_LIBRARY_HELP =
    Object.freeze(
        { ...Object.fromEntries(
            CLRS_STANDARD_LIBRARY_NAMES
                .map(name => {
                    const raw =
                        RAW_HELP[name];

                    if (raw == null) {
                        throw new Error(
                            "Missing language help for standard function " +
                            name
                        );
                    }

                    const definition =
                        getStandardLibraryDefinition(
                            name
                        );

                    return [
                        name,
                        Object.freeze({
                            name,
                            signature:
                                formatSignature(
                                    name,
                                    raw.parameters
                                ),
                            parameters:
                                raw.parameters,
                            documentation:
                                raw.documentation,
                            returnType:
                                definition
                                    .returnType,
                            cost:
                                definition.cost
                        })
                    ];
                })
        ), ...GUI_EDITOR_HELP, ...TESTING_EDITOR_HELP, ...MEMORY_EDITOR_HELP }
    );

export function getStandardLibraryHelp(
    name
) {
    return (
        CLRS_STANDARD_LIBRARY_HELP[
            name
        ] ??
        null
    );
}

function help(
    parameters,
    documentation
) {
    return Object.freeze({
        parameters:
            Object.freeze([
                ...parameters
            ]),
        documentation
    });
}

function formatSignature(
    name,
    parameters
) {
    return (
        name +
        "(" +
        parameters.join(", ") +
        ")"
    );
}
