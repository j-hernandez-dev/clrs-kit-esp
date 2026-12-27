import { indentationWidth, isEmptyFunctionHeader } from "../../lexer/Indentation.js";
import {
    Dot, Else, For, Identifier, If, LParen, NumberLiteral, StringLiteral, UnterminatedBlockComment, UnterminatedString, While
} from "../../lexer/tokens/Index.js";
import { isAssignment, isField, readCalls, readParameters, readStatements } from "./SourceStatements.js";

export const NameKind = Object.freeze({
    FUNCTION: "function",
    VARIABLE: "variable",
    PARAMETER: "parameter",
    STRUCTURE: "structure",
    FIELD: "field"
});

/**
 * @typedef {object} SourceName un nombre que declara el programa
 * @property {string} name
 * @property {string} kind uno de `NameKind`
 * @property {string[]} parameters los de una función, con sus `[]`
 * @property {string} [label] un parámetro con sus `[]`
 * @property {SourceName} [owner] la función de un parámetro, o la estructura de un campo
 * @property {SourceName[]} [fields] los de una estructura
 * @property {string} [valueType] el tipo de un campo
 * @property {string} [file] el archivo incluido que lo declara
 * @property {import("chevrotain").IToken} token dónde se declara
 * @property {number} statement la instrucción que lo declara
 */

/**
 * Un documento leído por sus símbolos: qué nombres declara, desde dónde se ven y
 * qué llamadas contiene. Responde igual con errores que sin ellos, así que es lo
 * que usa el editor mientras se escribe.
 *
 * Sigue las reglas de ámbito del análisis semántico (ver `SemanticBinder`), y la
 * sangría decide dónde termina cada bloque. Las posiciones empiezan en 1.
 */
export class SourceReading {
    #lines;
    #comments;
    #program;

    /**
     * @param {string} sourceCode
     * @param {Iterable<SourceName>} [included] los nombres de los archivos que incluye
     */
    constructor(sourceCode, included = []) {
        const { lines, tokens, comments, statements } = readStatements(sourceCode);

        this.tokens = tokens;
        this.statements = statements;
        this.#lines = lines;
        this.#comments = comments;
        this.#program = new Scope(new Scope(null, 0, null, included), 0, null);
        this.#readNames();
    }

