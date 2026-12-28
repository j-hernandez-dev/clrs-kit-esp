import { describeCallable } from "../standard-library/CallArguments.js";
import {
    ENTRY_FUNCTION_NAME, isLibraryType, LIBRARY_MODULE_NAMES, LibraryModule, MemoryFunctionName, MemoryTypeName, StandardFunctionName
} from "../standard-library/LibraryNames.js";
import { LanguageError } from "./LanguageError.js";

const STEP_LITERAL_DESCRIPTIONS = Object.freeze({
    string: "una cadena",
    boolean: "un valor lógico",
    null: "nulo",
    array: "un arreglo"
});

/**
 * Error producido por las reglas semánticas del lenguaje CLRS.
 */
export class SemanticError extends LanguageError {

    constructor(
        message,
        node = null,
        options = {}
    ) {
        const code =
            options.code ??
            "CLRS_SEMANTIC_ANALYSIS_ERROR";
        const location =
            options.location ??
            node?.location ??
            null;
        const nodeType =
            options.nodeType ??
            node?.type ??
            null;

        super(
            message,
            "SemanticError",
            location,
            {
                ...options,
                phase: "semantic",
                code,
                diagnostics:
                    options.diagnostics ??
                    [{
                        code,
                        message,
                        nodeType,
                        location
                    }]
            }
        );

        this.nodeType = nodeType;
    }

    toJSON() {
        return {
            ...super.toJSON(),
            nodeType: this.nodeType
        };
    }

    static astRequired() {
        return new SemanticError(
            "Semantic analysis requires an AST.",
            null,
            {
                code:
                    "CLRS_SEMANTIC_AST_REQUIRED",
                audience: "developer",
                publicMessage:
                    "Ocurrió un error interno durante el análisis semántico."
            }
        );
    }

    static programRequired(node) {
        return new SemanticError(
            "Semantic analysis requires a Program root node.",
            node,
            {
                code:
                    "CLRS_SEMANTIC_PROGRAM_REQUIRED",
                audience: "developer",
                publicMessage:
                    "Ocurrió un error interno durante el análisis semántico."
            }
        );
    }

    /** `structure`: la que tiene el campo que se usa, si se escribió `nombre.campo`. */
    static undefinedIdentifier(node, { structure } = {}) {
        const identifier =
            node?.name ??
            "<desconocido>";
        const error = new SemanticError(
            structure === undefined
                ? `El identificador «${identifier}» no está definido.`
                : `«${identifier}» no existe todavía. Antes de usar sus campos hay que reservarlo, ` +
                    `como en «${identifier} = ${MemoryFunctionName.RESERVE}(${structure})».`,
            node,
            {
                code:
                    "CLRS_UNDEFINED_IDENTIFIER"
            }
        );

        error.diagnostics[0].identifier =
            identifier;

        return error;
    }

    /**
     * `nombre[índice] = valor` sobre un nombre que no existe: guardar en una
     * posición no crea el arreglo.
     */
    static arrayNotInitialized(node) {
        const error = new SemanticError(
            `El arreglo «${node.name}» no existe todavía. Créalo antes de usar sus posiciones con «${node.name} = []».`,
            node,
            {
                code:
                    "CLRS_ARRAY_NOT_INITIALIZED"
            }
        );

        error.diagnostics[0].identifier =
            node.name;
        error.diagnostics[0].data = {
            kind: "array-not-initialized",
            identifier: node.name
        };

        return error;
    }

    /**
     * Un uso de `nombre[índice]` que fallaría siempre; ver `checkIndexing`.
     *
     * @param {any} node el acceso, o su índice
     * @param {string} message
     * @param {{ reason: "target"|"index", identifier: string }} details
     */
    static invalidIndexing(node, message, { reason, identifier }) {
        const error = new SemanticError(
            message,
            node,
            {
                code:
                    "CLRS_INVALID_INDEXING"
            }
        );

        error.diagnostics[0].identifier =
            identifier;
        error.diagnostics[0].data = {
            kind: "indexing",
            reason,
            identifier
        };

        return error;
    }

