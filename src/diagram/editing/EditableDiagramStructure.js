import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { DIAGRAM_DELETE_IMPACTS, DIAGRAM_EDITABLE_FIGURES, DIAGRAM_NODE_EDIT_OPERATIONS, DIAGRAM_STRUCTURAL_FIGURES } from "./DiagramEditSchema.js";
import { shiftSourceLocation as shiftLocation } from "../model/DiagramLocations.js";
import { validateValues } from "./DiagramEditIntent.js";
import { ENTRY_FUNCTION_NAME } from "../../standard-library/LibraryNames.js";

export function resolveFunctionCreation(
    ast,
    sourceOrigin,
    request,
    intent
) {
    if (
        request.wholeDocument !== true ||
        sourceOrigin.startLine !== 1 ||
        sourceOrigin.startColumn !== 1
    ) {
        throw DiagramEditingError
            .functionRequiresWholeDocument();
    }

    validateValues(
        intent.figure,
        intent.values,
        null
    );

    const identifier =
        intent.values.identifier.trim();
    const duplicate = (ast?.statements ?? [])
        .some(statement =>
            statement.type ===
                NodeTypes.FUNCTION_DECLARATION &&
            statement.identifier?.name ===
                identifier
        );

    if (duplicate) {
        throw DiagramEditingError
            .duplicateFunction(identifier);
    }

    const principal = (ast?.statements ?? [])
        .find(statement =>
            statement.type ===
                NodeTypes.FUNCTION_DECLARATION &&
            statement.identifier?.name ===
                ENTRY_FUNCTION_NAME
        ) ?? null;

    return {
        kind: "function-creation",
        principal,
        location: null
    };
}

export function resolveEntity(structure, intent) {
    const entity = structure.entities.find(candidate =>
        candidate.identityId ===
            intent.identityId
    );

    if (
        !entity ||
        entity.figure !== intent.figure ||
        entity.sourceType !==
            intent.source?.type ||
        !sameLocation(
            entity.location,
            intent.source?.location
        ) ||
        !sameNodeContext(
            entity,
            intent.context
        ) ||
        !/^N\d+$/u.test(intent.nodeId)
    ) {
        throw DiagramEditingError
            .entityNotFound(
                intent.source?.location
            );
    }

    if (entity.declarationProxy === true) {
        throw DiagramEditingError
            .readOnlyProjection(
                entity.location
            );
    }

    if (
        intent.operation ===
            DIAGRAM_NODE_EDIT_OPERATIONS.UPDATE
    ) {
        validateValues(
            intent.figure,
            intent.values,
            entity.location
        );
    } else {
        validateDeletion(
            structure,
            entity,
            intent
        );
    }

    return entity;
}

function validateDeletion(
    structure,
    entity,
    intent
) {
    const confirmation = intent.confirmation;
    const expectedImpact =
        deletionImpact(entity);

    if (
        intent.values !== null ||
        confirmation == null ||
        typeof confirmation !== "object" ||
        Array.isArray(confirmation) ||
        Object.keys(confirmation).length !== 2 ||
        confirmation.acknowledged !== true ||
        confirmation.impact !==
            expectedImpact
    ) {
        throw DiagramEditingError
            .invalidIntent(
                "La eliminación requiere confirmar su impacto estructural exacto."
            );
    }

    if (
        expectedImpact ===
            DIAGRAM_DELETE_IMPACTS.BRANCH ||
        expectedImpact ===
            DIAGRAM_DELETE_IMPACTS.FUNCTION
    ) {
        return;
    }

    const block = structure.blocks.get(
        entity.containerId
    );
    const rootContainer =
        entity.containerId ===
            "__main__/body" ||
        entity.containerId ===
            "top_level/body";
    const replaceableSoleReturn =
        isOnlyRootFunctionStatement(
            entity
        );

    if (
        !block ||
        (
            !rootContainer &&
            block.statements.length <= 1 &&
            !replaceableSoleReturn
        )
    ) {
        throw DiagramEditingError
            .emptyRequiredBlock(
                entity.location
            );
    }
}

