// Los pasos y las paradas de un programa en la 3.0.0, escritos como los compara el SDK.
//
// El programa cree que escribe su traza y que lee las órdenes del editor en unos archivos. Aquí las recibe de memoria, en
// cuanto se detiene, así que no hay esperas y el resultado es siempre el mismo.
import { BreakpointExpressionCompiler } from "../../test/reference/debug/BreakpointExpressionCompiler.js";
import { findDebugStatements, findDeclaredFunctions } from "../../src/compiler/runtime/DebugStatements.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { pick } from "../../test/support/RandomPrograms.js";

/**
 * @typedef {{
 *   stopOnEntry: boolean, orders: string[],
 *   breakpoints: { id: number, line: number, file?: string, condition?: string, hitCondition?: string, logMessage?: string }[]
 * }} DebugSession
 * Lo que pide quien depura. Cada vez que el programa se detiene recibe la orden siguiente. Al acabarse, sigue hasta el
 * final sin puntos de interrupción.
 */

const IMPORT = "import { appendFileSync, openSync, readFileSync } from 'node:fs';";
const WAIT = /(Atomics\.wait\([^)]*?)25(\s*\))/u;

/** `end` es siempre lo último que se escribe en la traza. */
const DOUBLES = `
import { writeFileSync as save$ } from "node:fs";
const session$ = JSON.parse(process.env.CLRS_SESSION ?? "null");
const events$ = [], orders$ = [], pending$ = [...session$?.orders ?? []];
let sequence$ = 1, clock$ = 0, isStopped$ = false, isFree$ = false;
// Con el reloj parado, el programa ya no vuelve a leer las órdenes.
const performance = { now: () => isFree$ && !isStopped$ ? clock$ : clock$ += 100 };
const openSync = () => 1;
const appendFileSync = (file, text) => {
    events$.push(text);
    if (text.startsWith('{"type":"stopped"')) { isStopped$ = true; }
    if (text.startsWith('{"type":"end"')) { save$(process.env.CLRS_EVENTS, events$.join("")); }
};
const readFileSync = () => {
    if (isStopped$) {
        isStopped$ = false;
        isFree$ = pending$.length === 0;
        sequence$ += 1;
        orders$.push({ sequence: sequence$, command: pending$.shift() ?? "continue" });
    }
    return JSON.stringify({ sequence: sequence$, orders: orders$, breakpoints: isFree$ ? [] : session$.breakpoints, stopOnEntry: session$.stopOnEntry });
};
`;

/** El programa, con la traza y las órdenes en memoria. */
export function prepareFollowing(code) {
    if (!code.includes(IMPORT) || !WAIT.test(code)) { throw new Error("El programa ya no importa así sus archivos."); }

    return code.replace(IMPORT, () => DOUBLES).replace(WAIT, "$10$2");
}

/**
 * Las variables de entorno para seguir un programa.
 *
 * @param {string} file donde quedan sus eventos
 * @param {{ breakpoints: any[], orders: string[], stopOnEntry: boolean }|null} session
 */
export function followingEnvironment(file, session) {
    return {
        CLRS_EVENTS: file, CLRS_TRACE_FILE: "traza",
        ...(session == null ? {} : { CLRS_CONTROL_FILE: "control", CLRS_SESSION: JSON.stringify(session) })
    };
}

/**
 * Los puntos de interrupción como los entiende el programa, y por qué no se admite alguno.
 *
 * @param {DebugSession} session
 * @param {{ ast: any, sources: { rootId: string, ids: readonly string[] }|null }} program
 */
export function compileSession({ stopOnEntry, orders, breakpoints }, { ast, sources }) {
    const compiler = new BreakpointExpressionCompiler();
    const ownFunctions = findDeclaredFunctions(ast);
    const compiled = breakpoints.map(({ id, line, file, condition, hitCondition, logMessage }) => {
        const { ok, value, error } = compiler.compileBreakpoint({ condition, hitCondition, logMessage }, { ownFunctions });

        return { error: ok ? null : error, value: { id, line, ...value, ...(file == null ? {} : { sourceIndex: sources.ids.indexOf(file) }) } };
    });

    return {
        problems: compiled.map(({ error }) => error),
        session: { stopOnEntry, orders, breakpoints: compiled.filter(({ error }) => error == null).map(({ value }) => value) }
    };
}

