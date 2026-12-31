import { TestingFunctionName as T } from "../LibraryNames.js";
import { StandardLibraryReturnType } from "../StandardLibraryCatalog.js";

const { VOID, NEVER, STRING, ARRAY } = StandardLibraryReturnType;

/**
 * Qué devuelve cada función de `clrs.lib.tst`. No declaran costo, porque comprueban un programa y no forman parte de su algoritmo.
 */
export const TESTING_FUNCTIONS = Object.freeze({
    [T.ASSERT_EQUAL]: { returnType: VOID },
    [T.ASSERT_NOT_EQUAL]: { returnType: VOID },
    [T.ASSERT_TRUE]: { returnType: VOID },
    [T.ASSERT_FALSE]: { returnType: VOID },
    [T.ASSERT_CLOSE]: { returnType: VOID },
    [T.ASSERT_CONTAINS]: { returnType: VOID },
    [T.ASSERT_ERROR]: { returnType: STRING },
    [T.FAIL_TEST]: { returnType: NEVER },
    [T.SKIP_TEST]: { returnType: NEVER },
    [T.SET_INPUT]: { returnType: VOID },
    [T.GET_OUTPUT]: { returnType: ARRAY }
});