function deletionImpact(entity) {
    if (
        entity.figure ===
            DIAGRAM_STRUCTURAL_FIGURES
                .FUNCTION_DECLARATION
    ) {
        return DIAGRAM_DELETE_IMPACTS.FUNCTION;
    }

    if (isSoleElseBranchStatement(entity)) {
        return DIAGRAM_DELETE_IMPACTS.BRANCH;
    }

    if (
        entity.figure ===
            DIAGRAM_EDITABLE_FIGURES.IF &&
        entity.partOrdinal > 0
    ) {
        return DIAGRAM_DELETE_IMPACTS.BRANCH;
    }

    if (
        [
            DIAGRAM_EDITABLE_FIGURES.IF,
            DIAGRAM_EDITABLE_FIGURES.WHILE,
            DIAGRAM_EDITABLE_FIGURES.FOR_TO,
            DIAGRAM_EDITABLE_FIGURES.FOR_DOWNTO
        ].includes(entity.figure)
    ) {
        return DIAGRAM_DELETE_IMPACTS
            .CONTROL_BLOCK;
    }

    return DIAGRAM_DELETE_IMPACTS.STATEMENT;
}

export function resolveInsertionPoint(
    structure,
    sourceOrigin,
    intent
) {
    if (sourceOrigin.startColumn !== 1) {
        throw DiagramEditingError
            .unsafeScope();
    }

    const insertion = intent.insertion;
    const block = structure.blocks.get(
        insertion?.containerId
    );
    const validKeys = [
        "scopeId",
        "containerId",
        "branch",
        "index",
        "position"
    ];
    const receivedKeys = Object.keys(
        insertion ?? {}
    );

    if (
        !block ||
        receivedKeys.length !==
            validKeys.length ||
        receivedKeys.some(key =>
            !validKeys.includes(key)
        ) ||
        insertion.scopeId !== block.scopeId ||
        insertion.branch !== block.branch ||
        !Number.isInteger(insertion.index) ||
        insertion.index < 0 ||
        insertion.index >
            block.statements.length ||
        insertion.position !==
            insertionPosition(
                insertion.index,
                block.statements.length
            ) ||
        typeof intent.relation !== "string" ||
        !/^[a-z-]{1,32}$/u.test(
            intent.relation
        )
    ) {
        throw DiagramEditingError
            .insertionNotFound();
    }

    if (
        intent.figure ===
            DIAGRAM_EDITABLE_FIGURES.RETURN &&
        !String(block.scopeId)
            .startsWith("function_")
    ) {
        throw DiagramEditingError
            .invalidIntent(
                "Retornar sólo puede insertarse dentro de una función."
            );
    }

    validateValues(
        intent.figure,
        intent.values,
        null
    );

    return {
        kind: "insertion",
        ...block,
        index: insertion.index,
        position: insertion.position,
        location: null
    };
}

function registerBlock(
    blocks,
    containerId,
    scopeId,
    branch,
    statements,
    options = {}
) {
    blocks.set(
        containerId,
        Object.freeze({
            containerId,
            scopeId,
            branch,
            statements:
                Object.freeze([
                    ...(statements ?? [])
                ]),
            emptyInsertionAnchor:
                options.emptyInsertionAnchor ??
                null,
            missingElseOwner:
                options.missingElseOwner ??
                null,
            branchHeaderLocation:
                options.branchHeaderLocation ??
                null
        })
    );
}

function insertionPosition(index, length) {
    if (length === 0) {
        return "end";
    }

    if (index === 0) {
        return "start";
    }

    if (index === length) {
        return "end";
    }

    return "between";
}

function sameNodeContext(entity, context) {
    return (
        context != null &&
        entity.scopeId === context.scopeId &&
        entity.containerId ===
            context.containerId &&
        entity.branch === context.branch &&
        entity.statementIndex ===
            context.statementIndex
    );
}

function statementIndexFromPath(path) {
    const match = path.match(
        /\/statement:(\d+)$/u
    );

    return match
        ? Number(match[1])
        : null;
}

