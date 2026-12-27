import {
    NodeTypes
} from "../../ast/core/NodeTypes.js";
import {
    ASTVisitor
} from "../../ast/visitors/ASTVisitor.js";
import {
    SemanticError
} from "../../errors/SemanticError.js";
import {
    evaluateLiteralStep,
    forLoopStep,
    isDescendingForLoop
} from "../../ast/statements/ForNode.js";
import {
    isLibraryPath
} from "../../ast/core/IncludeNode.js";
import {
    programOrder
} from "../../language/SourceOrder.js";
import {
    includeProblem
} from "../IncludeValidation.js";
import {
    SemanticScopeType
} from "../SemanticScope.js";
import {
    SemanticSymbolKind
} from "../SemanticSymbol.js";

/**
 * Recorrido semántico único, en orden de evaluación, con ámbito de bloque.
 *
 * - Asignar un nombre que no es visible declara una variable en el bloque
 *   actual; asignar un nombre visible desde un bloque exterior de la misma
 *   función lo reasigna. Escribir en una posición no asigna el nombre: usa un
 *   arreglo que ya debe existir, también si está fuera de la función.
 * - Una variable es visible desde su declaración hasta el final de su bloque.
 * - La variable de control de un `para` pertenece al ciclo, salvo que el
 *   nombre ya fuera visible: entonces el ciclo la reutiliza.
 * - El programa y cada función forman una región. Los cuerpos de las
 *   funciones se recorren cuando termina su región exterior, de modo que ven
 *   el ámbito exterior completo, como un cierre. Un nombre que la función
 *   asigna es local en toda ella.
 *
 * En un programa enlazado (`context.linkage`) el ámbito global reúne los
 * archivos, pero cada uno solo usa los nombres de los archivos que ve: los
 * suyos y los de lo que incluye. Dos archivos que no se ven entre sí y
 * declaran el mismo nombre global chocan en la inclusión que los reúne.
 *
 * Las funciones de las bibliotecas se ven igual que las de un archivo: solo
 * desde los archivos que incluyen la suya, directa o indirectamente.
 */
export class SemanticBinder extends ASTVisitor {

    constructor(context) {
        super();

        this.context = context;
        this.region = null;
        this.linkage = context.linkage ?? null;
        // Archivo del código que se recorre; null fuera de un programa enlazado.
        this.unit = null;

        this.registerHandlers({
            [NodeTypes.PROGRAM]:
                this.visitProgram,
            [NodeTypes.BLOCK]:
                this.visitBlock,
            [NodeTypes.ASSIGNMENT]:
                this.visitAssignment,
            [NodeTypes.IF_STATEMENT]:
                this.visitIf,
            [NodeTypes.WHILE_STATEMENT]:
                this.visitWhile,
            [NodeTypes.FOR_STATEMENT]:
                this.visitFor,
            [NodeTypes.RETURN_STATEMENT]:
                this.visitReturn,
            [NodeTypes.READ_STATEMENT]:
                this.visitRead,
            [NodeTypes.WRITE_STATEMENT]:
                this.visitWrite,
            [NodeTypes.FUNCTION_DECLARATION]:
                this.visitFunctionDeclaration,
            [NodeTypes.FUNCTION_CALL]:
                this.visitFunctionCall,
            [NodeTypes.ACCESS]:
                this.visitAccess,
            [NodeTypes.BINARY_EXPRESSION]:
                this.visitBinary,
            [NodeTypes.LOGICAL_EXPRESSION]:
                this.visitBinary,
            [NodeTypes.LOGICAL_NOT]:
                this.visitUnary,
            [NodeTypes.UNARY]:
                this.visitUnary,
            [NodeTypes.DEREFERENCE]:
                this.visitDereference,
            [NodeTypes.GROUP_EXPRESSION]:
                this.visitGroup,
            [NodeTypes.ARRAY_EXPRESSION]:
                this.visitArrayExpression,
            [NodeTypes.IDENTIFIER]:
                this.visitIdentifier,
            [NodeTypes.NUMBER_LITERAL]:
                this.visitLeaf,
            [NodeTypes.SCIENTIFIC_LITERAL]:
                this.visitLeaf,
            [NodeTypes.STRING_LITERAL]:
                this.visitLeaf,
            [NodeTypes.BOOLEAN_LITERAL]:
                this.visitLeaf,
            [NodeTypes.NULL_LITERAL]:
                this.visitLeaf
        });
    }

