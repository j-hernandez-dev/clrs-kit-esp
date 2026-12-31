import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { receivedParameters } from "../ast/declarations/Receivers.js";
import { ASTVisitor } from "../ast/visitors/ASTVisitor.js";
import { isLibraryType } from "../standard-library/LibraryNames.js";
import { SemanticSymbolKind as Kind } from "./SemanticSymbol.js";

/**
 * Relaciona cada nombre de un programa con lo que nombra, en un solo recorrido y en orden de evaluación. De los errores avisa
 * CLRS SDK: aquí un nombre que no se puede usar se queda sin símbolo.
 *
 * - Asignar un nombre que no es visible declara una variable en el bloque actual; asignar un nombre visible desde un bloque
 *   exterior de la misma función lo reasigna. Escribir en una posición no asigna el nombre: usa un arreglo que ya debe existir,
 *   también si está fuera de la función.
 * - Una variable es visible desde su declaración hasta el final de su bloque.
 * - La variable de control de un `para` pertenece al ciclo, salvo que el nombre ya fuera visible: entonces el ciclo la reutiliza.
 * - El programa y cada función forman una región. Los cuerpos de las funciones se recorren cuando termina su región exterior, de
 *   modo que ven el ámbito exterior completo, como un cierre. Un nombre que la función asigna es local en toda ella.
 *
 * En un programa enlazado (`context.linkage`) el ámbito global reúne los archivos, pero cada uno sólo usa los nombres de los
 * archivos que ve: los suyos y los de lo que incluye. Las funciones de las bibliotecas se ven igual: sólo desde los archivos que
 * incluyen la suya, directa o indirectamente.
 *
 * Una estructura se ve en todo el programa, como una función. Un método es una función cuyo nombre es el completo,
 * `Persona.CumplirAnios`. A cuál llama `p.CumplirAnios()` se sabe al ejecutar: aquí se refiere a todos los que se llaman así.
 */
export class SemanticBinder extends ASTVisitor {

    constructor(context) {
        super();

        this.context = context;
        this.region = null;
        this.linkage = context.linkage;
        // Archivo del código que se recorre; null fuera de un programa enlazado.
        this.unit = null;

        this.registerHandlers({
            [N.PROGRAM]: this.visitProgram,
            [N.BLOCK]: this.visitBlock,
            [N.ASSIGNMENT]: this.visitAssignment,
            [N.IF_STATEMENT]: this.visitIf,
            [N.WHILE_STATEMENT]: this.visitWhile,
            [N.FOR_STATEMENT]: this.visitFor,
            [N.RETURN_STATEMENT]: this.visitReturn,
            [N.READ_STATEMENT]: this.visitRead,
            [N.WRITE_STATEMENT]: this.visitWrite,
            // Ya se declaró al entrar a su bloque; su cuerpo se recorre al cerrar la región.
            [N.FUNCTION_DECLARATION]: this.visitLeaf,
            [N.FUNCTION_CALL]: this.visitFunctionCall,
            [N.ACCESS]: this.visitAccess,
            [N.BINARY_EXPRESSION]: this.visitBinary,
            [N.LOGICAL_EXPRESSION]: this.visitBinary,
            [N.LOGICAL_NOT]: this.visitUnary,
            [N.UNARY]: this.visitUnary,
            [N.DEREFERENCE]: this.visitDereference,
            [N.FIELD_ACCESS]: this.visitFieldAccess,
            [N.METHOD_CALL]: this.visitMethodCall,
            [N.GROUP_EXPRESSION]: this.visitGroup,
            [N.ARRAY_EXPRESSION]: this.visitArrayExpression,
            [N.IDENTIFIER]: this.resolveRead,
            [N.NUMBER_LITERAL]: this.visitLeaf,
            [N.SCIENTIFIC_LITERAL]: this.visitLeaf,
            [N.STRING_LITERAL]: this.visitLeaf,
            [N.BOOLEAN_LITERAL]: this.visitLeaf,
            [N.NULL_LITERAL]: this.visitLeaf
        });
    }