    /**
     * Uso de una función de una biblioteca que el archivo no incluye.
     *
     * @param {any} node identificador de la función
     * @param {string} library
     */
    static libraryNotIncluded(node, library) {
        const isType = isLibraryType(node.name);
        const error = new SemanticError(
            `${isType ? "El tipo" : "La función"} «${node.name}» es de «${library}». Para ${isType ? "usarlo" : "usarla"}, agrega «incluir "${library}"» al inicio del archivo.`,
            node,
            {
                code:
                    "CLRS_LIBRARY_NOT_INCLUDED"
            }
        );

        error.diagnostics[0].identifier =
            node.name;
        error.diagnostics[0].data = {
            kind: "missing-library",
            identifier: node.name,
            library
        };

        return error;
    }

    /** Una función pide un tipo y recibe otra cosa, o nada. */
    static typeExpected(node, functionName) {
        return new SemanticError(
            `«${functionName}» necesita un tipo en su primer argumento, como en «${functionName}(${MemoryTypeName.INTEGER_32}` +
            `${functionName === MemoryFunctionName.ALIGNMENT ? "" : ", 10"})».`,
            node,
            {
                code:
                    "CLRS_TYPE_EXPECTED"
            }
        );
    }

    /** `*x` de algo que nunca es un puntero. `isPower`: va detrás de otro `*`, como en `2 ** 3`. */
    static pointerExpected(node, operand, kinds, { isPower = false } = {}) {
        const hint = isPower
            ? " Una potencia se escribe con «^»."
            : kinds === "un arreglo" ? ` El primer elemento de un arreglo es «${operand}[0]».` : "";

        return new SemanticError(
            `«*» necesita un puntero, y «${operand}» es ${kinds}.${hint}`,
            node,
            {
                code:
                    "CLRS_POINTER_EXPECTED"
            }
        );
    }

    /** `*x` en un archivo que no ve la biblioteca de memoria. */
    static pointerNotIncluded(node, text, { isPower = false } = {}) {
        return missingMemoryLibrary(node, "*",
            `«${text}» accede a donde apunta un puntero, y es de «${LibraryModule.MEMORY}». Para usarlo`,
            isPower ? " Si querías una potencia, se escribe con «^»." : "");
    }

    /** `Direccion` de algo que no es una posición. `name`: la variable que recibió, si es una. */
    static placeExpected(node, name) {
        return new SemanticError(
            name == null
                ? `«${MemoryFunctionName.ADDRESS}» necesita una posición de un bloque, como en «${MemoryFunctionName.ADDRESS}(datos[0])».`
                : `«${name}» es una variable, y las variables no están en esta memoria. ` +
                    `La dirección de un elemento es «${MemoryFunctionName.ADDRESS}(${name}[0])».`,
            node,
            {
                code:
                    "CLRS_PLACE_EXPECTED"
            }
        );
    }

    /** `Transferir` de algo que no puede ser dueño. `functionName`: la función cuyo resultado recibió, si es uno. */
    static ownerExpected(node, functionName) {
        return new SemanticError(
            functionName == null
                ? `«${MemoryFunctionName.TRANSFER}» necesita la variable, el campo o la posición que tiene el bloque, ` +
                    `como en «${MemoryFunctionName.TRANSFER}(datos)».`
                : `Lo que devuelve «${functionName}» todavía no tiene dueño: se guarda o se pasa sin «${MemoryFunctionName.TRANSFER}».`,
            node,
            {
                code:
                    "CLRS_OWNER_EXPECTED"
            }
        );
    }

    /** `Transferir(x)` de algo que nunca es un puntero. */
    static valueNotOwned(node, text, kinds) {
        return new SemanticError(
            `«${text}» es ${kinds} y no tiene ningún bloque que transferir.`,
            node,
            {
                code:
                    "CLRS_OWNER_EXPECTED"
            }
        );
    }

