import { RECEIVER_NAME } from "../../ast/declarations/MethodHeaderNode.js";
import { Identifier } from "../../lexer/tokens/Index.js";
import { JAVASCRIPT_GLOBAL_SYMBOLS } from "../../semantic/StandardSymbols.js";
import {
    GuiFunctionName as G,
    isLibraryType,
    LIBRARY_MODULE_NAMES,
    MemoryFunctionName as M,
    TestingFunctionName as T,
    isLibraryModule,
    libraryModuleOf
} from "../../standard-library/LibraryNames.js";
import {
    CLRS_STANDARD_LIBRARY_HELP,
    getStandardLibraryHelp,
    LIBRARY_MODULE_HELP
} from "../../standard-library/StandardLibraryHelpCatalog.js";
import { MEMORY_TYPE_HELP, MEMORY_TYPE_SIZES, TypeArgument } from "../../standard-library/memory/MemoryCatalog.js";
import { getStandardLibraryContract } from "../../standard-library/StandardLibraryContracts.js";
import { SourceText } from "../CommentLines.js";
import { scanIncludeHeader } from "../linking/IncludeHeader.js";
import { createIncludeAddition } from "../linking/IncludeHeaderEdits.js";
import { createStructureType } from "../StructureType.js";
import { DocumentReader } from "./DocumentReader.js";
import { LANGUAGE_WORDS } from "./LanguageWords.js";
import { describeLibrary, describeLibraryFunction, describeLibraryOrigin, describeReturnType } from "./LibraryHelpText.js";
import { NameKind } from "./SourceReading.js";

export const LanguageCompletionKind = Object.freeze({
    ...NameKind,
    KEYWORD: "keyword",
    TYPE: "type"
});

/** Orden de las sugerencias: primero lo más cercano al cursor. */
const Priority = Object.freeze({ LOCAL: 0, OUTER: 1, LIBRARY: 2, WORD: 3, MISSING_LIBRARY: 4 });

/** Qué argumento de una función de biblioteca es otra función, que se nombra sin paréntesis. */
const FUNCTION_PARAMETERS = new Map([
    [G.CONNECT, 2],
    [T.ASSERT_ERROR, 0]
]);
const NO_COMPLETIONS = Object.freeze([]);
const WORD_COMPLETIONS = [...LANGUAGE_WORDS].map(([label, documentation]) => Object.freeze({
    label, documentation, detail: "palabra del lenguaje", kind: LanguageCompletionKind.KEYWORD,
    parameters: Object.freeze([]), priority: Priority.WORD
}));

/**
 * Sugerencias, ayudas e indicaciones del editor, sin depender de él.
 *
 * Todas salen de la misma lectura del documento (`SourceReading`), que responde
 * igual mientras tiene errores. Con `sourceResolver` conoce también lo que recibe
 * de sus archivos incluidos cuando no se pueden enlazar.
 *
 * Las peticiones llevan `sourceCode`, su análisis (`snapshot`) y, según el caso,
 * `position` o `range`, con líneas y columnas desde 1.
 */
export class LanguageIntelligenceService {

    constructor({ sourceResolver = null, reader = new DocumentReader(sourceResolver) } = {}) {
        this.reader = reader;
    }