/** Lo que queda en el archivo de una ejecución, como lo escribe también el SDK. */
export function describeEvents(text, sourceNames = null) {
    const place = location => location == null ? null
        : [sourceNames?.[location.sourceIndex] ?? null, location.startLine, location.startColumn, location.endLine, location.endColumn];
    const variable = ({ name, type, value, indexed = false, target = null, children = [] }) =>
        [name, type, value, indexed, target, children.map(variable)];
    const describe = event => {
        switch (event.type) {
            case "location": return place(event.location);
            case "execution-flow": {
                const { kind, functionName, frameId, parentFrameId = null } = event.flow;

                return [kind, functionName, frameId, parentFrameId, place(event.location)];
            }
            case "truncated": return ["truncated"];
            case "end": return ["end", event.status];
            case "output": return ["output", event.breakpointId, event.category, event.output, place(event.location)];
            case "stopped": return ["stopped", event.reason, place(event.location), event.breakpointIds ?? [], event.text ?? null, state(event.state)];
            default: return null;
        }
    };
    const state = ({ globalLocation, globals, frames, memory }) => [
        place(globalLocation), globals.map(variable),
        frames.map(({ id, name, location, parameters, locals }) => [id, name, place(location), parameters.map(variable), locals.map(variable)]),
        memory == null ? null
            : [memory.variables.map(variable), memory.contents.map(({ indexed, items }) => [indexed, items.map(variable)])]
    ];

    return text.split("\n").filter(line => line !== "").map(line => describe(JSON.parse(line))).filter(event => event != null);
}

const ORDERS = ["stepIn", "stepIn", "stepIn", "stepOver", "stepOver", "stepOut", "continue"];
const HITS = [undefined, undefined, undefined, "2", "> 1", "% 2", "<= 3"];
const NAME = /\b(?!(?:si|sino|para|hasta|bajahasta|paso|mientras|retornar|escribir|leer|incluir|y|o|no|NULO|VERDAD|FALSO)\b)[a-zA-Z_]\w*\b(?!\s*[("])/gu;

/**
 * Una sesión al azar para un programa: avanza, pone puntos en sus líneas y usa sus nombres en las condiciones.
 *
 * @param {Record<string, string>} files @param {() => number} random
 * @returns {DebugSession}
 */
export function createSession(files, random) {
    const lines = Object.entries(files).flatMap(([file, source], index) =>
        [...new Set(findDebugStatements(parseSource(source).ast).map(({ startLine }) => startLine))]
            .map(line => ({ line, ...(index === 0 ? {} : { file }) })));
    const names = [...new Set(Object.values(files).join("\n").replace(/"[^"\n]*"|\/\/.*/gu, " ").match(NAME) ?? ["x"])].slice(0, 60);
    const expression = () => {
        const [first, second] = [pick(random, names), pick(random, names)];

        return pick(random, [
            first, `${first} > 1`, `${first} == NULO`, `${first} + ${second}`, `no ${first}`, `${first} y ${second}`, `${first}[0]`, `Longitud(${first})`,
            `${first} != ${second}`, `ACadena(${first})`, `${first} * 2 - ${second}`, `*${first}`, `${first}.${second}`, `[${first}, ${second}]`,
            `${first} == ${first}`, `(${first} % 3) ^ 2 >= 1 o ${second}`, `${first}[1][0]`, `${first}[0].${second}`, `-${first}`, `Tamano(${first})`
        ]);
    };

    return {
        stopOnEntry: random() < 0.6,
        orders: Array.from({ length: Math.floor(random() * 30) }, () => pick(random, ORDERS)),
        breakpoints: lines.length === 0 ? [] : Array.from({ length: Math.floor(random() * 5) }, (_, index) => {
            const [condition, hitCondition, logMessage] = [
                random() < 0.3 ? expression() : undefined, pick(random, HITS),
                random() < 0.4 ? `aquí {${expression()}} {{}} {${expression()}}` : undefined
            ];

            return {
                id: index + 1, ...pick(random, lines), ...(condition == null ? {} : { condition }), ...(hitCondition == null ? {} : { hitCondition }),
                ...(logMessage == null ? {} : { logMessage })
            };
        })
    };
}