    /** `Prestar(x)` o `Compartir(x)` de algo que nunca es un puntero. */
    static valueNotLent(node, text, kinds, { isSharing = false } = {}) {
        return new SemanticError(
            `«${text}» es ${kinds}, y sólo ${isSharing ? "se comparten los bloques" : "se prestan los bloques con propiedad"}` +
            `${isSharing ? ` de «${MemoryFunctionName.RESERVE_SHARED}»` : ""}.`,
            node,
            {
                code:
                    "CLRS_OWNER_EXPECTED"
            }
        );
    }

    /** Un tipo o una estructura donde sólo cabe un valor. */
    static typeMisused(node, { isStructure = false } = {}) {
        return new SemanticError(
            isStructure
                ? `«${node.name}» es una estructura, no un valor. Para tener una se reserva, ` +
                    `como en «${variableFor(node.name)} = ${MemoryFunctionName.RESERVE}(${node.name})».`
                : `«${node.name}» es un tipo, no un valor. Sólo se escribe donde una función lo pide, ` +
                    `como en «${MemoryFunctionName.RESERVE}(${node.name}, 10)».`,
            node,
            {
                code:
                    "CLRS_TYPE_MISUSED"
            }
        );
    }

    /** Una estructura en un archivo que no ve la biblioteca de memoria. */
    static structureNotIncluded(node) {
        return missingMemoryLibrary(node, node.name,
            `Las estructuras son de «${LibraryModule.MEMORY}». Para declarar «${node.name}»`);
    }

    /** `nodo.campo` en un archivo que no ve la biblioteca de memoria. */
    static fieldNotIncluded(node, text) {
        return missingMemoryLibrary(node, ".",
            `«${text}» es el campo de una estructura, y es de «${LibraryModule.MEMORY}». Para usarlo`);
    }

    /** `nodo.Metodo()`, igual. */
    static methodCallNotIncluded(node, text) {
        return missingMemoryLibrary(node, ".",
            `«${text}» llama a un método de una estructura, y es de «${LibraryModule.MEMORY}». Para usarlo`);
    }

    /** `Reservar(Nodo)` sin que exista `Nodo`. */
    static undefinedStructure(node, similar = null) {
        return withSimilarName(similar, structureError(node, "CLRS_UNDEFINED_STRUCTURE",
            `No hay ningún tipo ni ninguna estructura «${node.name}».` + suggestion(similar)));
    }

    /**
     * @param {any} node identificador de la segunda declaración
     * @param {{ name: string, line: number }|null} [previous]
     * la primera, cuando está en otro archivo del programa
     */
    static duplicateStructure(node, previous = null) {
        return structureError(node, "CLRS_DUPLICATE_STRUCTURE", previous == null
            ? `La estructura «${node.name}» ya fue declarada.`
            : `La estructura «${node.name}» ya fue declarada en ${previous.name}, línea ${previous.line}.`);
    }

    /** Una estructura con el nombre de una función o un tipo de biblioteca. */
    static structureNameTaken(node, library) {
        return structureError(node, "CLRS_STRUCTURE_NAME",
            `«${node.name}» ya es ${isLibraryType(node.name) ? "un tipo" : "una función"} de «${library}». ` +
            "La estructura necesita otro nombre.");
    }

    /** Una función, una variable o un parámetro con el nombre de una estructura. */
    static nameIsStructure(node, kind) {
        const example = variableFor(node.name);

        return structureError(node, "CLRS_STRUCTURE_NAME",
            `«${node.name}» es una estructura. ${NAMED_KINDS[kind]} necesita otro nombre` +
            (kind === "function" || example === node.name ? "." : `, como «${example}».`));
    }

    static duplicateField(node, structure) {
        return structureError(node, "CLRS_DUPLICATE_FIELD",
            `El campo «${node.name}» está repetido en la estructura «${structure}».`);
    }