    /** Los nombres globales que declara este documento. */
    get globals() {
        return [...this.#program.names.values()];
    }

    /** Todas las llamadas del documento, en orden. */
    get calls() {
        return this.statements
            .filter(statement => statement.declares == null)
            .flatMap(({ tokens }) => readCalls(tokens).calls);
    }

    /** La llamada que se está escribiendo en una posición, o null. */
    callAt(position) {
        const statement = this.statements[this.#indexBefore(position)];

        return statement == null
            ? null
            : readCalls(statement.tokens.filter(token => startsBefore(token, position))).open.at(-1) ?? null;
    }

    /** La palabra de una posición, también si el cursor está justo después. */
    wordAt(position) {
        const next = countWhile(this.tokens, token => !startsAfter(token, position));

        return [this.tokens[next - 1], this.tokens[next - 2]].find(token =>
            token != null && /^[A-Za-z_]/u.test(token.image) && token.startLine === position.line &&
            position.column >= token.startColumn && position.column <= token.endColumn + 1) ?? null;
    }

    /** Si después de una palabra vienen los paréntesis de su llamada. */
    hasArguments(word) {
        const next = this.tokens[countWhile(this.tokens, token => token.startOffset <= word.startOffset)];

        return next?.tokenType === LParen && next.startLine === word.startLine;
    }

    /** Si una palabra empieza una línea que sólo es `Nombre(a, b)`: una llamada o el encabezado de una función. */
    isHeader(word) {
        const { tokens } = this.#statementOf(word);

        return tokens[0] === word &&
            readParameters(tokens)?.length === readCalls(tokens).calls[0]?.arguments.length;
    }

    /** Si una posición está dentro de un comentario o de una cadena: ahí no hay código. */
    isText(position) {
        const token = this.tokens[countWhile(this.tokens, item => startsBefore(item, position)) - 1];
        const comment = this.#comments[countWhile(this.#comments, item => startsBefore(item, position)) - 1];
        // Un comentario sin cerrar llega hasta el final del documento.
        const covers = item => item != null &&
            (item.tokenType === UnterminatedBlockComment || !endsBefore(item, position));

        if (covers(comment) || (covers(token) && TEXT_TOKENS.has(token.tokenType)) ||
            (token?.tokenType === UnterminatedString && token.startLine === position.line)) {
            return true;
        }

        // Entre dos símbolos, `//` sólo puede empezar un comentario.
        const from = Math.max(0, ...[token, comment]
            .filter(item => item?.endLine === position.line)
            .map(item => item.endColumn));

        return this.#lines[position.line - 1]?.slice(from, position.column - 1).includes("//") ?? false;
    }

    /** Si un símbolo es el nombre de un campo: lo que sigue a un punto o empieza una línea de una estructura. */
    isFieldName(token) {
        return this.#tokenBefore(token)?.tokenType === Dot || this.#statementOf(token).field?.token === token;
    }

    /**
     * Los campos que se pueden escribir en una posición, o null si no va detrás de un
     * punto. Detrás del de un número van sus decimales: ninguno.
     */
    fieldsAt(position) {
        const word = this.wordAt(position);
        const dot = word === null
            ? this.tokens[countWhile(this.tokens, token => startsBefore(token, position)) - 1]
            : this.#tokenBefore(word);

        if (dot?.tokenType !== Dot || dot.startLine !== position.line) {
            return null;
        }

        const owner = this.#tokenBefore(dot);
        const name = owner?.tokenType === Identifier ? this.find(owner) : null;

        return owner?.tokenType === NumberLiteral ? []
            : (name?.kind === NameKind.STRUCTURE ? [name] : this.structures).flatMap(({ fields }) => fields);
    }

    /** Si lo que se escribe en una posición es el tipo de un campo. */
    expectsFieldType(position) {
        const { tokens = [] } = this.statements[this.#indexBefore(position)] ?? {};

        return isField(tokens) && tokens[1].startLine === position.line && startsBefore(tokens[1], position);
    }

    /** Las estructuras que se pueden usar, con los campos de cada una. */
    get structures() {
        return [...this.#program.names.values(), ...this.#program.parent.names.values()]
            .filter(({ kind }) => kind === NameKind.STRUCTURE);
    }

    /** Los campos con un nombre: puede haber uno en cada estructura. */
    fieldsNamed(name) {
        return this.structures.flatMap(({ fields }) => fields).filter(field => field.name === name);
    }

    /** Si un símbolo es el nombre al que su instrucción da un valor. */
    isAssigned(token) {
        return this.#statementOf(token).target?.token === token;
    }

    /**
     * @returns {SourceName|null} a qué nombre del programa se refiere un símbolo. Un campo
     * puede ser de varias estructuras: ver `fieldsNamed`.
     */
    find(token) {
        const statement = this.#statementOf(token);

        if (this.isFieldName(token)) {
            return statement.field?.token === token ? statement.field : this.fieldsNamed(token.image)[0] ?? null;
        }

        if (statement.target?.token === token) {
            return statement.target.name;
        }

        if (statement.declares != null) {
            return token === statement.tokens[0]
                ? statement.declares
                : statement.body?.names.get(token.image) ?? null;
        }

        return this.#lookUp(token.image, scopeWithin(statement), statement.index);
    }

    /**
     * Los nombres que se pueden usar en una posición, del ámbito más cercano al
     * más lejano. `local` distingue los de la función actual.
     *
     * @returns {Array<{ name: SourceName, local: boolean }>}
     */
    visibleAt(position) {
        const { scope, index } = this.#placeAt(position);
        const visible = new Map();

        for (let current = scope; current != null; current = current.parent) {
            const isOwn = current.region === scope.region;

            for (const name of current.names.values()) {
                const exists = isOwn
                    ? name.kind !== NameKind.VARIABLE || name.statement < index
                    // La función asigna ese nombre: el de fuera no se puede leer en ella.
                    : scope.region === this.#program || !scope.region.assigned.has(name.name);

                if (exists && !visible.has(name.name)) {
                    visible.set(name.name, { name, local: isOwn && scope.region !== this.#program });
                }
            }
        }

        return [...visible.values()];
    }

    /** La función que se declara en una línea o la más cercana que la contiene, o null. */
    functionAt(line) {
        const statement = this.statements[
            countWhile(this.statements, ({ tokens: [first] }) => first.startLine <= line) - 1];

        return statement?.declares?.kind === NameKind.STRUCTURE
            ? null
            : statement?.declares ?? statement?.scope.region.owner ?? null;
    }

    #readNames() {
        const open = [{ scope: this.#program, indent: 0 }];

        for (const statement of this.statements) {
            const levels = open.length;

            while (open.length > 1 && statement.indent < open.at(-1).indent) {
                open.pop();
            }

            if (statement.indent > open.at(-1).indent) {
                const header = this.statements[statement.index - 1];

                // Una sangría que no abre la instrucción anterior es un error: sigue el mismo bloque.
                open.push({
                    indent: statement.indent,
                    scope: open.length === levels && header != null
                        ? this.#openStructure(header, statement) ?? this.#openBody(header, statement.indent)
                        : open.at(-1).scope
                });
            }

            statement.scope = open.at(-1).scope;
            this.#readStatement(statement);
        }
    }

    #readStatement(statement) {
        const { tokens, scope } = statement;
        const [first, second, third] = tokens;

        if (scope.structure != null) {
            // Mientras se escribe, una línea puede no ser todavía un campo.
            if (isField(tokens)) {
                statement.field = {
                    name: first.image, kind: NameKind.FIELD, token: first, statement: statement.index, parameters: [],
                    owner: scope.structure, valueType: third?.image ?? ""
                };
                scope.structure.fields.push(statement.field);
            }
        } else if (first.tokenType === For) {
            // La variable de control pertenece al ciclo, también en el encabezado.
            statement.body = new Scope(scope, statement.indent + 1, scope.region);

            if (second?.tokenType === Identifier) {
                statement.target = { token: second, name: this.#assign(second, statement.body, statement) };
            }
        } else if (isAssignment(tokens)) {
            statement.target = { token: first, name: this.#assign(first, scope, statement) };
        } else if (isEmptyFunctionHeader(this.#lines, first.startLine, tokens.at(-1).endLine)) {
            this.#openBody(statement, statement.indent + 1);
        }
    }

    /** El cuerpo de una estructura: un nombre solo en su línea y, debajo, un campo. Si no lo es, null. */
    #openStructure(header, { tokens, indent }) {
        const [token] = header.tokens;

        if (header.scope !== this.#program || header.tokens.length !== 1 || token.tokenType !== Identifier || !isField(tokens)) {
            return null;
        }

        const structure = {
            name: token.image, kind: NameKind.STRUCTURE, token, statement: header.index, parameters: [], fields: []
        };

        // De dos con el mismo nombre vale la primera; la segunda es un error.
        if (!header.scope.names.has(structure.name)) {
            header.scope.names.set(structure.name, structure);
        }

        header.declares = structure;
        header.body = new Scope(header.scope, indent, header.scope.region);
        header.body.structure = structure;

        return header.body;
    }

    /** El ámbito del bloque que sigue a un encabezado; sin encabezado, el mismo. */
    #openBody(header, indent) {
        const parameters = readParameters(header.tokens);

        if (parameters != null) {
            header.declares = this.#declareFunction(header, parameters);
            header.body = functionBody(header, parameters, indent);
        } else if (BLOCK_WORDS.has(header.tokens[0].tokenType)) {
            header.body = new Scope(header.scope, indent, header.scope.region);
        } else if (header.body == null) {
            return header.scope;
        }

        header.body.indent = indent;
        return header.body;
    }

    #declareFunction({ tokens: [token], scope, index }, parameters) {
        const known = scope.names.get(token.image);
        const declared = {
            name: token.image, kind: NameKind.FUNCTION, token, statement: index,
            parameters: parameters.map(({ label }) => label)
        };

        if (known == null) {
            scope.names.set(token.image, declared);
            return declared;
        }

        // Una variable con el nombre de una función del mismo bloque es la función.
        return known.kind === NameKind.FUNCTION ? declared : Object.assign(known, declared);
    }

    /** Reasigna la variable visible en la misma función o declara una nueva en el bloque. */
    #assign(token, scope, { index }) {
        const name = token.image;

        for (let current = scope; current !== scope.region.parent; current = current.parent) {
            const known = current.names.get(name);

            if (known != null && known.kind !== NameKind.FUNCTION) {
                return known;
            }
        }

        const known = scope.names.get(name) ?? (scope.region === this.#program ? this.#program.parent.names.get(name) : null);

        if (known != null) {
            return known;
        }

        const declared = { name, kind: NameKind.VARIABLE, token, statement: index, parameters: [] };

        scope.names.set(name, declared);
        scope.region.assigned.add(name);
        return declared;
    }

    /** Busca hacia fuera. Una variable que su función asigna más adelante es local, no la de fuera. */
    #lookUp(name, scope, index) {
        let later = null;

        for (let current = scope; current != null; current = current.parent) {
            const found = current.names.get(name);

            if (found == null) {
                continue;
            }

            if (current.region !== scope.region) {
                return later ?? found;
            }

            if (found.kind !== NameKind.VARIABLE || found.statement < index) {
                return found;
            }

            later ??= found;
        }

        return later;
    }

    /** El ámbito de una posición y la instrucción que se escribe en ella. */
    #placeAt(position) {
        const index = this.#indexBefore(position);
        const statement = this.statements[index];

        if (statement == null) {
            return { scope: this.#program, index: 0 };
        }

        if (position.line <= statement.tokens.at(-1).endLine) {
            return { scope: scopeWithin(statement), index };
        }

        // Una línea en blanco pertenece al bloque que indica su sangría.
        const indent = indentationWidth(this.#lines[position.line - 1]?.slice(0, position.column - 1) ?? "");
        let scope = this.#bodyAt(statement, indent) ?? statement.scope;

        while (scope.indent > indent) {
            scope = scope.parent;
        }

        return { scope, index: index + 1 };
    }

    /** El cuerpo que empieza debajo de un encabezado, aunque todavía no tenga instrucciones. */
    #bodyAt(statement, indent) {
        if (indent <= statement.indent) {
            return null;
        }

        if (statement.body != null) {
            return statement.body.indent <= indent ? statement.body : null;
        }

        const parameters = readParameters(statement.tokens);

        return parameters == null ? null : functionBody(statement, parameters, indent);
    }

    /** El símbolo anterior a otro, o undefined. */
    #tokenBefore(token) {
        return this.tokens[countWhile(this.tokens, item => item.startOffset < token.startOffset) - 1];
    }

    #statementOf(token) {
        return this.statements[
            countWhile(this.statements, ({ tokens: [first] }) => first.startOffset <= token.startOffset) - 1];
    }

    #indexBefore(position) {
        return countWhile(this.statements, ({ tokens: [first] }) => startsBefore(first, position)) - 1;
    }
}

const BLOCK_WORDS = new Set([Else, If, While]);
const TEXT_TOKENS = new Set([StringLiteral, UnterminatedString]);

/** Un bloque; `region` es la función o el programa al que pertenece. */
class Scope {
    names = new Map();
    /** Lo que asigna una función en cualquiera de sus bloques. */
    assigned = new Set();
    /** La estructura de la que este bloque tiene los campos, o null. */
    structure = null;

    constructor(parent, indent, region, names = []) {
        this.parent = parent;
        this.indent = indent;
        this.region = region ?? this;

        for (const name of names) {
            this.names.set(name.name, name);
        }
    }
}

function functionBody(header, parameters, indent) {
    const owner = header.declares ?? { name: header.tokens[0].image };
    const body = new Scope(header.scope, indent, null, parameters.map(({ token, label }) => ({
        name: token.image, kind: NameKind.PARAMETER, token, label, owner, statement: header.index, parameters: []
    })));

    body.owner = owner;
    return body;
}

/** El ámbito en que se leen los nombres de una instrucción: en un `para`, el del ciclo. */
function scopeWithin({ tokens: [first], scope, body }) {
    return first.tokenType === For ? body : scope;
}

/** Cuántos elementos del comienzo cumplen una condición, en una lista ordenada. */
function countWhile(items, accepts) {
    let low = 0;
    let high = items.length;

    while (low < high) {
        const middle = (low + high) >> 1;

        if (accepts(items[middle])) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }

    return low;
}

function startsBefore(token, { line, column }) {
    return token.startLine < line || (token.startLine === line && token.startColumn < column);
}

function startsAfter(token, { line, column }) {
    return token.startLine > line || (token.startLine === line && token.startColumn > column);
}

function endsBefore(token, { line, column }) {
    return token.endLine < line || (token.endLine === line && token.endColumn < column);
}