    bind(ast) {
        this.visit(ast);
        // Las lecturas diferidas se resuelven fuera de orden; el modelo
        // conserva las referencias en el orden del código fuente.
        const inOrder = programOrder(this.linkage);

        this.context.references.sort((left, right) =>
            inOrder(left.node?.location, right.node?.location));

        return this.context;
    }

    mark(node) {
        this.context.recordScope(node);

        return node;
    }

    // Archivos ---------------------------------------------------------------

    withUnit(node, operation) {
        const previous = this.unit;

        this.unit = unitOf(node) ?? previous;

        try {
            return operation();
        } finally {
            this.unit = previous;
        }
    }

    /**
     * Archivo que declaró por primera vez un nombre global del usuario, con
     * la clase de esa declaración.
     */
    userOrigin(symbol) {
        const declaration = symbol?.declarations.find(
            item => unitOf(item.node) != null
        );

        return declaration == null
            ? null
            : { unit: unitOf(declaration.node), kind: declaration.kind };
    }

    /**
     * Un nombre global solo es visible desde los archivos que ven alguna de
     * sus declaraciones. Los nombres locales pertenecen al archivo que se
     * recorre. Una función de biblioteca se ve si el archivo la incluye, y
     * los nombres de JavaScript se ven desde todos.
     */
    isVisible(symbol, unit = this.unit) {
        if (symbol?.hasKind(SemanticSymbolKind.BUILTIN)) {
            return (
                symbol.library == null ||
                this.context.librariesFrom(unit).has(symbol.library)
            );
        }

        if (
            this.linkage == null ||
            unit == null ||
            symbol == null ||
            symbol.scope !== this.context.globalScope ||
            symbol.hasKind(SemanticSymbolKind.GLOBAL)
        ) {
            return true;
        }

        return this.declaredInView(symbol, unit);
    }

    /** Alguna declaración del usuario está en un archivo que `unit` ve. */
    declaredInView(symbol, unit) {
        const visible = this.linkage.visibleFrom(unit);

        return symbol.declarations.some(
            declaration => visible.has(unitOf(declaration.node))
        );
    }

    /**
     * Un nombre global que ya declaró un archivo que `unit` no ve: los dos
     * archivos chocan en la inclusión que los reúne.
     */
    checkCollision(existing, kind, node) {
        const unit = unitOf(node);
        const origin = this.userOrigin(existing);

        if (
            this.linkage == null ||
            unit == null ||
            origin == null ||
            existing.scope !== this.context.globalScope ||
            this.declaredInView(existing, unit)
        ) {
            return false;
        }

        const [earlier, later] = [
            origin,
            { unit, kind }
        ].sort((left, right) =>
            this.linkage.orderOf(left.unit) -
            this.linkage.orderOf(right.unit)
        );
        const site = this.linkage.collisionSite(
            earlier.unit,
            later.unit
        );

        this.context.report(
            SemanticError.includeCollision(
                site?.include.path ?? node,
                {
                    name: existing.name,
                    earlier: {
                        ...earlier,
                        name: this.linkage.sourceName(earlier.unit)
                    },
                    later: {
                        ...later,
                        name: this.linkage.sourceName(later.unit)
                    }
                }
            )
        );

        return true;
    }

    // Regiones ---------------------------------------------------------------

    runRegion(boundary, statements, before = () => {}) {
        const previous = this.region;
        const region = {
            boundary,
            pendingReads: [],
            functions: [],
            declarations: new Map(),
            // Arreglos sin crear de los que ya se avisó, también fuera de la función.
            missingArrays: new Set(previous?.missingArrays)
        };

        this.region = region;

        try {
            this.context.withScope(boundary, () => {
                before();
                this.visitStatements(statements);
            });
            this.finishRegion(region);
        } finally {
            this.region = previous;
        }
    }

    finishRegion(region) {
        // Primero las escrituras: si falta crear el arreglo, sus lecturas fallan por lo mismo.
        for (const pending of region.pendingReads.toSorted((left, right) => right.isIndexedWrite - left.isIndexedWrite)) {
            this.classifyPendingRead(region, pending);
        }

        for (const declared of region.functions) {
            this.bindFunctionBody(declared);
        }
    }