    /** El tipo de un campo no es ninguno de los de la biblioteca. */
    static fieldTypeExpected(node, field, { isStructure = false, similar } = {}) {
        return structureError(node, "CLRS_FIELD_TYPE", isStructure
            ? `Un campo no puede ser otra estructura. Para enlazarla se guarda un puntero a ella: «${field}: ${MemoryTypeName.POINTER}».`
            : `«${node.name}» no es un tipo.` + (similar === undefined
                ? ` Los que hay son ${listNames(Object.values(MemoryTypeName))}.`
                : suggestion(similar)));
    }

    /** `structure`: la única donde podría estar, o null si vale cualquiera. */
    static unknownField(node, similar = null, structure = null) {
        return withSimilarName(similar, structureError(node, "CLRS_UNKNOWN_FIELD",
            `${structure === null ? "Ninguna estructura" : `La estructura «${structure}» no`} tiene el campo «${node.name}».` +
            suggestion(similar)));
    }

    /** Un campo de una estructura que está en un archivo que éste no ve. */
    static hiddenField(node, { name, file }) {
        return structureError(node, "CLRS_UNKNOWN_FIELD",
            `El campo «${node.name}» es de la estructura «${name}» de ${file}, que este archivo no incluye.`);
    }

    /** `Nodo.campo`, con la estructura en lugar de un puntero a una. */
    static structureIsNotPointer(node, field) {
        const example = variableFor(node.name);

        return structureError(node, "CLRS_INVALID_FIELD",
            `«${node.name}» es una estructura, y sus campos se usan a través de un puntero: ` +
            `«${example} = ${MemoryFunctionName.RESERVE}(${node.name})» y después «${example}.${field}».`);
    }

    /** `x.campo` de algo que nunca es un puntero. */
    static fieldOfValue(node, owner, kinds) {
        return structureError(node, "CLRS_INVALID_FIELD",
            `«${owner}» es ${kinds} y no tiene campos: sólo los tiene un puntero a una estructura.`);
    }

    /** `x.campo[0]` de un campo que no es un puntero. */
    static fieldNotIndexable(node, text, kinds) {
        return structureError(node, "CLRS_INVALID_FIELD", `«${text}» es ${kinds} y no tiene posiciones.`);
    }

    /** `A.longitud`, como en el libro. */
    static lengthIsFunction(node, owner) {
        return structureError(node, "CLRS_INVALID_FIELD",
            `La longitud se obtiene con una función: «${StandardFunctionName.LENGTH}(${owner})».`);
    }

    /** `Desplazamiento` de algo que no es un campo de una estructura. */
    static fieldExpected(node) {
        return structureError(node, "CLRS_FIELD_EXPECTED",
            `«${MemoryFunctionName.OFFSET}» necesita una estructura y uno de sus campos, como en «${MemoryFunctionName.OFFSET}(Nodo.clave)».`);
    }

    /** `Persona.F()` con su cuerpo, en un archivo que no ve la biblioteca de memoria. */
    static methodNotIncluded(node) {
        return missingMemoryLibrary(node, node.name,
            `Los métodos son de «${LibraryModule.MEMORY}». Para declarar «${node.name}»`);
    }

    /** `node`: el nombre que va antes del punto. */
    static methodWithoutStructure(node, method, similar) {
        return withSimilarName(similar, structureError(node, "CLRS_UNDEFINED_STRUCTURE",
            `«${method}» sería un método de «${node.name}», pero no hay ninguna estructura que se llame así.` + suggestion(similar)));
    }

    static nestedMethod(node) {
        return structureError(node, "CLRS_INVALID_METHOD",
            `Un método se declara en el nivel principal del archivo: «${node.name}» va sin sangría.`);
    }

