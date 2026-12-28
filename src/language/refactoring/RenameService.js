import {
    LanguageRefactoringError
} from "../../errors/LanguageRefactoringError.js";
import { DocumentReader } from "../intelligence/DocumentReader.js";
import { findMember, findMemberUses, requireFreeMemberName } from "./MemberRename.js";
import {
    scanTokens
} from "../../lexer/Lexer.js";
import {
    Identifier
} from "../../lexer/tokens/Index.js";
import {
    getSemanticNavigationIndex
} from "../../semantic/SemanticNavigationIndex.js";
import {
    SemanticScopeType
} from "../../semantic/SemanticScope.js";

/**
 * Valida y planifica un renombrado sin depender de la API del editor.
 */
export class RenameService {

    constructor({ sourceResolver = null, reader = new DocumentReader(sourceResolver) } = {}) {
        this.reader = reader;
    }

    prepareRename(request = {}) {
        const found = this.#findMember(request);

        if (found !== null) {
            const { startLine, startColumn, endLine, endColumn } = found.word;

            return Object.freeze({ name: found.member.name, location: Object.freeze({ startLine, startColumn, endLine, endColumn }) });
        }

        const context =
            resolveRenameContext(
                request
            );

        return Object.freeze({
            name:
                context.occurrence.name,
            location:
                context.occurrence
                    .location
        });
    }

    planRename(request = {}) {
        const found = this.#findMember(request);

        if (found !== null) { return planMemberRename(found, request.newName); }

        const context =
            resolveRenameContext(
                request
            );
        const newName =
            request.newName;

        validateNewName(
            newName,
            context.occurrence.location
        );

        if (
            newName ===
            context.symbol.name
        ) {
            return createPlan(
                context.symbol.name,
                newName,
                []
            );
        }

        // Solo se edita este archivo: los que lo incluyen no se conocen.
        const occurrences =
            context.index.getReferences(
                context.symbol,
                {
                    includeDefinition: true
                }
            ).filter(occurrence => isLocal(context.index, occurrence.location));

        validateCollisions(
            context,
            occurrences,
            newName
        );

        // El inicializador y el incremento sintético de un «para» señalan el
        // mismo token: una sola edición por ubicación.
        const locations = new Map();

        for (const occurrence of occurrences) {
            const { startLine, startColumn, endLine, endColumn } =
                occurrence.location;

            locations.set(
                `${startLine}:${startColumn}:${endLine}:${endColumn}`,
                occurrence.location
            );
        }

        return createPlan(
            context.symbol.name,
            newName,
            [...locations.values()].map(
                location =>
                    Object.freeze({
                        location,
                        newText: newName
                    })
            ),
            createNotice(context, newName)
        );
    }

    /** El campo o el método de esa posición, o null. */
    #findMember({ snapshot, position }) {
        return snapshot?.ok === true && snapshot.semanticModel != null
            ? findMember(this.reader.read({ sourceCode: snapshot.sourceCode, snapshot }).reading, normalizePosition(position))
            : null;
    }
}

function planMemberRename(found, newName) {
    const { name } = found.member;
    const { startLine, startColumn, endLine, endColumn } = found.word;
    const location = { startLine, startColumn, endLine, endColumn };

    validateNewName(newName, location, { isMember: true });
    if (newName === name) { return createPlan(name, newName, []); }
    requireFreeMemberName(found, newName, location);

    return createPlan(name, newName, findMemberUses(found).map(use => Object.freeze({ location: use, newText: newName })),
        describeOtherFiles(name, newName));
}

/**
 * Un nombre global puede usarse en archivos que incluyen a este, y esos no
 * se editan: el aviso lo recuerda.
 */
function createNotice(context, newName) {
    if (context.symbol.scope?.type !== SemanticScopeType.GLOBAL) {
        return null;
    }

    return describeOtherFiles(context.symbol.name, newName);
}

const describeOtherFiles = (oldName, newName) => `Se renombró «${oldName}» a «${newName}» en este archivo. ` +
    "Si otros archivos lo incluyen, actualiza allí sus usos.";

function isLocal(index, location) {
    return (
        index.rootSourceId == null ||
        location?.sourceId == null ||
        location.sourceId === index.rootSourceId
    );
}