    getCompletions({ sourceCode, snapshot, position }) {
        const { reading, libraries } = this.reader.read({ sourceCode, snapshot });

        if (reading.isText(position)) {
            return NO_COMPLETIONS;
        }

        const members = reading.membersAt(position);
        const current = reading.wordAt(position);

        if (members !== null) {
            const completions = sortCompletions([
                ...describeMemberCompletions(members.likely, Priority.LOCAL),
                ...describeMemberCompletions(members.others, Priority.OUTER)
            ]);

            // La llamada ya tiene sus paréntesis: sólo cambia el nombre.
            return current != null && reading.hasArguments(current) ? completions.map(insertedAsReference) : completions;
        }

        // Una estructura sólo se escribe donde cabe un tipo.
        const names = reading.visibleAt(position)
            .filter(({ name }) => name.kind !== NameKind.STRUCTURE)
            .map(({ name, local }) => describeNameCompletion(name, local ? Priority.LOCAL : Priority.OUTER));

        if (expectsFunction(reading, position)) {
            return sortCompletions(names
                .filter(({ kind }) => kind === LanguageCompletionKind.FUNCTION)
                .map(insertedAsReference));
        }

        const includeEdits = planLibraryIncludes(sourceCode, position, libraries);
        const libraryTypes = Object.keys(MEMORY_TYPE_HELP).map(name => describeTypeCompletion(name, includeEdits));
        const structures = reading.structures.map(name => describeNameCompletion(name, Priority.LOCAL));

        if (reading.expectsFieldType(position)) {
            return sortCompletions(libraryTypes);
        }

        if (expectsFieldOfStructure(reading, position)) {
            return sortCompletions(structures);
        }

        const types = typeArgumentAt(reading, position) == null ? [] : [...libraryTypes, ...structures];

        if (typeArgumentAt(reading, position) === TypeArgument.REQUIRED) {
            return sortCompletions(types);
        }

        const completions = new Map();

        // Un nombre del programa oculta el de la biblioteca.
        for (const completion of [
            ...names,
            ...types,
            ...Object.values(CLRS_STANDARD_LIBRARY_HELP).map(help => describeLibraryCompletion(help, includeEdits)),
            ...WORD_COMPLETIONS
        ]) {
            if (!completions.has(completion.label)) {
                completions.set(completion.label, completion);
            }
        }

        // La llamada ya tiene sus paréntesis: sólo cambia el nombre.
        return sortCompletions(current != null && reading.hasArguments(current)
            ? [...completions.values()].map(insertedAsReference)
            : [...completions.values()]);
    }

    getHover({ sourceCode, snapshot, position }) {
        const { reading, libraries } = this.reader.read({ sourceCode, snapshot });
        const word = reading.wordAt(position);

        if (word == null) {
            return describeIncludedLibrary(sourceCode, position);
        }

        const hover = (signature, documentation) => Object.freeze({
            signature, documentation, location: locationOf(word)
        });

        if (word.tokenType === Identifier && reading.isMemberName(word)) {
            const members = reading.membersFor(word);

            return members.length === 0 ? null
                : hover(describeMemberSignature(members), `${describeMembers(members)}\n\n${describeOrigin(members)}`);
        }

        const name = word.tokenType === Identifier ? reading.find(word) : null;

        if (name?.kind === NameKind.STRUCTURE) {
            return hover(describeStructureSignature(name), `${describeName(name)} ${describePlace(name)}\n\nEn C: \`struct ${name.name}\`.`);
        }

        if (name != null) {
            return hover(name.kind === NameKind.FUNCTION ? signatureOf(name)
                : name.isReceiver ? name.name : `${KIND_LABELS[name.kind]} ${name.label ?? name.name}`,
                `${describeName(name)} ${describePlace(name)}`);
        }

        const help = getStandardLibraryHelp(word.image);

        if (help != null) {
            return hover(help.signature, describeLibraryOrigin(help, libraries.has(libraryModuleOf(help.name))));
        }

        if (isLibraryType(word.image)) {
            return hover(`tipo ${word.image}`,
                `${MEMORY_TYPE_HELP[word.image]}\n\n${describeLibrary(word.image, libraries.has(libraryModuleOf(word.image)))}`);
        }

        if (LANGUAGE_WORDS.has(word.image)) {
            return hover(word.image, LANGUAGE_WORDS.get(word.image));
        }

        return JAVASCRIPT_GLOBAL_SYMBOLS.includes(word.image)
            ? hover(word.image, "Identificador proporcionado por el entorno de ejecución.")
            : null;
    }