    static methodInOtherFile(node, structure, file) {
        return structureError(node, "CLRS_INVALID_METHOD",
            `Los métodos de una estructura van en su mismo archivo, y «${structure}» está en ${file}. ` +
            "Aquí puedes usar una función que reciba un puntero a ella.");
    }

    static methodNameIsField(node, structure) {
        return structureError(node, "CLRS_INVALID_METHOD",
            `«${node.name}» ya es un campo de «${structure}». El método necesita otro nombre.`);
    }

    static duplicateMethod(node) {
        return structureError(node, "CLRS_DUPLICATE_METHOD", `El método «${node.name}» ya fue declarado.`);
    }

    /** `Persona.F(este)` */
    static receiverDeclared(node) {
        return structureError(node, "CLRS_INVALID_RECEIVER",
            "«este» no se escribe entre los parámetros: un método siempre lo tiene.");
    }

    /** `este = p` */
    static receiverAssigned(node) {
        return structureError(node, "CLRS_INVALID_RECEIVER",
            "«este» es la estructura con la que se llamó al método, y no se cambia. Usa otra variable.");
    }

    /** `structure`: alguna que vea el archivo, para el ejemplo. */
    static receiverOutsideMethod(node, structure = "Nodo") {
        return structureError(node, "CLRS_INVALID_RECEIVER",
            `«este» sólo existe dentro de un método, como «${structure}.Mostrar()».`);
    }

    /** `functionName`: la función del programa que se llama igual, si hay una. */
    static unknownMethod(node, { similar = null, call = null } = {}) {
        return withSimilarName(call === null ? similar : null, structureError(node, "CLRS_UNKNOWN_METHOD",
            `Ninguna estructura tiene el método «${node.name}».` +
            (call === null ? suggestion(similar) : ` Hay una función que se llama así: «${call}».`)));
    }

    /** Un método de una estructura que está en un archivo que éste no ve. */
    static hiddenMethod(node, { name, file }) {
        return structureError(node, "CLRS_UNKNOWN_METHOD",
            `El método «${node.name}» es de la estructura «${name}» de ${file}, que este archivo no incluye.`);
    }

    /** `p.edad()` */
    static fieldIsNotMethod(node, owner) {
        return structureError(node, "CLRS_UNKNOWN_METHOD",
            `«${node.name}» es un campo, no un método: se usa sin paréntesis, como «${owner}.${node.name}».`);
    }

    /** `p.Saludar`, sin paréntesis. */
    static methodIsNotValue(node, owner) {
        return structureError(node, "CLRS_METHOD_NOT_CALLED",
            `«${node.name}» es un método, y sólo se puede llamar: «${owner}.${node.name}()». No se guarda ni se pasa a otra función.`);
    }

    /** `Persona.Saludar()` como una llamada. `isStatement`: podría ser una declaración a la que le falta el cuerpo. */
    static methodOfStructure(node, method, { isStatement = false } = {}) {
        return structureError(node, "CLRS_INVALID_METHOD",
            `«${node.name}» es una estructura, y sus métodos se llaman con un puntero a una, como «${variableFor(node.name)}.${method}()».` +
            (isStatement ? " Para declarar uno, sus instrucciones van debajo con sangría." : ""));
    }

    /**
     * `Ver(x)`, si «Ver» es un método.
     *
     * @param {any} node
     * @param {{ structure: string, object: string|null, values: string[] }} call
     * `object`: el puntero con el que se llamaría, si se sabe. `values`: lo que recibiría.
     */
    static methodCalledAsFunction(node, { structure, object, values }) {
        return structureError(node, "CLRS_INVALID_METHOD",
            `«${node.name}» es un método de «${structure}», y se llama con un puntero: ` +
            `«${object ?? variableFor(structure)}.${node.name}(${values.join(", ")})».`);
    }

    /** `x.F()` de algo que nunca es un puntero. */
    static methodOfValue(node, owner, kinds) {
        return structureError(node, "CLRS_INVALID_METHOD",
            `«${owner}» es ${kinds} y no tiene métodos: sólo los tiene un puntero a una estructura.`);
    }

