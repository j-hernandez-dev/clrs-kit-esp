import { Assignment, By, Downto, Else, For, If, To, While } from "../../lexer/tokens/Index.js";
import { SourceText } from "../CommentLines.js";
import { tryParseSource } from "../LanguageFrontend.js";
import { readStatements } from "../intelligence/SourceStatements.js";
import { includeAdditionEdit } from "../linking/IncludeHeaderEdits.js";
import { isLibraryModule } from "../../standard-library/LibraryNames.js";
import { arrayCreationEdit } from "./ArrayCreation.js";
import {
    diagnosticCodeValue, locationOf, requestedDiagnostics, requireSourceCode, withoutRepeatedPlans
} from "./CorrectionPlans.js";

const CONDITIONAL_WORDS = new Set([Else, If, While]);

/**
 * Planifica las correcciones que no requieren adivinar la intención del usuario. Si hay
 * varias formas de corregir algo, son varios planes, y ninguno es el preferido.
 * No depende de VS Code y nunca modifica el documento.
 *
 * Una edición reemplaza la ubicación `location` o, si inserta texto, el rango
 * de desplazamientos `startOffset`–`endOffset`.
 */
export class CLRSCorrectionPlanner {

    constructor(options = {}) {
        this.tryParseSource = options.tryParseSource ?? tryParseSource;
    }

    /** @param {{ sourceCode: string, diagnostics?: object[], diagnostic?: object }} request */
    planInequivocalCorrections(request = {}) {
        const sourceCode = requireSourceCode(request.sourceCode);

        return withoutRepeatedPlans(requestedDiagnostics(request)
            .filter(({ location }) => Number.isFinite(location?.startLine))
            .flatMap(diagnostic =>
                planMissingLibrary(diagnostic, sourceCode) ??
                planMissingArray(diagnostic, sourceCode) ??
                planSimilarName(diagnostic) ??
                planOwnershipChoices(diagnostic) ??
                planStoredResult(diagnostic, sourceCode) ??
                this.#planPositiveStep(diagnostic, sourceCode) ??
                this.#planEquality(diagnostic, sourceCode) ?? []));
    }

    /** `si a = 3` → `si a == 3`, en todas las comparaciones de esa condición. */
    #planEquality(diagnostic, sourceCode) {
        if (diagnosticCodeValue(diagnostic.code) !== "CLRS_PARSER_ERROR" || diagnostic.phase !== "parser") {
            return null;
        }

        const header = statementAt(sourceCode, diagnostic.location);

        if (!CONDITIONAL_WORDS.has(header?.tokens[0].tokenType)) {
            return null;
        }

        const mistaken = header.tokens.filter(({ tokenType }) => tokenType === Assignment);

        // El error puede ser otro, aunque la condición también tenga un «=».
        return mistaken.some(token => startsAt(token, diagnostic.location))
            ? this.#planIfValid(sourceCode, header, {
                id: "replace-assignment-with-equality",
                title: "Cambiar «=» por «==» en esta condición",
                diagnostic,
                edits: mistaken.map(token => ({ location: locationOf(token), newText: "==" }))
            })
            : null;
    }

    /**
     * `para i = a hasta b paso -k` → `para i = a bajahasta b paso k` y
     * `para i = a bajahasta b paso -k` → `… paso k`. Como en CLRS (`by`), el
     * paso es una magnitud y la dirección la dan hasta o bajahasta. Sólo se
     * propone para un paso literal negativo.
     */
    #planPositiveStep(diagnostic, sourceCode) {
        const { data, location } = diagnostic;

        if (data?.kind !== "for-step" || data.reason !== "not-positive" || !(data.value < 0)) {
            return null;
        }

        const header = statementAt(sourceCode, location);
        const direction = header?.tokens.find(({ tokenType }) => tokenType === To || tokenType === Downto);
        const step = header?.tokens.slice(header.tokens.findIndex(({ tokenType }) => tokenType === By) + 1) ?? [];

        if (header?.tokens[0].tokenType !== For || direction == null || step.length === 0) {
            return null;
        }

        const isAscending = direction.tokenType === To;

        return this.#planIfValid(sourceCode, header, {
            id: isAscending ? "use-descending-step" : "use-positive-step",
            title: isAscending ? "Usar «bajahasta» con el paso positivo" : "Quitar el signo negativo del paso",
            diagnostic,
            edits: [
                ...(isAscending ? [{ location: locationOf(direction), newText: "bajahasta" }] : []),
                { location: spanOf(step[0], step.at(-1)), newText: String(Math.abs(data.value)) }
            ]
        });
    }

    /** Sólo se propone si el encabezado queda bien; el resto del documento puede tener otros errores. */
    #planIfValid(sourceCode, header, plan) {
        const [error] = this.tryParseSource(applyEdits(sourceCode, plan.edits)).errors;

        return error != null && error.location?.startLine <= header.tokens.at(-1).endLine
            ? null
            : describePlan({ ...plan, target: spanOf(plan.edits[0].location, plan.edits.at(-1).location) });
    }
}