    getSignatureHelp({ sourceCode, snapshot, position }) {
        const { reading } = this.reader.read({ sourceCode, snapshot });
        const call = reading.callAt(position);
        const signature = call == null ? null : findSignature(reading, call.callee);

        return signature == null ? null : Object.freeze({
            name: call.callee.image,
            label: signature.label,
            documentation: signature.documentation,
            parameters: Object.freeze(signature.parameters.map((label, index) => Object.freeze({
                label,
                documentation: signature.parameterDocumentation?.[index] ?? `Parámetro «${label}».`
            }))),
            activeParameter: call.position
        });
    }

    /** El nombre de cada parámetro, junto a su argumento. */
    getInlayHints({ sourceCode, snapshot, range = null }) {
        const { reading } = this.reader.read({ sourceCode, snapshot });
        const hints = [];

        for (const { callee, arguments: values } of reading.calls) {
            const parameters = findSignature(reading, callee)?.parameters ?? [];

            values.slice(0, parameters.length).forEach((value, index) => {
                const position = { line: value.startLine, column: value.startColumn };
                const parameterName = parameters[index].replaceAll("[]", "").replace(/^\.\.\./u, "").trim();

                if (parameterName !== "" && isWithin(range, position)) {
                    hints.push(Object.freeze({
                        position: Object.freeze(position),
                        label: `${parameterName}:`,
                        parameterName,
                        functionName: callee.image
                    }));
                }
            });
        }

        return Object.freeze(hints);
    }
}

const COMPLETION_DETAILS = Object.freeze({
    [NameKind.PARAMETER]: "parámetro",
    [NameKind.VARIABLE]: "variable implícita",
    [NameKind.STRUCTURE]: "estructura"
});
const KIND_LABELS = Object.freeze({
    [NameKind.PARAMETER]: "parámetro",
    [NameKind.VARIABLE]: "variable"
});

function describePlace({ file, token }) {
    return `Definición: ${file == null ? "" : `${file}, `}línea ${token.startLine}.`;
}

function describeName({ kind, owner, file, fields, isReceiver = false }) {
    switch (kind) {
        case NameKind.STRUCTURE: {
            const bytes = measureStructure(fields);

            return `Estructura${file == null ? "" : ` declarada en ${file}`}.` +
                (bytes === null ? "" : ` Cada una ocupa ${bytes} ${bytes === 1 ? "byte" : "bytes"}.`);
        }
        case NameKind.FUNCTION:
            return file == null ? "Función declarada en este documento." : `Función declarada en ${file}.`;
        case NameKind.METHOD:
            return `Método de ${owner.name}${owner.file == null ? "" : `, declarado en ${owner.file}`}.`;
        case NameKind.PARAMETER:
            return isReceiver ? `La estructura con la que se llamó a este método de ${owner.owner?.name}.` : `Parámetro de ${owner.name}.`;
        default:
            return "Variable declarada mediante su primera asignación; existe hasta el final de su bloque.";
    }
}

/** Los bytes que ocupa una estructura, o null si algún campo no tiene todavía un tipo. */
function measureStructure(fields) {
    const types = fields.map(({ name, valueType }) => [name, { size: MEMORY_TYPE_SIZES[valueType], alignment: MEMORY_TYPE_SIZES[valueType] }]);

    return types.length > 0 && types.every(([, { size }]) => size !== undefined)
        ? createStructureType("", types).size
        : null;
}

/** La estructura entera, como se declara, sin sus métodos. */
function describeStructureSignature({ name, fields }) {
    return [name, ...fields.map(field => `    ${describeField(field)}`)].join("\n");
}

function describeField({ name, valueType }) {
    return valueType === "" ? name : `${name}: ${valueType}`;
}

/** Un campo con su tipo, o un método con sus parámetros. */
const describeMember = member => member.kind === NameKind.METHOD ? signatureOf(member) : describeField(member);

/** Los que tienen el mismo nombre pueden ser de varias estructuras, y distintos en cada una. */
function describeMemberSignature(members) {
    const signatures = new Set(members.map(describeMember));
    const [first] = members;

    return signatures.size > 1 ? first.name
        : first.kind === NameKind.METHOD && members.length === 1 ? `${first.owner.name}.${signatureOf(first)}` : [...signatures][0];
}

