import { StandardFunctionName as S } from "./LibraryNames.js";
export const StandardLibraryCost =
    Object.freeze({
        CONSTANT: "constant",
        LINEAR_N: "linear-n",
        LINEAR_M: "linear-m",
        LINEAR_K: "linear-k",
        N_LOG_N: "n-log-n",
        LOG_N: "log-n",
        // Lo que cueste la función que recibe.
        RECEIVED: "received",
        // Las longitudes de los dos primeros argumentos.
        N_PLUS_M: "n-plus-m",
        // La longitud por la cantidad, y la mayor de las dos.
        N_TIMES_K: "n-times-k",
        N_OR_K: "n-or-k"
    });

export const StandardLibraryReturnType =
    Object.freeze({
        UNKNOWN: "unknown",
        VOID: "void",
        NEVER: "never",
        NUMBER: "number",
        STRING: "string",
        BOOLEAN: "boolean",
        ARRAY: "array",
        POINTER: "pointer"
    });

export const StandardLibrarySymbolicEffect =
    Object.freeze({
        OPAQUE: "opaque",
        CONSTANT: "constant",
        ROUNDING: "rounding",
        ABSOLUTE: "absolute",
        SIZE: "size",
        LOGARITHMIC: "logarithmic",
        ROOT: "root",
        EXPONENTIAL: "exponential",
        LINEAR: "linear",
        BOUNDED: "bounded",
        EXTREMUM: "extremum"
    });

const {
    CONSTANT,
    LINEAR_N,
    LINEAR_M,
    LINEAR_K,
    N_LOG_N,
    LOG_N,
    RECEIVED,
    N_PLUS_M,
    N_TIMES_K,
    N_OR_K
} = StandardLibraryCost;
const {
    UNKNOWN,
    VOID,
    NEVER,
    NUMBER,
    STRING,
    BOOLEAN,
    ARRAY
} = StandardLibraryReturnType;
const Effect =
    StandardLibrarySymbolicEffect;

