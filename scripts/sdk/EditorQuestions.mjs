/** Lo que no es igual a propósito: habla de GTK, o cambió con los componentes nuevos y los temas. */
const CHANGED = new Set(["SelectorColor", "BotonMenu", "BarraEstado", "Medidor", "EstablecerTema", "ObtenerTema", "EstablecerModoTema",
    "ObtenerModoTema", "VentanaAplicacion", "Imagen", "Anexar", "Preponer", "Quitar", "MarcarDia", "DesmarcarDia"]);
const NAMES = ["nuevo", "x", "i", "a", "Suma", "Nodo", "si", "y", "este", "Longitud", "Reservar", "Entero32", "1a", "ñu"];

/**
 * Preguntas sobre un programa: unas de todo el documento y otras de lugares al azar.
 *
 * @param {string} text
 * @param {{ integer: (from: number, to: number) => number, pick: <T>(items: readonly T[]) => T }} random
 * @param {number} [places] en cuántos lugares se pregunta
 */
export function chooseQuestions(text, random, places = 4) {
    const lines = text.split(/\r\n|\r|\n/u);
    const whole = { start: { line: 0, character: 0 }, end: { line: lines.length, character: 0 } };
    const questions = [
        ["publishDiagnostics", {}], ["semanticTokens/full", {}], ["inlayHint", { range: whole }], ["documentSymbol", {}], ["documentLink", {}],
        ["formatting", { options: { tabSize: random.pick([1, 2, 4, 8]), insertSpaces: random.integer(0, 3) > 0 } }],
        ["codeAction", { range: whole, context: { diagnostics: [] } }]
    ];

    for (let index = 0; index < places; index += 1) {
        const position = choosePosition(lines, random);

        questions.push(["completion", { position }], ["hover", { position }], ["signatureHelp", { position }], ["definition", { position }],
            ["references", { position, context: { includeDeclaration: random.integer(0, 1) === 1 } }], ["prepareRename", { position }],
            ["rename", { position, newName: chooseName(text, random) }], ["prepareCallHierarchy", { position }]);
    }

    return questions.map(([name, params]) => ({ method: `textDocument/${name}`, params }));
}

/** Casi siempre, donde empieza o termina una palabra. */
function choosePosition(lines, random) {
    const line = random.integer(0, lines.length - 1);
    const ends = [...lines[line].matchAll(/\b/gu)].map(({ index }) => index);
    const character = ends.length > 0 && random.integer(0, 4) > 0 ? random.pick(ends) : random.integer(0, lines[line].length);

    return { line, character };
}

function chooseName(text, random) {
    return random.integer(0, 1) === 0 ? random.pick(NAMES) : random.pick(text.match(/[A-Za-z_]\w*/gu) ?? NAMES);
}

/**
 * Una respuesta lista para comparar: sin lo que es distinto a propósito y con las claves en el mismo orden.
 *
 * @param {string} method
 * @param {any} answer
 * @param {string} uri la del documento
 */
export function normalizeAnswer(method, answer, uri) {
    switch (method) {
        case "textDocument/completion":
            // Lo que hay en una carpeta se comprueba aparte: estos archivos no están en el disco.
            return sortKeys(answer.filter(({ label, kind }) => !CHANGED.has(label) && (![FILE, FOLDER].includes(kind) || /^\.\.?\/$/u.test(label)))
                // El orden lo pone el editor.
                .sort((left, right) => order(left.sortText ?? left.label, right.sortText ?? right.label)));
        case "textDocument/references":
            return sortItems(answer);
        case "textDocument/hover":
            return CHANGED.has(/^```\S+\n(\w+)\(/u.exec(answer?.contents.value ?? "")?.[1]) ? null : sortKeys(answer);
        case "textDocument/signatureHelp":
            return CHANGED.has(answer?.signatures[0].label.split("(")[0]) ? null : sortKeys(answer);
        case "textDocument/publishDiagnostics":
            // La 3.0.0 sólo enseñaba los lugares relacionados si el programa tenía varios archivos.
            return sortKeys(answer.map(({ relatedInformation = [], ...rest }) =>
                ({ ...rest, relatedInformation: relatedInformation.filter(({ location }) => location.uri !== uri) })));
        case "textDocument/prepareCallHierarchy":
            // La 3.0.0 no decía a quién llama el nivel principal.
            return sortKeys(answer?.map(({ item, incoming, outgoing }) =>
                ({ item, incoming: sortItems(incoming), outgoing: item.kind === MODULE ? [] : sortItems(outgoing) })) ?? null);
        default:
            return sortKeys(answer);
    }
}

const MODULE = 2;
const FILE = 17;
const FOLDER = 19;
/** Lo que decía la biblioteca gráfica de la preparación de GTK. */
const ABOUT_GTK = / Al ejecutar(?:lo| un programa que la incluye) se prepara GTK[^.]*\./gu;
const order = (left, right) => left < right ? -1 : left > right ? 1 : 0;

const sortItems = items => sortKeys(items).sort((left, right) => order(JSON.stringify(left), JSON.stringify(right)));

function sortKeys(value) {
    if (Array.isArray(value)) { return value.map(sortKeys); }
    if (typeof value === "string") { return value.replace(ABOUT_GTK, ""); }
    if (typeof value !== "object" || value === null) { return value; }

    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])]));
}