function describeMembers(members) {
    const kind = members[0].kind === NameKind.METHOD ? "Método" : "Campo";
    const describe = member => `${member.owner.name}. ${describePlace({ ...member, file: member.owner.file })}`;

    return members.length === 1
        ? `${kind} de ${describe(members[0])}`
        : `${kind} de ${members.length} estructuras:\n\n${members.map(member =>
            `- \`${describeMember(member)}\` de ${describe(member)}`).join("\n")}`;
}

/** Cómo se escribe en el lenguaje de donde viene. */
function describeOrigin([first]) {
    return first.kind === NameKind.METHOD
        ? `En Go: \`func (${RECEIVER_NAME} *${first.owner.name}) ${signatureOf(first)}\`.`
        : `En C: \`x->${first.name}\`.`;
}

/** Un mismo nombre puede ser el campo, o el método, de varias estructuras. */
function describeMemberCompletions(all, priority) {
    const names = new Map();

    for (const member of all) {
        const key = `${member.kind}:${member.name}`;

        names.set(key, [...names.get(key) ?? [], member]);
    }

    return [...names.values()].map(members => {
        const [first] = members;
        const owners = [...new Set(members.map(({ owner }) => owner.name))].join(", ");
        const isMethod = first.kind === NameKind.METHOD;

        return Object.freeze({
            label: first.name,
            kind: first.kind,
            detail: isMethod ? `${describeMemberSignature(members)} — método de ${owners}` : `campo de ${owners}`,
            documentation: describeMembers(members),
            parameters: Object.freeze([...commonParameters(members)]),
            priority
        });
    });
}

/** Los parámetros que tienen en el mismo sitio todos los métodos con un nombre: cuál es se sabe al ejecutar. */
function commonParameters([first, ...others]) {
    const end = first.parameters.findIndex((parameter, index) => others.some(({ parameters }) => parameters[index] !== parameter));

    return end === -1 ? first.parameters : first.parameters.slice(0, end);
}

function signatureOf({ name, parameters }) {
    return `${name}(${parameters.join(", ")})`;
}

/** La firma de la función que nombra una llamada: la del programa o la de una biblioteca. */
function findSignature(reading, callee) {
    if (reading.isMemberName(callee)) {
        const methods = reading.membersFor(callee);
        const parameters = methods.length === 0 ? [] : commonParameters(methods);

        return methods.length === 0 ? null : {
            label: signatureOf({ name: callee.image, parameters }), parameters, documentation: describeMembers(methods)
        };
    }

    const name = reading.find(callee);

    if (name != null) {
        return name.kind === NameKind.FUNCTION
            ? { label: signatureOf(name), parameters: name.parameters, documentation: describeName(name) }
            : null;
    }

    const help = getStandardLibraryHelp(callee.image);

    return help == null ? null : {
        label: help.signature,
        parameters: help.parameters,
        parameterDocumentation: help.parameterDocumentation,
        documentation: describeLibraryFunction(help)
    };
}

/** El argumento que se escribe es una función que se nombra sin llamarla. */
function expectsFunction(reading, position) {
    const call = reading.callAt(position);

    return call != null && FUNCTION_PARAMETERS.get(call.callee.image) === call.position && isLibraryCall(reading, call);
}

/** `Desplazamiento(Nodo.campo)`: antes del punto sólo cabe una estructura. */
function expectsFieldOfStructure(reading, position) {
    const call = reading.callAt(position);

    return call?.callee.image === M.OFFSET && isLibraryCall(reading, call);
}

/** Si no llama a una función del programa con ese nombre, ni a un método. */
function isLibraryCall(reading, { callee }) {
    return !reading.isMemberName(callee) && reading.find(callee) == null;
}