export const CLRS_STANDARD_LIBRARY =
    Object.freeze({
        // Files
        [S.READ_FILE]:
            definition(
                LINEAR_N,
                STRING
            ),
        [S.FILE_EXISTS]:
            definition(
                CONSTANT,
                BOOLEAN
            ),
        [S.FILE_SIZE]:
            definition(
                CONSTANT,
                NUMBER
            ),
        [S.CREATE_FILE]:
            definition(
                CONSTANT,
                VOID
            ),
        [S.APPEND_FILE]:
            definition(
                LINEAR_M,
                VOID
            ),
        [S.DELETE_FILE]:
            definition(
                CONSTANT,
                VOID
            ),
        [S.OVERWRITE_FILE]:
            definition(
                LINEAR_M,
                VOID
            ),
        [S.FILE_MODIFIED]:
            definition(
                CONSTANT,
                UNKNOWN
            ),
        [S.MOVE_FILE]:
            definition(
                LINEAR_N,
                VOID
            ),
        [S.COPY_FILE]:
            definition(
                LINEAR_N,
                VOID
            ),
        [S.READ_BYTES]:
            definition(
                LINEAR_N,
                ARRAY
            ),
        [S.WRITE_BYTES]:
            definition(
                LINEAR_M,
                VOID
            ),

        // Mathematics
        [S.ABSOLUTE]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.ABSOLUTE
                )
            ),
        [S.MINIMUM]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.EXTREMUM,
                    {
                        operation: "minimum"
                    }
                )
            ),
        [S.MAXIMUM]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.EXTREMUM,
                    {
                        operation: "maximum"
                    }
                )
            ),
        [S.ROUND]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.ROUNDING,
                    {
                        direction: "nearest"
                    }
                )
            ),
        [S.FLOOR]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.ROUNDING,
                    {
                        direction: "floor"
                    }
                )
            ),
        [S.CEILING]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.ROUNDING,
                    {
                        direction: "ceiling"
                    }
                )
            ),
        [S.TRUNCATE]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.ROUNDING,
                    {
                        direction: "truncate"
                    }
                )
            ),
        [S.SQUARE_ROOT]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.ROOT,
                    {
                        exponent: 1 / 2
                    }
                )
            ),
        [S.CUBE_ROOT]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.ROOT,
                    {
                        exponent: 1 / 3
                    }
                )
            ),
        [S.EXPONENTIAL]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.EXPONENTIAL,
                    {
                        base: Math.E
                    }
                )
            ),
        [S.NATURAL_LOG]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.LOGARITHMIC
                )
            ),
        [S.LOG10]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.LOGARITHMIC,
                    {
                        base: 10
                    }
                )
            ),
        [S.LOG2]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.LOGARITHMIC,
                    {
                        base: 2
                    }
                )
            ),
        [S.SINE]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.BOUNDED
                )
            ),
        [S.COSINE]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.BOUNDED
                )
            ),
        [S.TANGENT]:
            definition(
                CONSTANT,
                NUMBER
            ),
        [S.ARCSINE]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.BOUNDED
                )
            ),
        [S.ARCCOSINE]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.BOUNDED
                )
            ),
        [S.ARCTANGENT]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.BOUNDED
                )
            ),
        [S.ARCTANGENT_2]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.BOUNDED
                )
            ),
        [S.HYPERBOLIC_SINE]:
            definition(
                CONSTANT,
                NUMBER
            ),
        [S.HYPERBOLIC_COSINE]:
            definition(
                CONSTANT,
                NUMBER
            ),
        [S.HYPERBOLIC_TANGENT]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.BOUNDED
                )
            ),
        [S.HYPERBOLIC_ARCSINE]:
            definition(
                CONSTANT,
                NUMBER
            ),
        [S.HYPERBOLIC_ARCCOSINE]:
            definition(
                CONSTANT,
                NUMBER
            ),
        [S.HYPERBOLIC_ARCTANGENT]:
            definition(
                CONSTANT,
                NUMBER
            ),
        [S.TO_RADIANS]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.LINEAR
                )
            ),
        [S.TO_DEGREES]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.LINEAR
                )
            ),
        [S.PI]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.CONSTANT
                )
            ),
        [S.E]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.CONSTANT
                )
            ),
        [S.RANDOM]:
            definition(
                CONSTANT,
                NUMBER
            ),

        // Strings and structural measures
        [S.LENGTH]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.SIZE
                )
            ),
        [S.CHARACTER_AT]:
            definition(
                CONSTANT,
                STRING
            ),
        [S.SUBSTRING]:
            definition(
                LINEAR_K,
                STRING
            ),
        [S.TO_UPPERCASE]:
            definition(
                LINEAR_N,
                STRING
            ),
        [S.TO_LOWERCASE]:
            definition(
                LINEAR_N,
                STRING
            ),
        [S.TRIM]:
            definition(
                LINEAR_N,
                STRING
            ),
        [S.TRIM_START]:
            definition(
                LINEAR_N,
                STRING
            ),
        [S.TRIM_END]:
            definition(
                LINEAR_N,
                STRING
            ),
        [S.REPLACE]:
            definition(
                LINEAR_N,
                STRING
            ),
        [S.REPLACE_FIRST]:
            definition(
                LINEAR_N,
                STRING
            ),
        [S.SPLIT]:
            definition(
                LINEAR_N,
                ARRAY
            ),
        [S.LINES]:
            definition(
                LINEAR_N,
                ARRAY
            ),
        [S.COMPARE]:
            definition(
                N_PLUS_M,
                NUMBER
            ),
        [S.REPEAT]:
            definition(
                N_TIMES_K,
                STRING
            ),
        [S.PAD_START]:
            definition(
                N_OR_K,
                STRING
            ),
        [S.PAD_END]:
            definition(
                N_OR_K,
                STRING
            ),
        [S.FORMAT]:
            definition(
                CONSTANT,
                STRING
            ),
        [S.IS_NUMERIC_STRING]:
            definition(
                LINEAR_N,
                BOOLEAN
            ),
        [S.IS_EMPTY]:
            definition(
                CONSTANT,
                BOOLEAN
            ),
        [S.STARTS_WITH]:
            definition(
                LINEAR_M,
                BOOLEAN
            ),
        [S.ENDS_WITH]:
            definition(
                LINEAR_M,
                BOOLEAN
            ),

        // Arrays
        [S.APPEND]:
            definition(
                CONSTANT,
                ARRAY
            ),
        [S.REMOVE]:
            definition(
                LINEAR_N,
                ARRAY
            ),
        [S.INSERT]:
            definition(
                LINEAR_N,
                ARRAY
            ),
        [S.INDEX_OF]:
            definition(
                LINEAR_N,
                NUMBER
            ),
        [S.CONTAINS]:
            definition(
                LINEAR_N,
                BOOLEAN
            ),
        [S.SORT]:
            definition(
                N_LOG_N,
                ARRAY
            ),
        [S.REVERSE]:
            definition(
                LINEAR_N,
                ARRAY
            ),
        [S.COPY]:
            definition(
                LINEAR_N,
                ARRAY
            ),
        [S.JOIN]:
            definition(
                LINEAR_N,
                STRING
            ),
        [S.LAST_INDEX_OF]:
            definition(
                LINEAR_N,
                NUMBER
            ),
        [S.LAST]:
            definition(
                CONSTANT,
                UNKNOWN
            ),
        [S.TAKE_LAST]:
            definition(
                CONSTANT,
                UNKNOWN
            ),
        [S.FILL]:
            definition(
                LINEAR_K,
                ARRAY
            ),
        [S.BINARY_SEARCH]:
            definition(
                LOG_N,
                NUMBER
            ),
        [S.MAP]:
            definition(
                RECEIVED,
                ARRAY
            ),
        [S.FILTER]:
            definition(
                RECEIVED,
                ARRAY
            ),
        [S.REDUCE]:
            definition(
                RECEIVED,
                UNKNOWN
            ),
        [S.ANY]:
            definition(
                RECEIVED,
                BOOLEAN
            ),
        [S.ALL]:
            definition(
                RECEIVED,
                BOOLEAN
            ),
        [S.INDEX_WHERE]:
            definition(
                RECEIVED,
                NUMBER
            ),

        // Types
        [S.TYPE_OF]:
            definition(
                CONSTANT,
                STRING
            ),
        [S.IS_NUMBER]:
            definition(
                CONSTANT,
                BOOLEAN
            ),
        [S.IS_STRING]:
            definition(
                CONSTANT,
                BOOLEAN
            ),
        [S.IS_BOOLEAN]:
            definition(
                CONSTANT,
                BOOLEAN
            ),
        [S.IS_ARRAY]:
            definition(
                CONSTANT,
                BOOLEAN
            ),
        [S.IS_INTEGER]:
            definition(
                CONSTANT,
                BOOLEAN
            ),
        [S.IS_FINITE]:
            definition(
                CONSTANT,
                BOOLEAN
            ),
        [S.TO_NUMBER]:
            definition(
                CONSTANT,
                NUMBER
            ),
        [S.TO_STRING]:
            definition(
                CONSTANT,
                STRING
            ),
        [S.TO_BOOLEAN]:
            definition(
                CONSTANT,
                BOOLEAN
            ),
        [S.CODE_OF_CHARACTER]:
            definition(
                CONSTANT,
                NUMBER,
                symbolic(
                    Effect.BOUNDED
                )
            ),
        [S.CHARACTER_OF_CODE]:
            definition(
                CONSTANT,
                STRING
            ),
        [S.TO_BASE]:
            definition(
                CONSTANT,
                STRING
            ),
        [S.FROM_BASE]:
            definition(
                LINEAR_N,
                NUMBER
            ),
        [S.ENCODE_UTF8]:
            definition(
                LINEAR_N,
                ARRAY
            ),
        [S.DECODE_UTF8]:
            definition(
                LINEAR_N,
                STRING
            ),

        // Errors
        [S.THROW_ERROR]:
            definition(
                CONSTANT,
                NEVER
            ),
        [S.ENSURE]:
            definition(
                CONSTANT,
                VOID
            ),
        [S.TRY]:
            definition(
                RECEIVED,
                UNKNOWN
            ),
        [S.LAST_ERROR]:
            definition(
                CONSTANT,
                UNKNOWN
            ),
        [S.EXIT]:
            definition(
                CONSTANT,
                NEVER
            ),
        [S.WRITE_ERROR]:
            definition(
                CONSTANT,
                VOID
            )
    });

/**
 * Lo que sabe el análisis de una función de la biblioteca. De las que llaman a otra, como `Mapear` o `Intentar`, nada: cuestan lo que
 * cueste la que reciben, que además puede cambiar cualquier arreglo. Para él son funciones que no conoce.
 */
export function getStandardLibraryDefinition(
    name
) {
    const known = CLRS_STANDARD_LIBRARY[name];

    return known == null || known.cost === RECEIVED ? null : known;
}

function definition(
    cost,
    returnType = UNKNOWN,
    symbolicEffect =
        symbolic(Effect.OPAQUE)
) {
    return Object.freeze({
        cost,
        returnType,
        symbolicEffect
    });
}

function symbolic(
    kind,
    options = {}
) {
    return Object.freeze({
        kind,
        argument: 0,
        ...options
    });
}