    /**
     * Lectura de una variable antes de su primera asignación en el ámbito
     * donde es visible. `shadowsOuter` indica que una función asigna el
     * nombre de una variable exterior y, por tanto, el nombre es local en ella.
     */
    static usedBeforeAssignment(node, { shadowsOuter = false } = {}) {
        const identifier =
            node?.name ??
            "<desconocido>";
        const message = shadowsOuter
            ? `En esta función, «${identifier}» es una variable local y se usa antes de asignarle un valor. Una función no modifica la variable exterior del mismo nombre.`
            : `La variable «${identifier}» se usa antes de asignarle un valor.`;
        const error = new SemanticError(
            message,
            node,
            {
                code:
                    "CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT"
            }
        );

        error.diagnostics[0].identifier =
            identifier;
        error.diagnostics[0].data = {
            kind: "block-scope",
            identifier,
            shadowsOuter
        };

        return error;
    }

    /**
     * Lectura de una variable fuera del bloque donde se declaró. `loop`
     * indica que sólo existe como variable de control de un ciclo `para`.
     */
    static outOfScope(node, { loop = false } = {}) {
        const identifier =
            node?.name ??
            "<desconocido>";
        const message = loop
            ? `La variable «${identifier}» sólo existe dentro del ciclo «para» que la controla. Para usarla después del ciclo, asígnale un valor antes de él.`
            : `La variable «${identifier}» sólo existe dentro del bloque donde se asignó. Para usarla aquí, asígnale un valor antes de ese bloque.`;
        const error = new SemanticError(
            message,
            node,
            {
                code:
                    "CLRS_VARIABLE_OUT_OF_SCOPE"
            }
        );

        error.diagnostics[0].identifier =
            identifier;
        error.diagnostics[0].data = {
            kind: "block-scope",
            identifier,
            loopVariable: loop
        };

        return error;
    }

    /**
     * Paso literal de un ciclo `para` que no es un número mayor que cero.
     * Como en CLRS (`by`), el paso es una magnitud: la dirección la da
     * `hasta` o `bajahasta`.
     *
     * @param {any} node expresión del paso
     * @param {{ value: number, descending: boolean }} details
     */
    static forStepNotPositive(node, { value, descending }) {
        const magnitude = String(Math.abs(value));
        let message =
            "El paso del ciclo «para» debe ser un número mayor que cero.";

        if (value < 0) {
            message += descending
                ? ` «bajahasta» ya indica el recorrido descendente; escribe «paso ${magnitude}».`
                : ` Para recorrer hacia abajo, usa «bajahasta» con «paso ${magnitude}».`;
        } else {
            message +=
                " Con paso 0 la variable del ciclo nunca cambiaría.";
        }

        const error = new SemanticError(
            message,
            node,
            {
                code:
                    "CLRS_FOR_STEP_NOT_POSITIVE"
            }
        );

        error.diagnostics[0].data = {
            kind: "for-step",
            reason: "not-positive",
            value,
            descending
        };

        return error;
    }

    /**
     * Paso literal de un ciclo `para` que no es un número.
     *
     * @param {any} node expresión del paso
     * @param {{ literal: string, descending: boolean }} details
     */
    static forStepNotNumber(node, { literal, descending }) {
        const description =
            STEP_LITERAL_DESCRIPTIONS[literal] ??
            "un valor que no es número";
        const error = new SemanticError(
            `El paso del ciclo «para» debe ser un número mayor que cero, no ${description}.`,
            node,
            {
                code:
                    "CLRS_FOR_STEP_NOT_NUMBER"
            }
        );

        error.diagnostics[0].data = {
            kind: "for-step",
            reason: "not-number",
            literal,
            descending
        };

        return error;
    }