/** Agrega a la cabecera la biblioteca de una función sin incluir. */
function planMissingLibrary(diagnostic, sourceCode) {
    const library = diagnostic.data?.library;

    return diagnosticCodeValue(diagnostic.code) !== "CLRS_LIBRARY_NOT_INCLUDED" || !isLibraryModule(library)
        ? null
        : describePlan({
            id: "include-library",
            title: `Agregar «incluir "${library}"»`,
            diagnostic,
            target: diagnostic.location,
            edits: [includeAdditionEdit(sourceCode, library)]
        });
}

/** Crea el arreglo antes de escribir en sus posiciones. */
function planMissingArray(diagnostic, sourceCode) {
    const name = diagnostic.data?.identifier;
    const edit = diagnosticCodeValue(diagnostic.code) !== "CLRS_ARRAY_NOT_INITIALIZED" || typeof name !== "string"
        ? null
        : arrayCreationEdit(sourceCode, name, diagnostic.location);

    return edit == null
        ? null
        : describePlan({
            id: "create-array",
            title: `Crear el arreglo con «${name} = []»`,
            diagnostic,
            target: diagnostic.location,
            edits: [edit]
        });
}

/** El nombre de un campo o de un método que se parece al que se escribió. */
function planSimilarName(diagnostic) {
    const { data, location } = diagnostic;

    return data?.kind !== "similar-name"
        ? null
        : describePlan({
            id: "use-similar-name",
            title: `Cambiar por «${data.similar}»`,
            diagnostic,
            target: location,
            edits: [{ location: locationOf(location), newText: data.similar }]
        });
}

/** `b = a` con un bloque que tiene dueño: cada forma de decir qué pasa con él. */
function planOwnershipChoices(diagnostic) {
    const { data, location } = diagnostic;

    return data?.kind !== "memory-copy"
        ? null
        : data.functions.map(name => describePlan({
            id: `use-${name.toLowerCase()}`,
            title: `Usar «${name}(${data.name})»`,
            diagnostic,
            target: location,
            edits: [{ location: locationOf(location), newText: `${name}(${data.name})` }],
            isPreferred: false
        }));
}

/** `Redimensionar(p, 4)` → `p = Redimensionar(p, 4)` */
function planStoredResult(diagnostic, sourceCode) {
    const { data, location } = diagnostic;

    if (data?.kind !== "memory-unstored") { return null; }

    const offset = new SourceText(sourceCode).offsetAt({ line: location.startLine, column: location.startColumn });

    return describePlan({
        id: "store-result",
        title: `Guardar el resultado en «${data.name}»`,
        diagnostic,
        target: location,
        edits: [{ startOffset: offset, endOffset: offset, newText: `${data.name} = ` }]
    });
}

function statementAt(sourceCode, { startLine }) {
    return readStatements(sourceCode).statements.findLast(({ tokens }) =>
        tokens[0].startLine <= startLine && startLine <= tokens.at(-1).endLine) ?? null;
}

function startsAt(token, { startLine, startColumn }) {
    return token.startLine === startLine && token.startColumn === startColumn;
}

function applyEdits(sourceCode, edits) {
    const text = new SourceText(sourceCode);

    return edits.toReversed().reduce((result, { location, newText }) =>
        result.slice(0, text.offsetAt({ line: location.startLine, column: location.startColumn })) + newText +
        result.slice(text.offsetAt({ line: location.endLine, column: location.endColumn }) + 1), sourceCode);
}

/** Desde el comienzo de un símbolo hasta el final de otro. */
function spanOf(first, last) {
    return locationOf({ ...locationOf(first), endLine: last.endLine, endColumn: last.endColumn });
}

function describePlan({ id, title, diagnostic, target, edits, isPreferred = true }) {
    return Object.freeze({
        id: `${id}:${target.startLine}:${target.startColumn}`,
        correctionId: id,
        title,
        preferred: isPreferred,
        diagnosticCode: diagnosticCodeValue(diagnostic.code),
        diagnosticLocation: locationOf(diagnostic.location),
        targetLocation: locationOf(target),
        edits: Object.freeze(edits.map(edit => Object.freeze(edit)))
    });
}