export function collectEditableStructure(
    ast,
    sourceOrigin
) {
    const entities = [];
    const blocks = new Map();
    const statements = ast?.statements ?? [];

    let functionIndex = 0;

    for (const statement of statements) {
        if (
            statement.type !==
                NodeTypes.FUNCTION_DECLARATION
        ) {
            continue;
        }

        const scopeId =
            `function_${statement.identifier?.name ?? "anonymous"}`;

        collectFunctionDeclaration(
            statement,
            functionIndex,
            scopeId,
            sourceOrigin,
            entities
        );
        functionIndex += 1;

        collectBlock(
            statement.body?.statements,
            `${scopeId}/body`,
            scopeId,
            "body",
            sourceOrigin,
            entities,
            blocks,
            {
                emptyInsertionAnchor:
                    statement
            }
        );
    }

    const hasFunctions = statements.some(
        statement =>
            statement.type ===
                NodeTypes.FUNCTION_DECLARATION
    );
    const scopeId = hasFunctions
        ? "top_level"
        : "__main__";
    const topLevelStatements = [];
    let insertedMainCall = false;

    for (const statement of statements) {
        if (
            statement.type ===
                NodeTypes.FUNCTION_DECLARATION
        ) {
            if (
                statement.identifier?.name ===
                    ENTRY_FUNCTION_NAME &&
                !insertedMainCall
            ) {
                insertedMainCall = true;
                topLevelStatements.push({
                    statement,
                    synthetic: true
                });
            }

            continue;
        }

        topLevelStatements.push({
            statement,
            synthetic: false
        });
    }

    registerBlock(
        blocks,
        `${scopeId}/body`,
        scopeId,
        "body",
        topLevelStatements.map(
            item => item.statement
        ),
        {
            emptyInsertionAnchor:
                statements.find(statement =>
                    statement.type ===
                        NodeTypes
                            .FUNCTION_DECLARATION
                ) ?? null
        }
    );

    for (
        const [index, item]
        of topLevelStatements.entries()
    ) {
        if (item.synthetic) {
            collectPrincipalDeclarationProxy(
                item.statement,
                `${scopeId}/body/statement:${index}`,
                scopeId,
                sourceOrigin,
                entities,
                blocks,
                statements
            );
            continue;
        }

        collectStatement(
            item.statement,
            `${scopeId}/body/statement:${index}`,
            scopeId,
            sourceOrigin,
            entities,
            blocks
        );
    }

    return { entities, blocks };
}

function collectFunctionDeclaration(
    statement,
    functionIndex,
    scopeId,
    sourceOrigin,
    entities
) {
    const location =
        statement.identifier?.location ??
        statement.location;

    entities.push({
        identityId:
            `node:${scopeId}/declaration`,
        figure:
            DIAGRAM_STRUCTURAL_FIGURES
                .FUNCTION_DECLARATION,
        sourceType:
            NodeTypes.FUNCTION_DECLARATION,
        statement,
        functionIndex,
        partOrdinal: 0,
        scopeId,
        containerId: `${scopeId}/body`,
        branch: "body",
        blockStatementCount:
            statement.body?.statements
                ?.length ?? 0,
        statementIndex: null,
        localLocation: location,
        location: shiftLocation(
            location,
            sourceOrigin
        )
    });
}

function collectPrincipalDeclarationProxy(
    statement,
    path,
    scopeId,
    sourceOrigin,
    entities,
    blocks,
    programStatements
) {
    const location =
        statement.identifier?.location ??
        statement.location;
    const containerId = path.replace(
        /\/statement:\d+$/u,
        ""
    );
    const functionIndex = (programStatements ?? [])
        .filter(candidate =>
            candidate.type ===
                NodeTypes.FUNCTION_DECLARATION
        )
        .findIndex(candidate =>
            candidate === statement
        );

    entities.push({
        identityId: `node:${path}`,
        figure:
            DIAGRAM_EDITABLE_FIGURES
                .FUNCTION_CALL,
        sourceType:
            NodeTypes.FUNCTION_DECLARATION,
        statement,
        declarationProxy: true,
        functionIndex,
        partOrdinal: 0,
        scopeId,
        containerId,
        branch:
            blocks.get(containerId)?.branch ??
            "body",
        statementIndex:
            statementIndexFromPath(path),
        localLocation: location,
        location: shiftLocation(
            location,
            sourceOrigin
        )
    });
}

function collectBlock(
    statements,
    containerId,
    scopeId,
    branch,
    sourceOrigin,
    entities,
    blocks,
    options = {}
) {
    registerBlock(
        blocks,
        containerId,
        scopeId,
        branch,
        statements ?? [],
        options
    );

    for (
        const [index, statement]
        of (statements ?? []).entries()
    ) {
        collectStatement(
            statement,
            `${containerId}/statement:${index}`,
            scopeId,
            sourceOrigin,
            entities,
            blocks
        );
    }
}