    /**
     * Ruta de `incluir` con una forma no admitida.
     *
     * @param {any} node literal de la ruta
     * @param {{ reason: string, path: string }} details
     */
    static invalidIncludePath(node, { reason, path }) {
        const messages = {
            empty:
                "La ruta de «incluir» está vacía; escribe la ruta del archivo, por ejemplo «./util.clrs».",
            backslash:
                "La ruta de «incluir» no puede usar «\\»; separa las carpetas con «/».",
            drive:
                "La ruta de «incluir» no puede indicar una unidad como «C:»; usa «./» o «../» desde este archivo, o «/» para la raíz de su unidad.",
            network:
                "La ruta de «incluir» no puede empezar con «//»; solo se incluyen archivos de la unidad de este archivo.",
            prefix:
                `La ruta de «incluir» debe empezar con «./», «../» o «/», por ejemplo «./${path}».`,
            extension:
                "La ruta de «incluir» debe terminar en «.clrs».",
            library:
                `No existe la biblioteca «${path}». Las disponibles son ${listNames(LIBRARY_MODULE_NAMES)}; para incluir un archivo, escribe su ruta desde «./».`
        };
        const error = new SemanticError(
            messages[reason] ??
                "La ruta de «incluir» no es válida.",
            node,
            {
                code:
                    "CLRS_INCLUDE_INVALID_PATH"
            }
        );

        error.diagnostics[0].data = {
            kind: "include-path",
            reason,
            path
        };

        return error;
    }

    /**
     * La misma biblioteca aparece dos veces en una cabecera.
     *
     * @param {any} node literal de la segunda inclusión
     * @param {any} firstNode literal de la primera
     */
    static duplicateLibrary(node, firstNode) {
        const firstLine = firstNode.location?.startLine;
        const error = new SemanticError(
            `La biblioteca «${node.value}» ya se incluyó en la línea ${firstLine} de la cabecera.`,
            node,
            {
                code:
                    "CLRS_INCLUDE_DUPLICATE"
            }
        );

        error.diagnostics[0].data = {
            kind: "include",
            reason: "duplicate",
            path: node.value,
            library: node.value,
            firstLine
        };

        return error;
    }

    static returnOutsideFunction(node) {
        return new SemanticError(
            "La instrucción «retornar» solo puede utilizarse dentro de una función.",
            node,
            {
                code:
                    "CLRS_RETURN_OUTSIDE_FUNCTION"
            }
        );
    }

    /** Una llamada con argumentos de más o de menos. `problem`: ver `explainArguments`. */
    static argumentCount(node, problem) {
        return new SemanticError(problem, node, { code: "CLRS_ARGUMENT_COUNT" });
    }

    /** `x.Ver(1, 2, 3)`, si «Ver» es un método de varias estructuras. */
    static noMethodAccepts(node, callables, received) {
        const names = callables.map(callable => `«${describeCallable(callable)}»`);

        return SemanticError.argumentCount(node,
            `Ningún método «${node.method.name}» ${received === 0 ? "se llama sin argumentos" : `recibe ${received} argumento${received === 1 ? "" : "s"}`}: ` +
            `están ${names.slice(0, -1).join(", ")} y ${names.at(-1)}.`);
    }

    /** `Principal(n)` */
    static entryWithParameters(node) {
        return SemanticError.argumentCount(node,
            `«${ENTRY_FUNCTION_NAME}» no puede tener parámetros: se llama sola al ejecutar el programa, y nadie les daría un valor.`);
    }

    static duplicateParameter(node) {
        const identifier =
            node?.name ??
            "<desconocido>";
        const error = new SemanticError(
            `El parámetro «${identifier}» está repetido en la misma función.`,
            node,
            {
                code:
                    "CLRS_DUPLICATE_PARAMETER"
            }
        );

        error.diagnostics[0].identifier =
            identifier;

        return error;
    }

