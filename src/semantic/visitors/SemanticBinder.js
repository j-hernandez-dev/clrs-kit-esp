import {
    NodeTypes
} from "../../ast/core/NodeTypes.js";
import {
    describeExpression
} from "../../ast/utils/ExpressionText.js";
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
    RECEIVER_NAME,
    receivedParameters
} from "../../ast/declarations/MethodHeaderNode.js";
import {
    includeProblem
} from "../IncludeValidation.js";
import {
    isLibraryType,
    LibraryModule,
    MemoryTypeName
} from "../../standard-library/LibraryNames.js";
import {
    TypeArgument
} from "../../standard-library/memory/MemoryCatalog.js";
import {
    getStandardLibraryContract
} from "../../standard-library/StandardLibraryContracts.js";
import {
    findSimilarName
} from "../../text/SimilarName.js";
import {
    foldText
} from "../../text/TextSearch.js";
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
 *
 * Una estructura se ve en todo el programa, como una función. Nada más puede
 * llamarse igual en los archivos que la ven: `Nodo = Reservar(Nodo)` leería la
 * variable donde se quiso escribir la estructura.
 *
 * Un método es una función cuyo nombre es el completo, `Persona.CumplirAnios`. A cuál
 * llama `p.CumplirAnios()` se sabe al ejecutar: aquí se refiere a todos los que se llaman así.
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
            [NodeTypes.FIELD_ACCESS]:
                this.visitFieldAccess,
            [NodeTypes.METHOD_CALL]:
                this.visitMethodCall,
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

        // De una variable que se llama como una estructura ya se avisó.
        if (later != null && this.visibleStructure(name, unit) != null) {
            return;
        }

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
                        ? this.explainUndefined(pending)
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

    /** Un nombre que no existe, según lo que se esperaba en su lugar. */
    explainUndefined({ node, unit, field, isType, call, scope }) {
        const structures = [...this.context.structuresFrom(unit)];
        const method = call === null ? undefined : this.context.methodsFrom(unit, node.name)[0]?.method;

        if (node.name === RECEIVER_NAME && this.context.librariesFrom(unit).has(LibraryModule.MEMORY)) {
            return SemanticError.receiverOutsideMethod(node, structures[0]?.[0].name);
        }

        if (method !== undefined) {
            // `Ver(x)` ya lleva el puntero; en `Depositar(50)` falta, y dentro de otro método es `este`.
            const values = call.arguments.map(describeExpression);
            const object = values.length > method.parameterCount ? values.shift()
                : this.resolveVisible(scope, RECEIVER_NAME, unit) === null ? null : RECEIVER_NAME;

            return SemanticError.methodCalledAsFunction(node, { structure: method.structure.name, object, values });
        }

        return isType
            ? SemanticError.undefinedStructure(node, findSimilarName(node.name, [
                ...structures.map(([symbol]) => symbol.name),
                ...Object.values(MemoryTypeName)
            ]))
            : SemanticError.undefinedIdentifier(node, {
                structure: structures.find(([symbol, { fields }]) =>
                    fields.some(item => item.field.name === field) || this.context.methods.get(symbol)?.has(field))?.[0].name
            });
    }

    // Estructuras -----------------------------------------------------------

    declareStructures(structures) {
        for (const structure of structures) {
            this.withUnit(structure, () => this.declareStructure(structure));
        }

        for (const structure of structures) {
            this.withUnit(structure, () => this.bindFields(structure));
        }
    }

    declareStructure(node) {
        const { identifier } = node;
        const { name } = identifier;
        const existing = this.context.currentScope.resolveOwn(name);
        const builtin = this.context.environmentScope.resolveOwn(name);

        this.mark(node);
        this.mark(identifier);

        if (
            existing != null &&
            !this.checkCollision(existing, SemanticSymbolKind.STRUCTURE, identifier)
        ) {
            this.context.report(
                SemanticError.duplicateStructure(
                    identifier,
                    this.previousDeclaration(existing, SemanticSymbolKind.STRUCTURE, identifier)
                )
            );
        } else if (builtin?.library != null && this.isVisible(builtin)) {
            this.context.report(
                SemanticError.structureNameTaken(identifier, builtin.library)
            );
        }

        const symbol = this.context.define(name, SemanticSymbolKind.STRUCTURE, identifier);

        this.context.bind(identifier, symbol);
        this.context.bind(node, symbol);

        if (!this.context.structures.has(symbol)) {
            this.context.structures.set(symbol, node);
        }
    }

    /** El tipo de cada campo es de la biblioteca: sin ella no hay estructuras. */
    bindFields({ identifier, fields }) {
        if (!this.context.librariesFrom(this.unit).has(LibraryModule.MEMORY)) {
            this.context.report(SemanticError.structureNotIncluded(identifier));
            return;
        }

        const names = new Set();

        for (const { field, valueType } of fields) {
            const type = this.context.environmentScope.resolveOwn(valueType.name);

            this.mark(field);
            this.mark(valueType);

            if (names.has(field.name)) {
                this.context.report(SemanticError.duplicateField(field, identifier.name));
            }

            names.add(field.name);

            if (type != null && isLibraryType(valueType.name)) {
                this.context.bind(valueType, type, true);
            } else {
                this.context.report(SemanticError.fieldTypeExpected(valueType, field.name, {
                    isStructure: this.visibleStructure(valueType.name) != null,
                    similar: Object.values(MemoryTypeName).find(name => foldText(name) === foldText(valueType.name))
                }));
            }
        }
    }

    /** La estructura con ese nombre que ve un archivo, o null. */
    visibleStructure(name, unit = this.unit) {
        const symbol = this.context.globalScope.resolveOwn(name);

        return symbol?.hasKind(SemanticSymbolKind.STRUCTURE) && this.isVisible(symbol, unit)
            ? symbol
            : null;
    }

    /** Una función, una variable o un parámetro no puede llamarse como una estructura. */
    checkStructureName(identifier, kind) {
        if (this.visibleStructure(identifier.name, unitOf(identifier)) != null) {
            this.context.report(SemanticError.nameIsStructure(identifier, kind));
        }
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

            if (statement.method != null) {
                this.withUnit(statement, () => this.declareMethod(statement));
                continue;
            }

            const name = statement.identifier.name;
            const existing =
                this.context.currentScope.resolveOwn(name);

            this.checkStructureName(statement.identifier, SemanticSymbolKind.FUNCTION);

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
                        this.previousDeclaration(existing, SemanticSymbolKind.FUNCTION, statement.identifier)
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

    /**
     * `Persona.CumplirAnios()`: una función que sólo se alcanza con un puntero a su estructura,
     * que está en el mismo archivo.
     */
    declareMethod(node) {
        const { structure, name } = node.method;
        const owner = this.visibleStructure(structure.name);
        const existing = this.context.currentScope.resolveOwn(node.identifier.name);

        this.mark(node.method);
        this.mark(structure);
        this.mark(name);

        const problem = this.explainMethod(node, owner, existing);

        if (problem !== null) {
            this.context.report(problem);
        }

        // De una estructura que está en otro archivo ya se avisó: sus métodos no son estos.
        const symbol = this.context.define(node.identifier.name, SemanticSymbolKind.FUNCTION, name);

        symbol.method ??= { structure: owner, name: name.name, parameterCount: node.parameters.length };
        this.context.bind(node.identifier, symbol);
        this.context.bind(node, symbol);
        this.context.bind(name, symbol);
        this.region.functions.push({ node, scope: this.context.currentScope });

        if (owner != null) {
            const methods = this.context.methods.get(owner) ?? new Map();

            this.context.bind(structure, owner, true);
            this.context.methods.set(owner, methods);
            methods.set(name.name, methods.get(name.name) ?? symbol);
        }
    }

    /** Por qué no se puede declarar un método ahí, o null. */
    explainMethod({ identifier, method: { structure, name } }, owner, existing) {
        if (!this.context.librariesFrom(this.unit).has(LibraryModule.MEMORY)) {
            return SemanticError.methodNotIncluded(identifier);
        }

        if (this.context.currentScope !== this.context.globalScope) {
            return SemanticError.nestedMethod(identifier);
        }

        if (owner == null) {
            return SemanticError.methodWithoutStructure(structure, name.name, findSimilarName(structure.name,
                [...this.context.structuresFrom(this.unit).keys()].map(symbol => symbol.name)));
        }

        const declaration = this.context.structures.get(owner);
        const file = unitOf(declaration);

        if (!owner.declarations.some(({ node }) => unitOf(node) === this.unit)) {
            return SemanticError.methodInOtherFile(identifier, structure.name, this.linkage.sourceName(file));
        }

        // De dos estructuras iguales en archivos distintos ya se avisó.
        if (file !== this.unit) { return null; }

        return declaration.fields.some(({ field }) => field.name === name.name)
            ? SemanticError.methodNameIsField(name, structure.name)
            : existing == null ? null : SemanticError.duplicateMethod(identifier);
    }

    /** Declaración anterior de una función o una estructura cuando está en otro archivo. */
    previousDeclaration(existing, kind, identifier) {
        const previous = existing.declarations.find(
            item => item.kind === kind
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
                    this.bindParameters(node);

                    if (node.body != null) {
                        this.mark(node.body);
                    }
                }
            );
        });
    }

    bindParameters({ method = null, parameters = [] }) {
        const names = new Set();

        for (const parameter of receivedParameters({ method, parameters })) {
            const name = parameter.identifier.name;

            if (names.has(name)) {
                this.context.report(
                    method !== null && name === RECEIVER_NAME
                        ? SemanticError.receiverDeclared(parameter.identifier)
                        : SemanticError.duplicateParameter(
                            parameter.identifier
                        )
                );
            }

            names.add(name);
            this.mark(parameter);
            this.mark(parameter.identifier);
            this.checkStructureName(parameter.identifier, SemanticSymbolKind.PARAMETER);

            const symbol = this.context.define(
                name,
                SemanticSymbolKind.PARAMETER,
                parameter.identifier
            );

            symbol.isReceiver ||= parameter === method?.receiver;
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

        // Un `para` asigna su variable dos veces: al empezar y al avanzar.
        if (!this.context.symbolByNode.has(identifier)) {
            this.checkReceiver(identifier, visible);
        }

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

            this.checkStructureName(identifier, SemanticSymbolKind.VARIABLE);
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

    /** `este = p` cambiaría a qué se refiere el método en curso. */
    checkReceiver(identifier, symbol) {
        if (symbol?.isReceiver) {
            this.context.report(SemanticError.receiverAssigned(identifier));
        }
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

    /**
     * `field`: el campo que se usa de lo que nombra, como en `nodo.clave`.
     * `isType`: está donde una función pide un tipo. `call`: la llamada, si es el nombre de una función.
     */
    resolveRead(identifier, { extraNodes = [], isIndexedWrite = false, field = null, isType = false, call = null } = {}) {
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
            field,
            isType,
            call,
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
            node.statements ?? [],
            () => this.declareStructures(node.structures ?? [])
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

        // `*p = valor` y `p.campo = valor` leen `p`: no la declaran ni la reasignan.
        if (node.left?.type === NodeTypes.DEREFERENCE || node.left?.type === NodeTypes.FIELD_ACCESS) {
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
                this.checkReceiver(target, this.context.symbolByNode.get(target));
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
        const [first, ...rest] = node.arguments ?? [];
        const isType = first?.type === NodeTypes.IDENTIFIER &&
            getStandardLibraryContract(node.identifier.name)?.parameters?.[0]?.type === TypeArgument.REQUIRED;

        this.mark(node);
        this.resolveRead(node.identifier, { call: node });

        if (isType) {
            this.resolveRead(first, { isType });
        } else if (first != null) {
            this.visit(first);
        }

        this.visitMany(rest);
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

    visitFieldAccess(node) {
        this.mark(node);
        this.mark(node.field);
        this.visitOwner(node.object, node.field.name);
        this.visitMany(node.indexes);
    }

    visitMethodCall(node) {
        this.mark(node);
        this.mark(node.method);
        this.visitOwner(node.object, node.method.name);

        for (const symbol of this.context.methodsFrom(this.unit, node.method.name)) {
            this.context.bind(node.method, symbol, true);
        }

        this.visitMany(node.arguments);
    }

    /** Lo que va antes de un punto. `member`: lo que va después. */
    visitOwner(object, member) {
        if (object.type === NodeTypes.IDENTIFIER) {
            this.resolveRead(object, { field: member });
        } else {
            this.visit(object);
        }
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