    classifyPendingRead(region, pending) {
        const { node, unit } = pending;
        const name = node.name;
        const outer = this.resolveVisible(
            region.boundary.parent,
            name,
            unit
        );
        const later = pending.chain
            .map(scope => scope.resolveOwn(name))
            .find(symbol =>
                symbol != null &&
                this.isVisible(symbol, unit)
            );

        if (later != null) {
            this.context.report(
                SemanticError.usedBeforeAssignment(
                    node,
                    {
                        shadowsOuter:
                            outer != null &&
                            region.boundary.type ===
                                SemanticScopeType.FUNCTION
                    }
                )
            );
            return;
        }

        const declarations =
            region.declarations.get(name)
                ?.filter(declaration =>
                    this.linkage == null ||
                    unit == null ||
                    this.linkage.visibleFrom(unit).has(declaration.unit)
                );

        // Fuera de toda función, asignar un nombre dentro de un bloque no
        // oculta la función de biblioteca del mismo nombre después de él.
        const hidesOuter =
            outer == null ||
            region.boundary !== this.context.globalScope;

        if (declarations?.length > 0 && hidesOuter) {
            this.context.report(
                SemanticError.outOfScope(
                    node,
                    {
                        loop: declarations.every(
                            declaration => declaration.loop
                        )
                    }
                )
            );
            return;
        }

        if (outer == null) {
            const library =
                this.context.environmentScope
                    .resolveOwn(name)
                    ?.library;

            if (region.missingArrays.has(name)) {
                return;
            }

            if (pending.isIndexedWrite) {
                region.missingArrays.add(name);
            }

            this.context.report(
                pending.isIndexedWrite
                    ? SemanticError.arrayNotInitialized(node)
                    : library == null
                        ? SemanticError.undefinedIdentifier(node)
                        : SemanticError.libraryNotIncluded(node, library)
            );
            return;
        }

        this.context.withScope(pending.scope, () => {
            this.bindRead(node, outer, pending.extraNodes);
        });
    }

    /**
     * Busca hacia afuera un nombre que `unit` pueda ver. El que declara un
     * archivo que no ve no oculta la función de biblioteca que sí ve.
     */
    resolveVisible(scope, name, unit) {
        for (let current = scope; current != null; current = current.parent) {
            const symbol = current.resolveOwn(name);

            if (symbol != null && this.isVisible(symbol, unit)) {
                return symbol;
            }
        }

        return null;
    }

    // Declaraciones ---------------------------------------------------------

    visitStatements(statements) {
        this.declareFunctions(statements);

        for (const statement of statements ?? []) {
            this.withUnit(statement, () => this.visit(statement));
        }
    }

    /** Las funciones de un bloque son visibles en todo el bloque. */
    declareFunctions(statements) {
        for (const statement of statements ?? []) {
            if (statement?.type !== NodeTypes.FUNCTION_DECLARATION) {
                continue;
            }

            this.mark(statement);
            this.mark(statement.identifier);

            const name = statement.identifier.name;
            const existing =
                this.context.currentScope.resolveOwn(name);

            if (
                existing != null &&
                !this.checkCollision(
                    existing,
                    SemanticSymbolKind.FUNCTION,
                    statement.identifier
                ) &&
                existing.hasKind(SemanticSymbolKind.FUNCTION)
            ) {
                this.context.report(
                    SemanticError.duplicateFunction(
                        statement.identifier,
                        this.previousDeclaration(existing, statement.identifier)
                    )
                );
            }

            const symbol = this.context.define(
                name,
                SemanticSymbolKind.FUNCTION,
                statement.identifier
            );

            this.context.bind(statement.identifier, symbol);
            this.context.bind(statement, symbol);
            this.region.functions.push({
                node: statement,
                scope: this.context.currentScope
            });
        }
    }

    /** Declaración anterior de una función cuando está en otro archivo. */
    previousDeclaration(existing, identifier) {
        const previous = existing.declarations.find(
            item => item.kind === SemanticSymbolKind.FUNCTION
        );
        const unit = unitOf(previous?.node);

        if (
            this.linkage == null ||
            unit == null ||
            unit === unitOf(identifier)
        ) {
            return null;
        }

        return {
            name: this.linkage.sourceName(unit),
            line: previous.node.location.startLine
        };
    }

    bindFunctionBody({ node, scope }) {
        this.withUnit(node, () => this.bindFunctionBodyInUnit({ node, scope }));
    }

    bindFunctionBodyInUnit({ node, scope }) {
        this.context.withScope(scope, () => {
            const functionScope =
                this.context.createFunctionScope(node);

            this.runRegion(
                functionScope,
                node.body?.statements ?? [],
                () => {
                    this.bindParameters(node.parameters ?? []);

                    if (node.body != null) {
                        this.mark(node.body);
                    }
                }
            );
        });
    }

