import { NodeTypes as Type } from "../../src/ast/core/NodeTypes.js";
import { walkAST } from "../../src/ast/visitors/walkAST.js";
import { createSemanticModel } from "../../src/semantic/createSemanticModel.js";
import { SemanticScopeType } from "../../src/semantic/SemanticScope.js";
import { SemanticSymbolKind } from "../../src/semantic/SemanticSymbol.js";
import { withLibraries } from "./LibraryPrograms.js";
import { parseSource } from "./ProgramReader.js";

// Únicamente programas del banco. Ninguna transformación se aplica al editor.
function* blocks(block) {
    yield block.statements;
    for (const node of block.statements) {
        const children = [node.body, node.thenBlock, node.elseBlock];
        for (const branch of node.elseIfBranches ?? []) {
            children.push(branch.block);
        }
        for (const child of children) {
            if (child?.type === Type.BLOCK) {
                yield* blocks(child);
            }
        }
    }
}

const TOKEN = /"(?:\\.|[^"\\])*"|[\p{L}_][\p{L}\p{N}_]*|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[<>=!]=|\S/gu;

/** Las palabras y los signos de una línea, sin contar los comentarios. */
function tokensOf(line) {
    return [...line.replace(/\/\/.*/u, "").matchAll(TOKEN)].map(({ 0: image, index }) =>
        ({ image, startColumn: index + 1, endColumn: index + image.length }));
}

/** Dónde se escribe cada nombre del programa y a qué se refiere. */
function namesOf(tree, model) {
    const names = [];

    walkAST(tree, node => {
        const symbol = node.type === Type.IDENTIFIER ? model.getSymbol(node) : null;

        if (symbol != null) { names.push({ node, symbol, name: node.name, location: node.location }); }
    });

    return names;
}

function program(text) {
    const source = withLibraries(text);
    const { ast } = parseSource(source);
    const model = createSemanticModel(ast);
    const lines = source.split("\n");
    const fresh = stem => {
        const used = new Set(lines.flatMap(tokensOf).map(token => token.image));
        let name = stem;
        while (used.has(name)) {
            name += "_";
        }
        return name;
    };
    return { ast, model, lines, fresh };
}

function renameLocal({ ast, model, lines, fresh }, fn) {
    const first = namesOf(fn.body, model).find(({ symbol }) =>
        symbol.scope.type !== SemanticScopeType.GLOBAL && symbol.kind === SemanticSymbolKind.VARIABLE);
    if (!first) {
        return null;
    }
    const next = [...lines];
    const name = fresh("auxLocal");
    // El inicializador y el incremento sintético de «para» pueden señalar
    // el mismo token. Editarlo una sola vez y de derecha a izquierda.
    const locations = new Map();
    for (const { symbol, location } of namesOf(ast, model)) {
        if (symbol === first.symbol) {
            locations.set(location.startLine + ":" + location.startColumn, location);
        }
    }
    for (const location of [...locations.values()].sort((a, b) => b.startColumn - a.startColumn)) {
        const { startLine, startColumn, endColumn } = location;
        const line = next[startLine - 1];
        if (line.slice(startColumn - 1, endColumn) !== first.name) {
            throw new Error("La referencia semántica no corresponde al token que se va a renombrar.");
        }
        next[startLine - 1] = line.slice(0, startColumn - 1) + name + line.slice(endColumn);
    }
    return next.join("\n");
}

// La ubicación del AST de un ciclo puede terminar sobre el DEDENT siguiente.
// Tomar la extensión real del bloque, incluidas las ramas «sino».
function endOfStatement(lines, node) {
    const { startLine, startColumn } = node.location;
    let end = startLine;
    while (end < lines.length) {
        const text = lines[end];
        const column = text.search(/\S/u) + 1;
        if (column > 0 && column <= startColumn &&
            !(node.type === Type.IF_STATEMENT && column === startColumn && /^\s*sino\b/u.test(text))) {
            break;
        }
        end += 1;
    }
    return end;
}