    bind(ast) {
        this.visit(ast);

        return this.context;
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
     * Un nombre global sólo es visible desde los archivos que ven alguna de sus declaraciones. Los nombres locales pertenecen al
     * archivo que se recorre. Una función de biblioteca se ve si el archivo la incluye.
     */
    isVisible(symbol, unit = this.unit) {
        if (symbol.hasKind(Kind.BUILTIN)) {
            return this.context.librariesFrom(unit).has(symbol.library);
        }
        if (this.linkage == null || unit == null || symbol.scope !== this.context.globalScope) {
            return true;
        }

        const visible = this.linkage.visibleFrom(unit);

        return symbol.declarations.some(({ node }) => visible.has(unitOf(node)));
    }

    // Regiones ---------------------------------------------------------------

    runRegion(boundary, statements, before) {
        const previous = this.region;
        const region = { boundary, pendingReads: [], functions: [], declarations: new Map() };

        this.region = region;

        try {
            this.context.withScope(boundary, () => {
                before();
                this.visitStatements(statements);
            });
            region.pendingReads.forEach(pending => this.bindPendingRead(region, pending));
            region.functions.forEach(declared => this.bindFunctionBody(declared));
        } finally {
            this.region = previous;
        }
    }

    /** Un nombre que no se veía desde donde se lee: es de fuera de la región, si ella no declara otro igual. */
    bindPendingRead(region, { node, unit, scope, extraNodes }) {
        const { name } = node;
        const outer = this.resolveVisible(region.boundary.parent, name, unit);

        if (outer == null || this.isAssignedLater(scope, name, unit) || this.isHidden(region, name, unit)) {
            return;
        }

        this.context.withScope(scope, () => { this.bindRead(node, outer, extraNodes); });
    }

    /** La región le da valor después: en ese momento todavía no lo tiene. */
    isAssignedLater(scope, name, unit) {
        return scope.chainToBoundary.some(current => {
            const symbol = current.resolveOwn(name);

            return symbol != null && this.isVisible(symbol, unit);
        });
    }

    /** La declara en otro bloque. Fuera de toda función, eso no oculta la función de biblioteca que se llama igual. */
    isHidden({ boundary, declarations }, name, unit) {
        return boundary !== this.context.globalScope && (declarations.get(name) ?? []).some(declaredIn =>
            this.linkage == null || unit == null || this.linkage.visibleFrom(unit).has(declaredIn));
    }

    /**
     * Busca hacia afuera un nombre que `unit` pueda ver. El que declara un archivo que no ve no oculta la función de biblioteca
     * que sí ve.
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

    // Estructuras -----------------------------------------------------------

    declareStructures(structures) {
        for (const node of structures) {
            const symbol = this.context.define(node.identifier.name, Kind.STRUCTURE, node.identifier);

            this.context.bind(node.identifier, symbol);
            this.context.bind(node, symbol);

            if (!this.context.structures.has(symbol)) {
                this.context.structures.set(symbol, node);
            }
        }

        // Un campo es de un tipo de la biblioteca o de otra estructura, que va dentro.
        for (const { valueType } of structures.flatMap(({ fields }) => fields)) {
            const isLibrary = isLibraryType(valueType.name);
            const type = (isLibrary ? this.context.environmentScope : this.context.globalScope).resolveOwn(valueType.name);

            if (type != null && (isLibrary || type.hasKind(Kind.STRUCTURE))) {
                this.context.bind(valueType, type);
            }
        }
    }

    /** La estructura con ese nombre que ve un archivo, o null. */
    visibleStructure(name) {
        const symbol = this.context.globalScope.resolveOwn(name);

        return symbol?.hasKind(Kind.STRUCTURE) && this.isVisible(symbol) ? symbol : null;
    }

    // Declaraciones ---------------------------------------------------------

    visitStatements(statements) {
        this.declareFunctions(statements);

        for (const statement of statements) {
            this.withUnit(statement, () => this.visit(statement));
        }
    }

    /** Las funciones de un bloque son visibles en todo el bloque. */
    declareFunctions(statements) {
        for (const statement of statements) {
            if (statement.type !== N.FUNCTION_DECLARATION) {
                continue;
            }

            const { identifier, method } = statement;
            const symbol = this.context.define(identifier.name, Kind.FUNCTION, method == null ? identifier : method.name);

            this.context.bind(identifier, symbol);
            this.context.bind(statement, symbol);
            this.region.functions.push({ node: statement, scope: this.context.currentScope });

            if (method != null) {
                this.withUnit(statement, () => this.bindMethod(statement, symbol));
            }
        }
    }

    /** `Persona.CumplirAnios()`: una función que sólo se alcanza con un puntero a su estructura. */
    bindMethod({ method: { structure, name } }, symbol) {
        const owner = this.visibleStructure(structure.name);

        this.context.bind(name, symbol);

        if (owner != null) {
            const methods = this.context.methods.get(owner) ?? new Map();

            this.context.bind(structure, owner);
            this.context.methods.set(owner, methods);
            methods.set(name.name, methods.get(name.name) ?? symbol);
        }
    }

    bindFunctionBody({ node, scope }) {
        this.withUnit(node, () => this.context.withScope(scope, () => {
            this.runRegion(this.context.createFunctionScope(node), node.body?.statements ?? [], () => this.bindParameters(node));
        }));
    }

    bindParameters({ method = null, parameters }) {
        for (const parameter of receivedParameters({ method, parameters })) {
            const symbol = this.context.define(parameter.identifier.name, Kind.PARAMETER, parameter.identifier);

            symbol.isReceiver ||= parameter === method?.receiver;
            this.context.bind(parameter.identifier, symbol);
            this.context.bind(parameter, symbol);
        }
    }

    /** Reasigna la variable visible en la misma función o declara una nueva en el bloque actual. */
    declareTarget(identifier) {
        const { name } = identifier;
        const visible = this.findVisible(name, symbol => symbol.hasKind(Kind.VARIABLE) || symbol.hasKind(Kind.PARAMETER));

        if (visible == null) {
            const declarations = this.region.declarations.get(name) ?? [];

            declarations.push(this.unit);
            this.region.declarations.set(name, declarations);
        }

        this.context.bind(identifier, visible == null
            ? this.context.define(name, Kind.VARIABLE, identifier)
            : visible.addDeclaration(Kind.VARIABLE, identifier));
    }

    /** Busca un símbolo ya declarado entre el bloque actual y su frontera. */
    findVisible(name, accepts = () => true) {
        for (const scope of this.context.currentScope.chainToBoundary) {
            const symbol = scope.resolveOwn(name);

            if (symbol != null && accepts(symbol) && this.isVisible(symbol)) {
                return symbol;
            }
        }

        return null;
    }

    // Lecturas ----------------------------------------------------------------

    /** @param {any[]} [extraNodes] otros nodos que se refieren a lo mismo */
    resolveRead(identifier, extraNodes = []) {
        const symbol = this.findVisible(identifier.name);

        if (symbol != null) {
            this.bindRead(identifier, symbol, extraNodes);
        } else {
            this.region.pendingReads.push({ node: identifier, unit: this.unit, extraNodes, scope: this.context.currentScope });
        }
    }

    bindRead(identifier, symbol, extraNodes) {
        this.context.bind(identifier, symbol);
        extraNodes.forEach(node => this.context.bind(node, symbol));
    }

    // Visitantes ----------------------------------------------------------------

    visitProgram({ structures = [], statements }) {
        this.runRegion(this.context.globalScope, statements, () => this.declareStructures(structures));
    }

    /** Cuerpo de `si`, `sino si`, `sino` o `mientras`: abre un bloque. */
    visitBlock({ statements }) {
        this.context.withScope(this.context.createBlockScope(), () => this.visitStatements(statements));
    }

    visitAssignment({ left, right }) {
        if (left.type === N.ACCESS) {
            // Guardar un valor en una posición usa el arreglo: no lo crea ni declara la variable.
            this.visitAccess(left);
            this.visit(right);
        } else if (left.type === N.IDENTIFIER) {
            this.visit(right);
            this.declareTarget(left);
        } else {
            // `*p = valor` y `p.campo = valor` leen `p`: no la declaran ni la reasignan.
            this.visit(left);
            this.visit(right);
        }
    }

    visitIf({ condition, thenBlock, elseIfBranches, elseBlock }) {
        this.visit(condition);
        this.visit(thenBlock);

        for (const branch of elseIfBranches) {
            this.visit(branch.condition);
            this.visit(branch.block);
        }

        if (elseBlock != null) {
            this.visit(elseBlock);
        }
    }

    visitWhile({ condition, body }) {
        this.visit(condition);
        this.visit(body);
    }

    /** El ciclo abre un ámbito para su variable de control y otro para su cuerpo. */
    visitFor({ initializer, condition, increment, body }) {
        this.context.withScope(this.context.createBlockScope(), () => {
            this.visitMany([initializer, condition, increment, body]);
        });
    }

    visitReturn({ expression }) {
        if (expression != null) {
            this.visit(expression);
        }
    }

    visitRead({ identifiers }) {
        this.visitMany(identifiers);
    }

    visitWrite({ expressions }) {
        this.visitMany(expressions);
    }

    visitFunctionCall({ identifier, arguments: values }) {
        this.resolveRead(identifier);
        this.visitMany(values);
    }

    visitAccess(node) {
        this.resolveRead(node.identifier, [node]);
        this.visitMany(node.indexes);
    }

    visitBinary({ left, right }) {
        this.visit(left);
        this.visit(right);
    }

    visitUnary({ operand }) {
        this.visit(operand);
    }

    visitDereference({ pointer }) {
        this.visit(pointer);
    }

    visitFieldAccess({ object, indexes }) {
        this.visit(object);
        this.visitMany(indexes);
    }

    visitMethodCall({ object, method, arguments: values }) {
        this.visit(object);

        for (const symbol of this.context.methodsFrom(this.unit, method.name)) {
            this.context.bind(method, symbol);
        }

        this.visitMany(values);
    }

    visitGroup({ expression }) {
        this.visit(expression);
    }

    visitArrayExpression({ elements }) {
        this.visitMany(elements);
    }

    visitLeaf() {}
}

function unitOf(node) {
    return node?.location?.sourceId ?? null;
}