    bindParameters(parameters) {
        const names = new Set();

        for (const parameter of parameters) {
            const name = parameter.identifier.name;

            if (names.has(name)) {
                this.context.report(
                    SemanticError.duplicateParameter(
                        parameter.identifier
                    )
                );
            }

            names.add(name);
            this.mark(parameter);
            this.mark(parameter.identifier);

            const symbol = this.context.define(
                name,
                SemanticSymbolKind.PARAMETER,
                parameter.identifier
            );

            this.context.bind(parameter.identifier, symbol);
            this.context.bind(parameter, symbol);
        }
    }

    /**
     * Reasigna la variable visible en la misma función o declara una nueva en
     * el bloque actual.
     */
    declareTarget(identifier, { loop = false } = {}) {
        const name = identifier.name;
        const visible = this.findVisible(
            name,
            symbol =>
                symbol.hasKind(SemanticSymbolKind.VARIABLE) ||
                symbol.hasKind(SemanticSymbolKind.PARAMETER)
        );
        let symbol;

        this.mark(identifier);

        if (visible == null) {
            const existing =
                this.context.currentScope.resolveOwn(name);

            if (existing != null) {
                this.checkCollision(
                    existing,
                    SemanticSymbolKind.VARIABLE,
                    identifier
                );
            }
        }

        if (visible != null) {
            symbol = visible.addDeclaration(
                SemanticSymbolKind.VARIABLE,
                identifier
            );
        } else {
            symbol = this.context.define(
                name,
                SemanticSymbolKind.VARIABLE,
                identifier
            );

            const declarations =
                this.region.declarations.get(name) ?? [];

            declarations.push({
                scope: this.context.currentScope,
                loop,
                unit: this.unit
            });
            this.region.declarations.set(name, declarations);
        }

        this.context.bind(identifier, symbol);

        return symbol;
    }

    /** Busca un símbolo ya declarado entre el bloque actual y su frontera. */
    findVisible(name, accepts = () => true) {
        for (const scope of this.context.currentScope.chainToBoundary) {
            const symbol = scope.resolveOwn(name);

            if (
                symbol != null &&
                accepts(symbol) &&
                this.isVisible(symbol)
            ) {
                return symbol;
            }
        }

        return null;
    }

    // Lecturas ----------------------------------------------------------------

    resolveRead(identifier, { extraNodes = [], isIndexedWrite = false } = {}) {
        this.mark(identifier);

        const symbol = this.findVisible(identifier.name);

        if (symbol != null) {
            this.bindRead(identifier, symbol, extraNodes);
            return;
        }

        this.region.pendingReads.push({
            node: identifier,
            unit: this.unit,
            extraNodes,
            isIndexedWrite,
            scope: this.context.currentScope,
            chain: this.context.currentScope.chainToBoundary
        });
    }

    bindRead(identifier, symbol, extraNodes) {
        this.context.bind(identifier, symbol, true);

        for (const node of extraNodes) {
            this.context.bind(node, symbol);
        }
    }

    // Visitantes ----------------------------------------------------------------

    visitProgram(node) {
        this.mark(node);
        this.validateIncludes(node.includes ?? []);
        this.runRegion(
            this.context.globalScope,
            node.statements ?? []
        );
    }

    /**
     * La cabecera no declara nombres por sí misma: el enlazador agrega lo que
     * cada archivo incluye. Aquí solo se comprueban la forma de cada ruta y
     * las bibliotecas repetidas, que no dependen de otros archivos.
     */
    validateIncludes(includes) {
        const libraries = new Map();

        for (const include of includes) {
            this.mark(include);
            this.mark(include.path);

            const path = include.path?.value;
            const reason = includeProblem(path);

            if (reason != null) {
                this.context.report(
                    SemanticError.invalidIncludePath(
                        include.path,
                        { reason, path }
                    )
                );
            } else if (libraries.has(path)) {
                this.context.report(
                    SemanticError.duplicateLibrary(
                        include.path,
                        libraries.get(path)
                    )
                );
            } else if (isLibraryPath(path)) {
                libraries.set(path, include.path);
            }
        }
    }

    /** Cuerpo de `si`, `sino si`, `sino` o `mientras`: abre un bloque. */
    visitBlock(node) {
        if (node == null) {
            return;
        }

        const scope = this.context.createBlockScope(node);

        this.context.withScope(scope, () => {
            this.mark(node);
            this.visitStatements(node.statements ?? []);
        });
    }

