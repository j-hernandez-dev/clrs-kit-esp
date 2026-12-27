import { readFileSync } from "node:fs";

/**
 * El color de cada carácter según la gramática TextMate de la extensión, sin VS Code.
 * Entiende lo que usa esa gramática: `match`, `begin` y `end`, capturas e `include`.
 */

const grammar = JSON.parse(readFileSync(new URL("../../extension/syntaxes/clrs.tmLanguage.json", import.meta.url), "utf8"));
const expressions = new Map();

/** @returns {Array<string[]>} los nombres de cada carácter del texto, del más general al más preciso */
export function readScopes(source) {
    const scopes = [];
    let stack = [{ patterns: grammar.patterns, end: null, name: null }];

    for (const line of source.split("\n")) {
        const names = Array.from({ length: line.length }, () => []);
        let position = 0;

        for (;;) {
            const state = stack.at(-1);
            const found = findNext(line, position, state);
            const until = found?.match.index ?? line.length;

            paint(names, position, until, [state.name]);
            if (found == null) { break; }

            const { match, rule } = found;
            const after = match.index + match[0].length;

            if (rule == null) {
                paint(names, match.index, after, [state.name, state.endName]);
                stack = stack.slice(0, -1);
            } else {
                paint(names, match.index, after, [state.name, rule.name, rule.beginCaptures?.[0].name]);
                for (const [group, { name }] of Object.entries(rule.captures ?? {})) {
                    if (match.indices[group] != null) { paint(names, ...match.indices[group], [name]); }
                }
                if (rule.begin != null) {
                    stack = [...stack, { name: rule.name, end: rule.end, endName: rule.endCaptures?.[0].name, patterns: rule.patterns ?? [] }];
                }
            }
            position = after;
            // Una regla que no consume nada, como el final de la línea, sólo cierra.
            if (match[0] === "" && rule != null) { throw new Error(`«${rule.match}» no consume nada.`); }
        }

        scopes.push(...names, []);
    }

    return scopes.slice(0, -1);
}

/** La regla que empieza antes; con la misma posición, el cierre y después la primera de la lista. */
function findNext(line, position, { end, patterns }) {
    let best = null;

    for (const candidate of [...(end == null ? [] : [{ rule: null, pattern: end }]),
        ...expand(patterns).map(rule => ({ rule, pattern: rule.match ?? rule.begin }))]) {
        const match = execute(candidate.pattern, line, position);

        if (match != null && (best == null || match.index < best.match.index)) { best = { match, rule: candidate.rule }; }
    }

    return best;
}

function expand(patterns) {
    return patterns.flatMap(rule => {
        if (rule.include == null) { return [rule]; }

        const target = grammar.repository[rule.include.slice(1)];

        if (target == null) { throw new Error(`La gramática no define ${rule.include}.`); }

        return expand(target.patterns);
    });
}

function execute(pattern, line, position) {
    if (!expressions.has(pattern)) { expressions.set(pattern, new RegExp(pattern, "dgu")); }

    const expression = expressions.get(pattern);

    expression.lastIndex = position;

    return expression.exec(line);
}

function paint(names, start, end, added) {
    for (let index = start; index < end; index += 1) { names[index].push(...added.filter(name => name != null)); }
}