function collectStatement(
    statement,
    path,
    scopeId,
    sourceOrigin,
    entities,
    blocks
) {
    const add = (
        figure,
        location = statement.location,
        ordinal = 0
    ) => {
        const containerId = path.replace(
            /\/statement:\d+(?:\/part:\d+)?$/u,
            ""
        );

        entities.push({
            identityId:
                `node:${path}` +
                (ordinal === 0
                    ? ""
                    : `/part:${ordinal}`),
            figure,
            sourceType:
                statement.type,
            statement,
            partOrdinal: ordinal,
            scopeId,
            containerId,
            branch:
                blocks.get(
                    containerId
                )?.branch ?? null,
            blockStatementCount:
                blocks.get(containerId)
                    ?.statements.length ?? null,
            branchHeaderLocation:
                blocks.get(containerId)
                    ?.branchHeaderLocation ??
                null,
            statementIndex:
                statementIndexFromPath(path),
            localLocation: location,
            location: shiftLocation(
                location,
                sourceOrigin
            )
        });
    };

    switch (statement.type) {
        case NodeTypes.ASSIGNMENT:
            add(
                DIAGRAM_EDITABLE_FIGURES
                    .ASSIGNMENT
            );
            return;

        case NodeTypes.FUNCTION_CALL:
            add(
                DIAGRAM_EDITABLE_FIGURES
                    .FUNCTION_CALL
            );
            return;

        case NodeTypes.READ_STATEMENT:
            add(
                DIAGRAM_EDITABLE_FIGURES.READ
            );
            return;

        case NodeTypes.WRITE_STATEMENT:
            add(
                DIAGRAM_EDITABLE_FIGURES.WRITE
            );
            return;

        case NodeTypes.RETURN_STATEMENT:
            add(
                DIAGRAM_EDITABLE_FIGURES.RETURN
            );
            return;

        case NodeTypes.IF_STATEMENT:
            add(DIAGRAM_EDITABLE_FIGURES.IF);
            collectBlock(
                statement.thenBlock?.statements,
                `${path}/then`,
                scopeId,
                "then",
                sourceOrigin,
                entities,
                blocks
            );

            for (
                const [index, branch]
                of (statement.elseIfBranches ?? [])
                    .entries()
            ) {
                add(
                    DIAGRAM_EDITABLE_FIGURES.IF,
                    branch.location ??
                        branch.condition?.location ??
                        statement.location,
                    index + 1
                );
                collectBlock(
                    branch.block?.statements,
                    `${path}/else-if:${index + 1}`,
                    scopeId,
                    "else-if",
                    sourceOrigin,
                    entities,
                    blocks
                );
            }

            collectBlock(
                statement.elseBlock?.statements,
                `${path}/else`,
                scopeId,
                "else",
                sourceOrigin,
                entities,
                blocks,
                {
                    missingElseOwner:
                        statement.elseBlock == null
                            ? statement
                            : null,
                    branchHeaderLocation:
                        statement.elseBlock
                            ?.location ?? null
                }
            );
            return;

        case NodeTypes.WHILE_STATEMENT:
            add(
                DIAGRAM_EDITABLE_FIGURES.WHILE
            );
            collectBlock(
                statement.body?.statements,
                `${path}/body:while`,
                scopeId,
                "body",
                sourceOrigin,
                entities,
                blocks
            );
            return;

        case NodeTypes.FOR_STATEMENT: {
            const figure =
                statement.increment?.right
                    ?.operator === "+"
                    ? DIAGRAM_EDITABLE_FIGURES
                        .FOR_TO
                    : DIAGRAM_EDITABLE_FIGURES
                        .FOR_DOWNTO;

            add(figure);
            collectBlock(
                statement.body?.statements,
                `${path}/body:for`,
                scopeId,
                "body",
                sourceOrigin,
                entities,
                blocks
            );
            return;
        }

        default:
            return;
    }
}

function sameLocation(left, right) {
    return (
        left != null &&
        right != null &&
        left.startLine === right.startLine &&
        left.startColumn === right.startColumn &&
        left.endLine === right.endLine &&
        left.endColumn === right.endColumn
    );
}

export function isOnlyRootFunctionStatement(entity) {
    return entity.figure === DIAGRAM_EDITABLE_FIGURES.RETURN && String(entity.scopeId).startsWith("function_") &&
        entity.containerId === `${entity.scopeId}/body` && entity.blockStatementCount === 1;
}

export function isSoleElseBranchStatement(entity) {
    return entity.branch === "else" && entity.blockStatementCount === 1 && entity.branchHeaderLocation?.startLine != null;
}