    visitAssignment(node) {
        this.mark(node);
        this.mark(node.left);

        if (node.left?.type === NodeTypes.ACCESS) {
            this.visitIndexedWrite(node.left);
            this.visit(node.right);
            return;
        }

        // `*p = valor` lee `p`: no la declara ni la reasigna.
        if (node.left?.type === NodeTypes.DEREFERENCE) {
            this.visit(node.left);
            this.visit(node.right);
            return;
        }

        this.visit(node.right);
        this.declareTarget(node.left);
    }

    /** Guardar un valor en una posición usa el arreglo: no lo crea ni declara la variable. */
    visitIndexedWrite(node) {
        this.mark(node);
        this.resolveRead(node.identifier, { extraNodes: [node], isIndexedWrite: true });
        this.visitMany(node.indexes ?? []);
    }

    visitIf(node) {
        this.mark(node);
        this.visit(node.condition);
        this.visitBlock(node.thenBlock);

        for (
            const branch
            of node.elseIfBranches ?? []
        ) {
            this.visit(branch.condition);
            this.visitBlock(branch.block);
        }

        if (node.elseBlock != null) {
            this.visitBlock(node.elseBlock);
        }
    }

    visitWhile(node) {
        this.mark(node);
        this.visit(node.condition);
        this.visitBlock(node.body);
    }

    /** El ciclo abre un ámbito para su variable de control y otro para su cuerpo. */
    visitFor(node) {
        this.mark(node);

        const loopScope =
            this.context.createBlockScope(node);

        this.context.withScope(loopScope, () => {
            const initializer = node.initializer;

            if (initializer != null) {
                this.mark(initializer);
                this.mark(initializer.left);
                this.visit(initializer.right);
                this.declareTarget(
                    initializer.left,
                    { loop: true }
                );
            }

            this.visit(node.condition);
            this.visit(node.increment);
            this.validateLiteralStep(node);
            this.visitBlock(node.body);
        });
    }

    /**
     * Un paso escrito como literal se comprueba aquí; uno calculado se
     * comprueba al ejecutar el ciclo.
     */
    validateLiteralStep(node) {
        const step = forLoopStep(node);

        if (step == null) {
            return;
        }

        const literal = evaluateLiteralStep(step);
        const descending = isDescendingForLoop(node);

        if (literal?.kind === "number" && !(literal.value > 0)) {
            this.context.report(
                SemanticError.forStepNotPositive(
                    step,
                    { value: literal.value, descending }
                )
            );
        } else if (literal?.kind === "non-number") {
            this.context.report(
                SemanticError.forStepNotNumber(
                    step,
                    { literal: literal.literal, descending }
                )
            );
        }
    }

    visitReturn(node) {
        this.mark(node);

        if (
            this.context.currentScope
                .enclosingFunction == null
        ) {
            this.context.report(
                SemanticError
                    .returnOutsideFunction(node)
            );
        }

        if (node.expression != null) {
            this.visit(node.expression);
        }
    }

    visitRead(node) {
        this.mark(node);

        for (const target of node.identifiers ?? []) {
            if (target.type === NodeTypes.ACCESS) {
                this.visitIndexedWrite(target);
            } else {
                this.visit(target);
            }
        }
    }

    visitWrite(node) {
        this.mark(node);
        this.visitMany(node.expressions ?? []);
    }

    /** Ya se declaró al entrar a su bloque; su cuerpo se recorre al cerrar la región. */
    visitFunctionDeclaration(node) {
        this.mark(node);
    }

    visitFunctionCall(node) {
        this.mark(node);
        this.visit(node.identifier);
        this.visitMany(node.arguments ?? []);
    }

    visitAccess(node) {
        this.mark(node);
        this.resolveRead(node.identifier, { extraNodes: [node] });
        this.visitMany(node.indexes ?? []);
    }

    visitBinary(node) {
        this.mark(node);
        this.visit(node.left);
        this.visit(node.right);
    }

    visitUnary(node) {
        this.mark(node);
        this.visit(node.operand);
    }

    visitDereference(node) {
        this.mark(node);
        this.visit(node.pointer);
    }

    visitGroup(node) {
        this.mark(node);
        this.visit(node.expression);
    }

    visitArrayExpression(node) {
        this.mark(node);
        this.visitMany(node.elements ?? []);
    }

    visitIdentifier(node) {
        this.resolveRead(node);
    }

    visitLeaf(node) {
        this.mark(node);
    }
}

function unitOf(node) {
    return node?.location?.sourceId ?? null;
}