/** Si el argumento que se escribe debe o puede ser un tipo: ver `TypeArgument`. */
function typeArgumentAt(reading, position) {
    const call = reading.callAt(position);

    return call != null && call.position === 0 && isLibraryCall(reading, call)
        ? getStandardLibraryContract(call.callee.image)?.parameters?.[0]?.type ?? null
        : null;
}

function describeTypeCompletion(name, includeEdits) {
    const library = libraryModuleOf(name);
    const includeEdit = includeEdits.get(library);

    return Object.freeze({
        label: name,
        kind: LanguageCompletionKind.TYPE,
        detail: "tipo",
        documentation: MEMORY_TYPE_HELP[name],
        parameters: Object.freeze([]),
        priority: Priority.LOCAL,
        library,
        ...(includeEdit == null ? {} : { includeEdit })
    });
}

function insertedAsReference(completion) {
    return completion.kind === LanguageCompletionKind.FUNCTION || completion.kind === LanguageCompletionKind.METHOD
        ? Object.freeze({ ...completion, insertAsReference: true })
        : completion;
}

function describeNameCompletion(name, priority) {
    return Object.freeze({
        label: name.name,
        kind: name.kind,
        detail: name.kind === NameKind.FUNCTION ? signatureOf(name) : COMPLETION_DETAILS[name.kind],
        documentation: describeName(name),
        parameters: Object.freeze([...name.parameters]),
        priority
    });
}

/**
 * Una función de una biblioteca sin incluir también se ofrece, después de las
 * disponibles: `includeEdit` agrega la línea que le falta al documento.
 */
function describeLibraryCompletion(help, includeEdits) {
    const library = libraryModuleOf(help.name);
    const includeEdit = includeEdits.get(library);

    return Object.freeze({
        label: help.name,
        kind: LanguageCompletionKind.FUNCTION,
        detail: `${help.signature} → ${describeReturnType(help)}`,
        documentation: includeEdit == null
            ? describeLibraryOrigin(help, true)
            : `Agrega \`incluir "${library}"\` al inicio del archivo.\n\n${describeLibraryFunction(help)}`,
        parameters: help.parameters,
        priority: includeEdit == null ? Priority.LIBRARY : Priority.MISSING_LIBRARY,
        library,
        ...(includeEdit == null ? {} : { includeEdit })
    });
}

function sortCompletions(completions) {
    return Object.freeze(completions.sort((left, right) =>
        left.priority - right.priority || left.label.localeCompare(right.label)));
}

/**
 * Las ediciones que incluyen cada biblioteca que el documento no ve. La
 * cabecera va antes de lo que se está escribiendo, aunque todavía no haya
 * nada escrito en esa posición.
 */
function planLibraryIncludes(sourceCode, position, libraries) {
    const offset = new SourceText(sourceCode).offsetAt(position);
    const include = createIncludeAddition(sourceCode.slice(0, offset) + "x" + sourceCode.slice(offset));

    return new Map(LIBRARY_MODULE_NAMES
        .filter(library => !libraries.has(library))
        .map(library => [library, Object.freeze(include(library))]));
}

/** Ayuda de la biblioteca que nombra la ruta de una línea `incluir`. */
function describeIncludedLibrary(sourceCode, position) {
    const text = new SourceText(sourceCode);
    const offset = text.offsetAt(position);
    const include = scanIncludeHeader(sourceCode).find(({ path, startOffset, endOffset }) =>
        isLibraryModule(path) && offset >= startOffset && offset < endOffset);

    return include == null ? null : Object.freeze({
        signature: `incluir "${include.path}"`,
        documentation: LIBRARY_MODULE_HELP[include.path],
        location: text.locate(include.startOffset, include.endOffset)
    });
}

function locationOf({ startLine, startColumn, endLine, endColumn }) {
    return Object.freeze({ startLine, startColumn, endLine, endColumn });
}

function isWithin(range, position) {
    return range?.start == null || range.end == null ||
        (comparePositions(position, range.start) >= 0 && comparePositions(position, range.end) <= 0);
}

function comparePositions(left, right) {
    return left.line - right.line || left.column - right.column;
}
