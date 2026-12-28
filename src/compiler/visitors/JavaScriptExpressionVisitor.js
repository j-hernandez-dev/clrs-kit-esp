import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { LibraryModule, MemoryFunctionName as M, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { getStandardLibraryHelp } from "../../standard-library/StandardLibraryHelpCatalog.js";
import { SemanticSymbolKind } from "../../semantic/SemanticSymbol.js";
import { isSynchronousLibraryFunction } from "../../semantic/SynchronousFunctions.js";
import { ValueType } from "../../semantic/ValueTypes.js";
import { DEFAULT_GENERATION_CONTEXT } from "../GenerationContext.js";
import { ASTVisitor } from "../../ast/visitors/ASTVisitor.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import { unwrapGroup } from "../../ast/expressions/GroupExpressionNode.js";
import { describeExpression } from "../../ast/utils/ExpressionText.js";
import { TranspilerError } from "../../errors/TranspilerError.js";
import {
    LANGUAGE_ESCAPE_CHARACTERS
} from "../../language/StringLiteralSemantics.js";
import {
    normalizeJavaScriptIdentifierResolver
} from "../JavaScriptIdentifierResolver.js";
import { OwnershipInstrumentation } from "../runtime/OwnershipInstrumentation.js";

const OPERATOR_MAP = Object.freeze({
    "==": "===",
    "!=": "!==",
    "^": "**"
});

/** Las funciones que guardan un valor en un arreglo, y cuál de sus argumentos es. */
const ARRAY_VALUES = new Map([[S.APPEND, 1], [S.INSERT, 2]]);

/** Expresiones que JavaScript lee como una sola pieza junto a cualquier operador. */
const SINGLE_PIECES = new Set([
    NodeTypes.IDENTIFIER,
    NodeTypes.ACCESS,
    NodeTypes.DEREFERENCE,
    NodeTypes.FIELD_ACCESS,
    NodeTypes.GROUP_EXPRESSION,
    NodeTypes.ARRAY_EXPRESSION,
    NodeTypes.NUMBER_LITERAL,
    NodeTypes.SCIENTIFIC_LITERAL,
    NodeTypes.STRING_LITERAL,
    NodeTypes.BOOLEAN_LITERAL,
    NodeTypes.NULL_LITERAL
]);

/** Lo que se puede calcular dos veces seguidas: da lo mismo, no cambia nada y apenas cuesta. */
const REPEATABLE = new Set([
    NodeTypes.IDENTIFIER, NodeTypes.NUMBER_LITERAL, NodeTypes.BINARY_EXPRESSION, NodeTypes.UNARY, NodeTypes.GROUP_EXPRESSION
]);

function isRepeatable(expression) {
    let isIt = true;

    walkAST(expression, ({ type }) => { isIt &&= REPEATABLE.has(type); });

    return isIt;
}

/**
 * Una posición de un arreglo sin valor, o una función que no retorna nada, da
 * `undefined` en JavaScript. En CLRS no hay otro valor vacío que `NULO`.
 */
function comparesWithNull({ operator, left, right }) {
    return (operator === "==" || operator === "!=") &&
        (isNullLiteral(left) || isNullLiteral(right));
}

function isNullLiteral(node) {
    return node.type === NodeTypes.GROUP_EXPRESSION
        ? isNullLiteral(node.expression)
        : node.type === NodeTypes.NULL_LITERAL;
}

function escapeStringLiteral(value) {
    const source = String(value);
    let result = '"';

    for (let index = 0; index < source.length;) {
        const character = source[index];

        if (character === "\\") {
            let runEnd = index;

            while (source[runEnd] === "\\") {
                runEnd += 1;
            }

            const runLength = runEnd - index;
            const escapeCharacter =
                source[runEnd];

            if (
                runLength === 1 &&
                LANGUAGE_ESCAPE_CHARACTERS
                    .has(escapeCharacter)
            ) {
                result +=
                    "\\" + escapeCharacter;
                index = runEnd + 1;
                continue;
            }

            result += "\\\\".repeat(runLength);
            index = runEnd;
            continue;
        }

        result += escapeLiteralCharacter(
            character
        );
        index += 1;
    }

    return result + '"';
}

function escapeLiteralCharacter(character) {
    switch (character) {
        case '"':
            return '\\"';
        case "\b":
            return "\\b";
        case "\f":
            return "\\f";
        case "\n":
            return "\\n";
        case "\r":
            return "\\r";
        case "\t":
            return "\\t";
        default:
            if (
                character.charCodeAt(0) < 0x20
            ) {
                return (
                    "\\u" +
                    character
                        .charCodeAt(0)
                        .toString(16)
                        .padStart(4, "0")
                );
            }

            return character;
    }
}

/** Una expresión como se escribió, para los mensajes. */
function quoteExpression(node) {
    return JSON.stringify(describeExpression(node));
}

/** Lo que apunta y `*` con ello. */
function describePointer(node) {
    return `${quoteExpression(unwrapGroup(node.pointer))}, ${quoteExpression(node)}`;
}

/** `nodo.campo` sin sus índices: lo que nombra la posición de `nodo.campo[0]`. */
function quoteField({ object, field }) {
    return JSON.stringify(`${describeExpression(object)}.${field.name}`);
}

const isCall = node => node.type === NodeTypes.FUNCTION_CALL || node.type === NodeTypes.METHOD_CALL;

/** Un destino que no es una variable: `nombre[índice]`, `*puntero` o `nodo.campo`. */
export function isMemoryPlace(node) {
    return [NodeTypes.ACCESS, NodeTypes.DEREFERENCE, NodeTypes.FIELD_ACCESS].includes(node.type);
}

/**
 * Emite fragmentos JavaScript para expresiones del AST.
 */
export class JavaScriptExpressionVisitor extends ASTVisitor {

    constructor(options = {}) {
        super();

        // En una función que nunca espera, sus llamadas tampoco.
        this.awaitCalls = true;
        /** Las funciones del programa que nunca esperan; ver `findSynchronousFunctions`. */
        this.synchronousFunctions = new Set();
        this.programKey = options.programKey ?? DEFAULT_GENERATION_CONTEXT.programKey;
        this.gui = null;
        /** Si el programa puede tener punteros, que no se operan ni se comparan como un número. */
        this.usesMemory = false;
        this.ownership = new OwnershipInstrumentation();
        this.locations = null;
        // Al probar un programa gráfico: ver `assembleGuiJavaScript`.
        this.settlesGuiCalls = false;

        this.identifierResolver =
            normalizeJavaScriptIdentifierResolver(
                options.identifierResolver
            );

        this.registerHandlers({
            [NodeTypes.LOGICAL_NOT]:
                this.emitUnary,
            [NodeTypes.UNARY]:
                this.emitUnary,
            [NodeTypes.GROUP_EXPRESSION]:
                this.emitGroup,
            [NodeTypes.BINARY_EXPRESSION]:
                this.emitBinary,
            [NodeTypes.LOGICAL_EXPRESSION]:
                this.emitBinary,
            [NodeTypes.IDENTIFIER]:
                this.emitIdentifier,
            [NodeTypes.FUNCTION_CALL]:
                this.emitFunctionCall,
            [NodeTypes.NUMBER_LITERAL]:
                this.emitLiteral,
            [NodeTypes.SCIENTIFIC_LITERAL]:
                this.emitLiteral,
            [NodeTypes.STRING_LITERAL]:
                this.emitLiteral,
            [NodeTypes.BOOLEAN_LITERAL]:
                this.emitLiteral,
            [NodeTypes.NULL_LITERAL]:
                this.emitLiteral,
            [NodeTypes.ARRAY_EXPRESSION]:
                this.emitArrayExpression,
            [NodeTypes.ACCESS]:
                this.emitAccess,
            [NodeTypes.DEREFERENCE]:
                this.emitDereference,
            [NodeTypes.FIELD_ACCESS]:
                this.emitFieldAccess,
            [NodeTypes.METHOD_CALL]:
                this.emitFunctionCall
        });
    }

    emitUnary(expression) {
        const operator =
            expression.operator === "Not"
                ? "!"
                : expression.operator;

        // Una llamada se emite con `await`, que admite un signo delante.
        return operator + (
            isCall(expression.operand)
                ? this.visit(expression.operand)
                : this.emitPiece(expression.operand)
        );
    }

    /**
     * Pone entre paréntesis lo que JavaScript leería de otra forma. En CLRS,
     * `no a == b` niega la comparación, `-a ^ 2` cambia el signo de la potencia
     * y `- -a` son dos signos; en JavaScript, `!a === b` niega `a`, `-a ** 2` y
     * `await f() ** 2` no son válidos, y `--a` le resta 1 a la variable.
     */
    emitPiece(expression) {
        const emitted = this.visit(expression);

        return SINGLE_PIECES.has(expression.type)
            ? emitted
            : `(${emitted})`;
    }

    emitGroup(expression) {
        return (
            "(" +
            this.visit(expression.expression) +
            ")"
        );
    }

    emitBinary(expression) {
        const { operator, left, right } = expression;

        if (operator === "+" && !this.addsLikeJavaScript(left, right)) {
            return `${this.helper("add")}(${this.visit(left)}, ${this.visit(right)})`;
        }

        const onPointers = this.usesMemory ? this.emitPointerBinary(expression) : null;

        if (onPointers !== null) {
            return onPointers;
        }

        return (
            (operator === "^" ? this.emitPiece(left) : this.visit(left)) +
            ` ${comparesWithNull(expression) ? operator : this.getOperator(operator)} ` +
            this.visit(right)
        );
    }

    /** Si una expresión podría ser un puntero; fuera de un programa con memoria, nunca. */
    mayBePointer(node) {
        const types = this.identifierResolver.semanticModel?.valueTypes;

        return this.usesMemory && (types == null || types.mayBePointer(types.typeOf(node), true));
    }

    /** Una resta o una comparación que podría ser entre punteros, o null si nunca lo es. */
    emitPointerBinary(expression) {
        const { operator, left, right } = expression;
        const [first, second] = [left, right].map(node => this.mayBePointer(node));
        const operands = () => [this.visit(left), this.visit(right)];

        switch (operator) {
            case "-":
                return first || second ? `${this.helper("subtract")}(${operands().join(", ")})` : null;
            case "==":
            case "!=":
                // Con el literal NULO basta la comparación de siempre.
                return first && second && !comparesWithNull(expression)
                    ? `${operator === "!=" ? "!" : ""}${this.helper("isEqual")}(${operands().join(", ")})`
                    : null;
            case "<":
            case ">":
            case "<=":
            case ">=":
                return first && second
                    ? `${this.helper("compare")}(${operands().join(`, "${operator}", `)})`
                    : null;
            default:
                return null;
        }
    }

    /**
     * Si el `+` de JavaScript da lo mismo que el de CLRS: no hay ningún valor que se
     * escriba distinto, como `VERDAD`, al unirlo con una cadena.
     */
    addsLikeJavaScript(left, right) {
        const types = this.identifierResolver.semanticModel?.valueTypes;
        const either = types == null ? ValueType.UNKNOWN : types.typeOf(left) | types.typeOf(right);

        return (either & ~(ValueType.NUMBER | ValueType.STRING)) === 0 ||
            (either & ~(ValueType.NUMBER | ValueType.BOOLEAN | ValueType.NULL)) === 0;
    }

    /** El nombre de una función del runtime en este programa. */
    helper(name) {
        return `${name}_${this.programKey}`;
    }

    /** Quien ya no tiene su bloque no se puede usar, tampoco para compararlo con `NULO`. */
    emitIdentifier(expression) {
        const name = this.identifierResolver.resolve(expression);
        const library = this.namesLibraryFunction(expression) ? getStandardLibraryHelp(expression.name) : null;

        // Guardada en una variable o pasada a otra función, lo que admite sólo se sabe por aquí.
        if (library !== null) {
            return `${this.helper("asValue")}(${name}, ${library.minimum ?? library.parameters.length}, ${library.parameters.length})`;
        }

        return this.ownership.isTransferred(expression)
            ? `${this.helper("present")}(${name}, ${quoteExpression(expression)})`
            : name;
    }

    /** Lo que se usa como puntero: si no sirve, lo explica la operación. */
    emitPointer(node) {
        return node.type === NodeTypes.IDENTIFIER ? this.identifierResolver.resolve(node) : this.visit(node);
    }

    /**
     * Un valor que se guarda en alguna parte: en una variable, en un sitio de la memoria, en un
     * parámetro o en lo que devuelve una función. Un bloque con propiedad no se copia así: sólo
     * vale el que no tiene dueño todavía, como el que da una llamada.
     *
     * @param {any} node
     * @param {{ target?: string, isReturned?: boolean, isArgument?: boolean }} [options]
     * `target`: ver `emitHolder`. `isReturned`: una variable de la función
     * termina ahí, así que entrega lo que tiene.
     */
    emitStored(node, options = {}) {
        if (!this.ownership.mayOwn(node)) { return this.visit(node); }

        switch (node.type) {
            case NodeTypes.FUNCTION_CALL:
            case NodeTypes.METHOD_CALL:
                return this.emitCall(node);
            case NodeTypes.GROUP_EXPRESSION:
                return `(${this.emitStored(node.expression, options)})`;
            case NodeTypes.LOGICAL_EXPRESSION: {
                // Con «o» puede quedar cualquiera de los dos; con «y», un bloque sólo si es el segundo.
                const left = node.operator === "||" ? this.emitStored(node.left, options) : this.visit(node.left);

                return `${left} ${node.operator} ${this.emitStored(node.right, options)}`;
            }
            default: {
                const isLeaving = options.isReturned === true && node.type === NodeTypes.IDENTIFIER && this.ownership.isLocal(node);
                const last = isLeaving ? this.emitPlace(node) : options.target;

                const helper = isLeaving ? "handOver" : options.isArgument === true ? "passed" : "unowned";

                return `${this.helper(helper)}(` +
                    `${[this.emitPointer(node), quoteExpression(node), last].filter(Boolean).join(", ")})`;
            }
        }
    }

    /**
     * La variable de `nombre[índice]`, `nombre.campo` o `*nombre`, o `null` si hay algo más entre
     * medias. Un arreglo normal y un bloque manual no pueden ser dueños de lo que se guarde ahí.
     *
     * @returns {string|undefined} undefined si se guarda en una variable
     */
    emitHolder(place) {
        if (!isMemoryPlace(place)) { return undefined; }

        const holder = {
            [NodeTypes.ACCESS]: ({ identifier, indexes }) => indexes.length === 1 ? identifier : null,
            [NodeTypes.FIELD_ACCESS]: ({ object, indexes }) => indexes.length === 0 ? object : null,
            [NodeTypes.DEREFERENCE]: ({ pointer }) => pointer
        }[place.type](place);

        return holder?.type === NodeTypes.IDENTIFIER ? this.identifierResolver.resolve(holder) : "null";
    }

    /** El lugar de una llamada, para las funciones de la memoria. */
    emitPlace({ location }) {
        return this.locations?.line(location) ?? "null";
    }

    /** Una llamada, a una función o a un método, cuyo resultado se usa y no se guarda. */
    emitFunctionCall(expression) {
        const call = this.emitCall(expression);

        return this.ownership.mayOwn(expression) ? this.ownership.keep(call) : call;
    }

    emitCall(expression) {
        if (expression.type === NodeTypes.METHOD_CALL) { return this.emitMethodCall(expression); }
        if (!expression.identifier) {
            throw new TranspilerError(
                "The function call does not have an identifier",
                expression.location
            );
        }

        // Las que necesitan saber de dónde sale su argumento, no sólo su valor.
        const placeFunction = this.callsLibrary(expression, LibraryModule.MEMORY) ? expression.identifier.name : null;

        if (placeFunction === M.ADDRESS) { return this.emitAddress(expression.arguments[0]); }
        if (placeFunction === M.TRANSFER) { return this.emitTransfer(expression); }

        const callback = this.gui?.callbacks.get(expression);
        const args = (expression.arguments ?? []).map((argument, index) => {
            // `Desplazamiento(Nodo.clave)` recibe la estructura y el nombre del campo.
            const emitted = placeFunction === M.OFFSET
                ? `${this.visit(argument.object)}, ${JSON.stringify(argument.field.name)}`
                : this.emitArgument(expression, index);
            return callback && index === 2
                ? `$clrs$gui$callback(${emitted}, ${callback.synchronous}, ${JSON.stringify(callback.location)})`
                : emitted;
        }).join(", ");

        const name = this.identifierResolver.resolve(
            expression.identifier
        );
        // Qué función contiene una variable sólo se sabe al llamarla.
        const target = this.isVariable(expression.identifier)
            ? `${this.helper("called")}(${name}, ${expression.arguments?.length ?? 0}, ${JSON.stringify(expression.identifier.name)})`
            : name;

        // Las de pruebas y las de memoria necesitan saber desde dónde se las llama, para sus mensajes.
        const origin = this.locations == null ? null
            : placeFunction !== null ? this.emitPlace(expression)
                : this.callsLibrary(expression, LibraryModule.TESTING) ? this.locations.literal(expression.location) : null;
        const call = origin === null ? `${target}(${args})` : `${target}.call(${[origin, args].filter(Boolean).join(", ")})`;

        if (!this.awaitCalls || this.neverWaits(expression)) {
            return call;
        }

        return this.settlesGuiCalls && this.callsLibrary(expression, LibraryModule.GUI)
            ? `await $clrs$gui$settled(${call})`
            : `await ${call}`;
    }

    /** `p.CumplirAnios(2)`: cuál es lo dice, al ejecutar, la estructura a la que apunta `p`. */
    emitMethodCall(expression) {
        const { object, method, arguments: values } = expression;
        const call = `${this.helper("callMethod")}(${[
            this.emitFieldOwner(object), JSON.stringify(method.name), quoteExpression(object), this.emitPlace(expression),
            ...values.map((_, index) => this.emitArgument(expression, index))
        ].join(", ")})`;

        return this.awaitCalls && !this.neverWaits(expression) ? `await ${call}` : call;
    }

    /** Una función del programa recibe el valor; una de biblioteca sólo lo usa, salvo si lo guarda en un arreglo. */
    emitArgument(call, index) {
        const argument = call.arguments[index];

        if (call.type === NodeTypes.FUNCTION_CALL && ARRAY_VALUES.get(call.identifier.name) === index && this.callsLibrary(call, LibraryModule.STANDARD)) {
            return this.emitElement(argument);
        }

        return this.ownership.keepsArguments(call) ? this.emitStored(argument, { isArgument: true }) : this.visit(argument);
    }

    /** Un valor que se guarda en un arreglo normal, que no puede ser dueño de un bloque. */
    emitElement(node) {
        return this.ownership.mayOwn(node) ? `${this.helper("outsideArray")}(${this.visit(node)})` : this.visit(node);
    }

    /** Donde comienza un `para`: si avanza un puntero, no puede ser el dueño de un bloque. */
    emitLoopStart(node) {
        return this.ownership.mayOwn(node) ? this.emitUnshared(node) : this.visit(node);
    }

    emitUnshared(node) {
        return `${this.helper("unshared")}(${this.emitPointer(node)}, ${quoteExpression(unwrapGroup(node))})`;
    }

    neverWaits(expression) {
        const model = this.identifierResolver.semanticModel;
        // Llamar a una función propia también deja pasar a los eventos de un programa gráfico,
        // aunque sólo calcule; no si responde a uno en el acto.
        const synchronous = this.gui?.usage.requiresGui ? this.gui.synchronousFunctions : this.synchronousFunctions;

        if (expression.type === NodeTypes.METHOD_CALL) {
            return model?.methodsNamed(expression.method.name).every(symbol => synchronous.has(symbol)) === true;
        }

        const symbol = model?.getSymbol(expression.identifier);

        return isSynchronousLibraryFunction(symbol) || synchronous.has(symbol);
    }

    /** Un parámetro, o un nombre que recibe algún valor. */
    isVariable(identifier) {
        const symbol = this.identifierResolver.semanticModel?.getSymbol(identifier);

        return symbol != null && (symbol.hasKind(SemanticSymbolKind.VARIABLE) || symbol.hasKind(SemanticSymbolKind.PARAMETER));
    }

    /** ¿Nombra una función de una biblioteca, y no un tipo ni algo del programa que se llama igual? */
    namesLibraryFunction(identifier) {
        const symbol = this.identifierResolver.semanticModel?.getSymbol(identifier);

        return symbol?.library != null && symbol.declarations.length === 0 && getStandardLibraryHelp(identifier.name) !== null;
    }

    /** ¿Llama a una función de esa biblioteca, y no a una propia con su nombre? */
    callsLibrary(expression, library) {
        const symbol = this.identifierResolver.semanticModel?.getSymbol(expression.identifier);

        return symbol?.library === library && symbol.declarations.length === 0;
    }

    /** @returns {() => void} restaura la instrumentación anterior */
    setLocations(locations) {
        const previous = this.locations;

        this.locations = locations;

        return () => { this.locations = previous; };
    }

    emitLiteral(literal) {
        return this.getLiteral(literal);
    }

    emitArrayExpression(expression) {
        const elements =
            (expression.elements ?? [])
                .map(element => this.emitElement(element))
                .join(", ");

        return `[${elements}]`;
    }

    /** Leer y escribir una posición se comprueba al ejecutar: ver `createValueRules`. */
    emitAccess(expression) {
        const { name, target, indexes, isCell } = this.describeAccess(expression);

        return `${this.helper(isCell ? "readCell" : "readItem")}(${target}, ${indexes}, ${name})`;
    }

    /** Guardar en `nombre[índice]`, en `*puntero` o en `nodo.campo`. */
    emitPlaceWrite(target, value) {
        if (target.type === NodeTypes.DEREFERENCE) {
            return `${this.helper("writePointer")}(${this.emitPointer(target.pointer)}, ${value}, ${describePointer(target)})`;
        }

        if (target.type !== NodeTypes.FIELD_ACCESS || target.indexes.length > 0) { return this.emitIndexedWrite(target, value); }

        const element = this.describeElement(target.object);
        const label = quoteExpression(target.object);

        // `findElement` comprueba la posición antes de calcular el valor, que puede fallar o cambiarlo todo.
        return element !== null && element.isRepeatable
            ? `${this.helper("writeElementField")}(${element.position}, ${this.helper("findElement")}(${element.position}, ${element.name}), ` +
                `${JSON.stringify(target.field.name)}, ${value}, ${label})`
            : `${this.helper("writeField")}(${this.describeField(target)}, ${value}, ${label})`;
    }

    emitDereference(expression) {
        return `${this.helper("readPointer")}(${this.emitPointer(expression.pointer)}, ${describePointer(expression)})`;
    }

    /** `nodo.campo`, o `nodo.campo[índice]`: ahí el campo es un puntero a otro bloque. */
    emitFieldAccess(expression) {
        if (expression.indexes.length > 0) { return this.emitAccess(expression); }

        const element = this.describeElement(expression.object);
        const label = quoteExpression(expression.object);

        return element !== null
            ? `${this.helper("readElementField")}(${element.position}, ${JSON.stringify(expression.field.name)}, ${element.name}, ${label})`
            : `${this.helper("readField")}(${this.describeField(expression)}, ${label})`;
    }

    /**
     * `nombre[índice]`, delante de un punto y con un solo índice, o null. Sus campos se leen y se escriben sin crear
     * antes un puntero al elemento, que en un recorrido serían millones.
     */
    describeElement(object) {
        const node = unwrapGroup(object);

        if (![NodeTypes.ACCESS, NodeTypes.FIELD_ACCESS].includes(node.type) || node.indexes.length !== 1) { return null; }

        const { name, target, indexes } = this.describeAccess(node);

        return { name, position: `${target}, ${indexes}`, isRepeatable: node.type === NodeTypes.ACCESS && isRepeatable(node.indexes[0]) };
    }

    /** La estructura y el nombre del campo, que reciben todas las funciones de los campos. */
    describeField({ object, field }) {
        return `${this.emitFieldOwner(object)}, ${JSON.stringify(field.name)}`;
    }

    /**
     * Lo que va antes del punto. En `nodos[2].clave` y en `(*p).clave` no es un valor, sino
     * un elemento del bloque: una estructura entera no se puede leer.
     */
    emitFieldOwner(object) {
        const node = unwrapGroup(object);

        if (node.type === NodeTypes.DEREFERENCE) {
            return `${this.helper("elementBehind")}(${this.emitPointer(node.pointer)}, ${describePointer(node)})`;
        }

        return node.type === NodeTypes.ACCESS || (node.type === NodeTypes.FIELD_ACCESS && node.indexes.length > 0)
            ? this.emitPosition("elementAt", node)
            : this.emitPointer(node);
    }

    /** Una función que recibe la posición, y no su valor. */
    emitPosition(helper, place) {
        const { name, target } = this.describeAccess(place);

        return `${this.helper(helper)}(${target}, [${this.visitMany(place.indexes).join(", ")}], ${name})`;
    }

    /** `Direccion(datos[2])` recibe la posición, no su valor; la de `*p` es `p`. */
    emitAddress(place) {
        if (place.type === NodeTypes.DEREFERENCE) {
            return this.ownership.mayOwn(place.pointer) ? this.emitUnshared(place.pointer) : this.visit(place.pointer);
        }

        return place.type === NodeTypes.FIELD_ACCESS && place.indexes.length === 0
            ? `${this.helper("addressOfField")}(${this.describeField(place)}, ${quoteExpression(place.object)})`
            : this.emitPosition("addressOf", place);
    }

    /** `Transferir` deja sin bloque la variable, o el sitio, de donde lo toma. */
    emitTransfer(call) {
        const [place] = call.arguments;

        if (place.type === NodeTypes.DEREFERENCE) {
            return `${this.helper("transferPointer")}(${this.emitPointer(place.pointer)}, ${describePointer(place)})`;
        }
        if (place.type === NodeTypes.FIELD_ACCESS && place.indexes.length === 0) {
            return `${this.helper("transferField")}(${this.describeField(place)}, ${quoteExpression(place.object)})`;
        }

        return place.type === NodeTypes.IDENTIFIER
            ? `${this.helper("transfer")}(${this.emitPointer(place)}, ${quoteExpression(place)}, ${this.emitPlace(call)})`
            : this.emitPosition("transferItem", place);
    }

    emitIndexedWrite(expression, value) {
        const { name, target, indexes, isCell } = this.describeAccess(expression);

        return `${this.helper(isCell ? "writeCell" : "writeItem")}(${target}, ${indexes}, ${value}, ${name})`;
    }

    /** `nombre[índice]…` o `nodo.campo[índice]…` */
    describeAccess(expression) {
        const isField = expression.type === NodeTypes.FIELD_ACCESS;

        if (!isField && !expression.identifier) {
            throw new TranspilerError(
                "Array access does not have an identifier",
                expression.location
            );
        }

        const indexes = this.visitMany(expression.indexes ?? []);
        const isCell = indexes.length !== 1;

        return {
            name: isField ? quoteField(expression) : JSON.stringify(expression.identifier.name),
            target: isField
                ? `${this.helper("readField")}(${this.describeField(expression)}, ${quoteExpression(expression.object)})`
                : this.identifierResolver.resolve(expression.identifier),
            indexes: isCell ? `[${indexes.join(", ")}]` : indexes[0],
            isCell
        };
    }

    getOperator(operator) {
        return OPERATOR_MAP[operator] ?? operator;
    }

    getLiteral(literal) {
        switch (literal.type) {
            case NodeTypes.STRING_LITERAL:
                return escapeStringLiteral(literal.value);

            case NodeTypes.BOOLEAN_LITERAL:
                return (
                    literal.value === true ||
                    literal.value === "TRUE"
                )
                    ? "true"
                    : "false";

            case NodeTypes.NULL_LITERAL:
                return "null";

            default:
                return String(literal.value);
        }
    }

    setIdentifierResolver(resolver) {
        const previous =
            this.identifierResolver;

        this.identifierResolver =
            normalizeJavaScriptIdentifierResolver(
                resolver
            );

        return previous;
    }
}
