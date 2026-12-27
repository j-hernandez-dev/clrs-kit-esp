import { StandardFunctionName as S } from "./LibraryNames.js";
export const StandardLibraryCost =
    Object.freeze({
        CONSTANT: "constant",
        LINEAR_N: "linear-n",
        LINEAR_M: "linear-m",
        LINEAR_K: "linear-k",
        N_LOG_N: "n-log-n",
        TWO_N: "two-n"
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
    TWO_N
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
        [S.WRITE_FILE]:
            definition(
                LINEAR_M,
                VOID
            ),
        [S.DELETE_FILE]:
            definition(
                CONSTANT,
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
                    Effect.ROUNDING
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
        [S.MEAN]:
            definition(
                LINEAR_N,
                NUMBER
            ),
        [S.SUM]:
            definition(
                LINEAR_N,
                NUMBER
            ),
        [S.MEDIAN]:
            definition(
                N_LOG_N,
                NUMBER
            ),
        [S.VARIANCE]:
            definition(
                TWO_N,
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
        [S.REPLACE]:
            definition(
                LINEAR_N,
                STRING
            ),
        [S.SPLIT]:
            definition(
                LINEAR_N,
                ARRAY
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

        // Types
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

        // Errors
        [S.THROW_ERROR]:
            definition(
                CONSTANT,
                NEVER
            )
    });

export const CLRS_STANDARD_LIBRARY_NAMES =
    Object.freeze(
        Object.keys(
            CLRS_STANDARD_LIBRARY
        )
    );

export function getStandardLibraryDefinition(
    name
) {
    return (
        CLRS_STANDARD_LIBRARY[name] ??
        null
    );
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