    /**
     * @param {any} node identificador de la segunda declaración
     * @param {{ name: string, line: number }|null} [previous]
     * la primera, cuando está en otro archivo del programa
     */
    static duplicateFunction(node, previous = null) {
        const identifier =
            node?.name ??
            "<desconocido>";
        const error = new SemanticError(
            previous == null
                ? `La función «${identifier}» ya fue declarada.`
                : `La función «${identifier}» ya fue declarada en ${previous.name}, línea ${previous.line}.`,
            node,
            {
                code:
                    "CLRS_DUPLICATE_FUNCTION"
            }
        );

        error.diagnostics[0].identifier =
            identifier;

        return error;
    }

    /**
     * Dos archivos que no se ven entre sí declaran el mismo nombre global.
     * Se informa en la inclusión que los reúne en un programa.
     *
     * @param {any} node ruta de la inclusión que llega al archivo cargado después
     * @param {{
     *   name: string,
     *   earlier: { unit: string, kind: string, name: string },
     *   later: { unit: string, kind: string, name: string }
     * }} details
     */
    static includeCollision(node, { name, earlier, later }) {
        const describe = kind => kind === "function"
            ? "la función"
            : kind === "structure" ? "la estructura" : "la variable global";
        const other = earlier.kind === later.kind
            ? "la"
            : `${describe(earlier.kind)} «${name}»`;
        const subject = describe(later.kind);
        const error = new SemanticError(
            `${subject.charAt(0).toUpperCase()}${subject.slice(1)} «${name}» de ${later.name} choca con ${other} de ${earlier.name}.`,
            node,
            {
                code:
                    "CLRS_INCLUDE_COLLISION"
            }
        );

        error.diagnostics[0].data = {
            kind: "include-collision",
            name,
            earlier: { sourceId: earlier.unit, kind: earlier.kind },
            later: { sourceId: later.unit, kind: later.kind }
        };

        return error;
    }

    static aggregate(errors) {
        const diagnostics =
            errors.flatMap(error =>
                error.diagnostics?.length > 0
                    ? error.diagnostics
                    : [{
                        code: error.code,
                        message: error.message,
                        location: error.location,
                        nodeType:
                            error.nodeType ??
                            null
                    }]
            );

        return new SemanticError(
            `Se encontraron ${diagnostics.length} errores semánticos.`,
            null,
            {
                code:
                    "CLRS_SEMANTIC_ANALYSIS_ERROR",
                location:
                    diagnostics[0]?.location ??
                    null,
                nodeType:
                    diagnostics[0]?.nodeType ??
                    null,
                diagnostics
            }
        );
    }
}

const NAMED_KINDS = Object.freeze({ function: "La función", variable: "La variable", parameter: "El parámetro" });

function structureError(node, code, message) {
    return new SemanticError(message, node, { code });
}

/** Lo que propone «¿Quisiste escribir…?» también se puede cambiar con una corrección. */
function withSimilarName(similar, error) {
    if (similar !== null) { error.diagnostics[0].data = { kind: "similar-name", similar }; }

    return error;
}

/** Falta incluir la biblioteca de memoria; `purpose` dice para qué. */
function missingMemoryLibrary(node, identifier, purpose, hint = "") {
    const library = LibraryModule.MEMORY;
    const error = new SemanticError(
        `${purpose}, agrega «incluir "${library}"» al inicio del archivo.${hint}`,
        node,
        {
            code:
                "CLRS_LIBRARY_NOT_INCLUDED"
        }
    );

    error.diagnostics[0].data = { kind: "missing-library", identifier, library };

    return error;
}

function suggestion(similar) {
    return similar === null ? "" : ` ¿Quisiste escribir «${similar}»?`;
}

/** Un buen nombre de variable para una estructura: `nodo` para `Nodo`. */
function variableFor(structure) {
    return structure[0].toLowerCase() + structure.slice(1);
}

/** «a», «b» y «c». */
function listNames(names) {
    const quoted = names.map(name => `«${name}»`);

    return `${quoted.slice(0, -1).join(", ")} y ${quoted.at(-1)}`;
}