function resolveRenameContext(request) {
    const snapshot =
        request.snapshot;

    if (
        !snapshot?.ok ||
        snapshot.semanticModel == null
    ) {
        throw LanguageRefactoringError
            .invalidDocument();
    }

    const index =
        getSemanticNavigationIndex(
            snapshot
        );
    const occurrence =
        index.findOccurrence(
            normalizePosition(
                request.position
            )
        );

    // `este` es siempre `este`.
    if (occurrence == null || occurrence.symbol.isReceiver) {
        throw LanguageRefactoringError
            .symbolRequired();
    }

    const symbol = occurrence.symbol;
    const definition =
        index.getDefinition(symbol);

    if (definition == null) {
        throw LanguageRefactoringError
            .builtin(
                occurrence.name,
                occurrence.location
            );
    }

    if (!isLocal(index, definition.location)) {
        throw LanguageRefactoringError
            .foreignSymbol(
                occurrence.name,
                snapshot.semanticModel.linkage.sourceName(
                    definition.location.sourceId
                ),
                occurrence.location
            );
    }

    return {
        snapshot,
        index,
        occurrence,
        symbol,
        definition
    };
}

/** `isMember`: un campo o un método también se puede llamar `y` u `o`. */
function validateNewName(
    newName,
    location,
    { isMember = false } = {}
) {
    const name = String(newName ?? "");

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(name)) {
        throw LanguageRefactoringError
            .invalidIdentifier(name, location);
    }

    if (scanTokens(isMember ? `a.${name}` : name).tokens.at(-1).tokenType !== Identifier) {
        throw LanguageRefactoringError
            .reservedIdentifier(name, location);
    }
}

function validateCollisions(
    context,
    occurrences,
    newName
) {
    const scopes = new Set([
        context.symbol.scope
    ]);

    for (const occurrence of occurrences) {
        const scope =
            context.snapshot
                .semanticModel
                .getScope(
                    occurrence.node
                );

        if (scope != null) {
            scopes.add(scope);
        }
    }

    for (const scope of scopes) {
        const resolved =
            scope.resolve(newName);

        if (
            resolved != null &&
            resolved !== context.symbol &&
            !isUnavailable(context, resolved)
        ) {
            throw LanguageRefactoringError
                .collision(
                    newName,
                    context.occurrence
                        .location
                );
        }
    }

    // Con ámbito de bloque, el nuevo nombre tampoco puede existir en un
    // bloque interno de la misma función: tras renombrar, su asignación
    // reasignaría la variable renombrada en lugar de declarar otra.
    const own = context.symbol.scope;
    const blocks = innerBlocks(own);

    // Otra función que usa el símbolo y asigna el nuevo nombre en cualquiera de
    // sus bloques lo hace local en toda ella: dejaría de leer el de fuera.
    for (const boundary of new Set([...scopes].map(scope => scope?.boundary))) {
        if (boundary != null && boundary !== own?.boundary) {
            blocks.push(...innerBlocks(boundary));
        }
    }

    for (const scope of blocks) {
        const existing = scope.resolveOwn(newName);

        if (existing != null && existing !== context.symbol) {
            throw LanguageRefactoringError
                .collision(
                    newName,
                    context.occurrence
                        .location
                );
        }
    }
}

/**
 * El nombre de una función de biblioteca está libre en un archivo que no ve
 * esa biblioteca.
 */
function isUnavailable(context, symbol) {
    return (
        symbol.library != null &&
        !context.snapshot.semanticModel
            .librariesFrom()
            .has(symbol.library)
    );
}

function innerBlocks(scope) {
    const blocks = [];
    const pending = [...(scope?.children ?? [])];

    while (pending.length > 0) {
        const child = pending.shift();

        if (child.type === SemanticScopeType.BLOCK) {
            blocks.push(child);
            pending.push(...child.children);
        }
    }

    return blocks;
}

function createPlan(
    oldName,
    newName,
    edits,
    notice = null
) {
    return Object.freeze({
        oldName,
        newName,
        edits:
            Object.freeze([
                ...edits
            ]),
        notice
    });
}

function normalizePosition(position) {
    return {
        line: Number.isFinite(
            position?.line
        )
            ? position.line
            : -1,
        column: Number.isFinite(
            position?.column
        )
            ? position.column
            : -1
    };
}