function rewriteStatement({ lines, fresh }, node, rule) {
    const { startLine, startColumn } = node.location;
    const line = lines[startLine - 1];
    const pad = line.slice(0, startColumn - 1);
    const header = tokensOf(line);
    // Sólo cabeceras simples de una línea, sin trasladar comentarios.
    if (header.length < 2 || pad.trim() || header.at(-1).endColumn !== line.trimEnd().length) {
        return null;
    }
    const body = line.slice(header[1].startColumn - 1);
    const result = [...lines];
    if (rule === "return-temporary" && node.type === Type.RETURN_STATEMENT && node.expression) {
        const temporary = fresh("auxRetorno");
        result.splice(startLine - 1, 1, pad + temporary + " = " + body, pad + "retornar " + temporary);
    } else if (rule === "for-while" && node.type === Type.FOR_STATEMENT) {
        const divider = header.findIndex(token => ["hasta", "bajahasta"].includes(token.image));
        if (divider < 4 || !header[divider + 1] || header.some(t => t.image === "paso")) {
            return null;
        }
        const variable = node.initializer.left.name;
        const initial = line.slice(header[3].startColumn - 1, header[divider].startColumn - 1).trim();
        const bound = line.slice(header[divider + 1].startColumn - 1);
        const increment = node.increment.right;
        const indent = lines[node.body.statements[0].location.startLine - 1].match(/^\s*/u)[0];
        result.splice(endOfStatement(lines, node), 0,
            indent + variable + " = " + variable + " " + increment.operator + " " + increment.right.value);
        result.splice(startLine - 1, 1, pad + variable + " = " + initial,
            pad + "mientras " + variable + " " + node.condition.operator + " (" + bound + ")");
    } else if (node.type === Type.IF_STATEMENT || node.type === Type.WHILE_STATEMENT) {
        const keyword = pad + header[0].image + " ";
        if (rule === "guard-identity") {
            result[startLine - 1] = keyword + "VERDAD y (" + body + ")";
        } else if (rule === "reverse-comparison") {
            const inverse = { "<": ">", ">": "<", "<=": ">=", ">=": "<=", "==": "==", "!=": "!=" };
            // No invertir llamadas ni accesos: podrían tener efectos o fallar.
            const pure = item => [Type.IDENTIFIER, Type.NUMBER_LITERAL].includes(item?.type);
            const { left, right, operator } = node.condition;
            if (header.length !== 4 || !pure(left) || !pure(right) || !Object.hasOwn(inverse, operator)) {
                return null;
            }
            result[startLine - 1] = keyword + header[3].image + " " + inverse[operator] + " " + header[1].image;
        } else {
            return null;
        }
    } else {
        return null;
    }
    return result.join("\n");
}

export const TRANSFORMATIONS = Object.freeze([
    "rename-local", "return-temporary", "reverse-comparison", "guard-identity", "for-while"
]);

export function generateTransformations({ source, functionName, rewriteFunction = functionName }, rules = TRANSFORMATIONS) {
    const context = program(source);
    const fn = context.ast.statements.find(item =>
        item.type === Type.FUNCTION_DECLARATION && item.identifier.name === rewriteFunction);
    if (!fn) {
        throw new Error("No existe la función a transformar " + rewriteFunction);
    }
    const statements = [...blocks(fn.body)].flat();
    const transformations = [];
    for (const rule of rules) {
        if (!TRANSFORMATIONS.includes(rule)) {
            throw new RangeError("Transformación desconocida: " + rule);
        }
        let variant = null;
        if (rule === "rename-local") {
            variant = renameLocal(context, fn);
        } else {
            for (const node of statements) {
                variant = rewriteStatement(context, node, rule);
                if (variant != null) {
                    break;
                }
            }
        }
        if (variant != null && variant !== source) {
            transformations.push({ rule, source: variant });
        }
    }
    return transformations;
}

// Reducción estructural por grupos de sentencias hermanas. No borrar sólo
// la cabecera de un bucle ni asociar un «sino» al condicional equivocado.
export function* smallerPrograms(source, functionName) {
    const { ast, lines, model } = program(source);
    const names = namesOf(ast, model);
    const declarations = names.filter(({ node, symbol }) => symbol.declarations[0]?.node === node);
    const getReferences = symbol => names.filter(item => item.symbol === symbol && !declarations.includes(item));
    const exits = [];
    for (const fn of ast.statements.filter(node => node.type === Type.FUNCTION_DECLARATION)) {
        const symbol = model.getSymbol(fn.identifier);
        const end = endOfStatement(lines, fn);
        if (getReferences(symbol).some(ref =>
            ref.location.startLine > fn.location.startLine && ref.location.startLine <= end)) {
            // No borrar el caso base ni la rama que lo contiene.
            for (const node of [...blocks(fn.body)].flat()) {
                if (node.type === Type.RETURN_STATEMENT) {
                    exits.push(node);
                }
            }
        }
    }
    for (const statements of blocks(ast)) {
        for (let count = Math.ceil(statements.length / 2); count >= 1; count = Math.floor(count / 2)) {
            if (count === statements.length) {
                continue;
            }
            for (let i = 0; i + count <= statements.length; i += 1) {
                if (statements.slice(i, i + count).some(node =>
                    node.type === Type.FUNCTION_DECLARATION && node.identifier.name === functionName)) {
                    continue;
                }
                const start = statements[i].location.startLine - 1;
                const end = endOfStatement(lines, statements[i + count - 1]);
                // «s = s + 1» podría volverse la primera declaración de s
                // al borrar «s = 0». No perder bindings que aún se usan.
                const removed = item => item.location.startLine > start && item.location.startLine <= end;
                if (exits.some(removed) || declarations.some(item => removed(item) &&
                    getReferences(item.symbol).some(use => !removed(use)))) {
                    continue;
                }
                yield [...lines.slice(0, start), ...lines.slice(end)].join("\n");
            }
        }
    }
}
