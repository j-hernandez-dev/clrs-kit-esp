// Ensayo optativo: el SVG que entrega el botón Exportar en el panel
// compilado. Abierto como archivo independiente debe verse igual que el lienzo.
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { assertStandaloneDiagramSvg } from "../../extension/security/StandaloneDiagramSvg.js";
import { reportPanels, runPanels } from "./panel-session.mjs";

const { positionals: [browser], values } = parseArgs({ allowPositionals: true, options: {
    only: { type: "string" }, verbose: { type: "boolean" }
} });

const SOURCE = `incluir "clrs.lib.mem"

Nodo
    clave: Entero32
    siguiente: Puntero

Doble(n)
    retornar n * 2

Nodo.Mostrar()
    escribir este.clave

Principal()
    total = 0
    leer total
    para i = 1 hasta 3
        si total > 10 y i < 3
            total = Doble(i)
        sino
            escribir "a < b && c > d"
    mientras total > 100
        total = total - 1
    escribir "Un texto bastante largo que el diagrama reparte en varias líneas para no ensanchar la figura", total
`;
const FIRST_LINE = SOURCE.split("\n").indexOf("    total = 0") + 1;
const SHARDS = 2;
// Proporción admisible de la imagen que difiere, por el suavizado. Además cada
// pieza debe ser idéntica.
const TOLERANCE = 0.02;

async function exercise(panel, shard) {
    const { driver, state, until, host, session, saved } = panel;
    const results = new Map();
    const problems = [];
    let position = 0;
    const choose = (label, value) => state(`panel.choose(${JSON.stringify(label)}, ${JSON.stringify(value)})`);
    const click = async label => { await driver.click(await state(`panel.center('[aria-label="${label}"]')`)); await state("panel.settle()"); };
    async function redraw(action) {
        await state("panel.expectRender()");
        await action();
        await panel.updated();
        await state("panel.settle()");
    }
    async function exported() {
        saved.length = 0;
        host.failures.length = 0;
        await click("Exportar diagrama de flujo");
        await until(() => saved.length > 0 || host.failures.length > 0, "No respondió a Exportar.");
        assert.deepEqual(host.failures.map(({ message }) => message), []);
        assertStandaloneDiagramSvg(saved[0]);
        return saved[0];
    }
    const open = async (svg, font) => {
        const seen = await state(`panel.open(${JSON.stringify(svg)}, ${JSON.stringify(font ?? null)})`);
        assert.equal(seen.error, undefined, seen.error);
        return seen;
    };
    // Sin animaciones pendientes, ni cursor ni foco que cambien un color. Un
    // dibujo mayor que la ventana se compara por el inicio y por el final.
    async function compare(svg, { translucent = false } = {}) {
        await state("panel.bare(true)");
        await driver.click([5, 5]);
        await driver.evaluate("new Promise(resolve => setTimeout(resolve, 260))");
        try {
            // Pieza por pieza, sin otra tolerancia que los colores que se aplanan.
            if (!translucent) {
                const { pieces, stretch } = await open(svg);
                assert.ok(pieces.length > 5);
                assert.ok(stretch < 0.05, `Con la misma fuente el ancho cambia ${stretch} px`);
                assert.deepEqual(pieces, await state("panel.pieces(panel.svg)"));
            }
            for (const end of [false, true]) {
                const clip = await state(`panel.place(${JSON.stringify(svg)}, ${end})`);
                await state("panel.settle()");
                const canvas = await driver.shot(clip);
                // Ajustar el ancho, aunque no lo cambie, suaviza las letras de otra forma.
                const plain = svg.replace(/ textLength="[^"]*" lengthAdjust="[^"]*"/gu, "");
                const { natural, size } = await state(`panel.overlay(${JSON.stringify(plain)})`);
                const file = await driver.shot(clip);
                await state("panel.overlay(null)");
                assert.deepEqual(natural.map(Math.round), size.map(Math.round), "Tamaño natural");
                const { ratio, drawn } = await state(`panel.difference(${JSON.stringify(canvas)}, ${JSON.stringify(file)})`);
                assert.ok(drawn > 100, "Captura vacía");
                if (values.verbose) { console.log(`  difiere el ${(ratio * 100).toFixed(2)} % de ${drawn} píxeles`); }
                assert.ok(ratio <= TOLERANCE, `Difiere el ${(ratio * 100).toFixed(1)} % de lo dibujado`);
            }
        } finally {
            await state("panel.unplace()");
            await state("panel.bare(false)");
        }
    }
    async function check(name, action) {
        if (values.only ? !name.includes(values.only) || shard > 0 : position++ % SHARDS !== shard) { return; }
        try {
            if (await state("Boolean(panel.form)")) { await driver.click(await state('panel.middle(panel.button("Cancelar"))')); }
            if (session.getSource() !== SOURCE) { await panel.write(SOURCE, { fit: false }); }
            await choose("Buscar nodo del diagrama", "");
            await click("Ajustar diagrama completo");
            results.set(name, await action() ?? true);
        } catch (error) {
            results.delete(name);
            problems.push(`${name}: ${error.message}`);
        }
    }

    for (const [direction, style, theme] of [["TB", "curved", "vscode"], ["LR", "curved", "classic"], ["TB", "straight", "dark"],
        ["LR", "straight", "pastel"], ["TB", "orthogonal", "modern"], ["LR", "orthogonal", "sober"]]) {
        await check(`se ve igual que el lienzo en ${direction}, ${style}, ${theme}`, async () => {
            await redraw(() => choose("Dirección del diagrama", direction));
            await redraw(() => choose("Estilo de conexiones", style));
            await redraw(() => choose("Tema del diagrama", theme));
            await click("Ajustar diagrama completo");
            await compare(await exported());
        });
    }
    await check("no contiene HTML, recursos externos ni piezas interactivas", async () => {
        const svg = await exported();
        const { names, bounds: [x, y, width, height], viewBox, size, boxes } = await open(svg);
        assert.ok(!names.includes("foreignObject") && !names.includes("script") && !names.includes("image"));
        const traces = /https?:|tabindex|role="button"|aria-pressed|data-clrs|clrs-diagram|svg-pan-zoom/u.exec(svg.replace(/xmlns(?::\w+)?="[^"]*"/gu, ""));
        assert.equal(traces?.[0], undefined, "Restos de la vista");
        assert.doesNotMatch(svg, /pointer-events|cursor|<style/u);
        assert.deepEqual(size, viewBox.slice(2));
        // El trazo sobresale de la geometría: cabe con el margen.
        assert.ok(x >= viewBox[0] + 1 && y >= viewBox[1] + 1 && x + width <= viewBox[0] + viewBox[2] - 1 && y + height <= viewBox[1] + viewBox[3] - 1,
            JSON.stringify([[x, y, width, height], viewBox]));
        return boxes.length;
    });
    await check("no depende del zoom, la posición ni los estados", async () => {
        const clean = await exported();
        const point = await state(`panel.point("node:function_Principal/body/statement:0")`);
        for (let i = 0; i < 6; i++) { await driver.wheel(point, -120); }
        await driver.drag([600, 860], [640, 800]);
        await choose("Buscar nodo del diagrama", "total");
        panel.select({ startLine: FIRST_LINE, startColumn: 5, endLine: FIRST_LINE, endColumn: 5 });
        const { traceId } = panel.trace.start({ sourcePath: session.filePath, documentVersion: session.version });
        for (const line of [FIRST_LINE, FIRST_LINE + 1]) { panel.trace.accept(traceId, { type: "location", location: { startLine: line, startColumn: 5 } }); }
        await until(async () => (await state("panel.playback()")).active.length > 0, "Sin ejecución.");
        await driver.click(await state(`panel.point("node:function_Principal/body/statement:1")`)).catch(() => {});
        assert.equal(await exported(), clean);
        panel.select(null);
        panel.trace.accept(traceId, { type: "end", status: "cancelled" });
    });
    await check("exporta sólo la función aislada", async () => {
        await redraw(() => choose("Flujo visible", "function_Doble"));
        await click("Ajustar diagrama completo");
        const svg = await exported();
        await compare(svg);
        const { texts } = await open(svg);
        await redraw(() => choose("Flujo visible", "__all__"));
        assert.deepEqual([...new Set(texts.map(text => text.trim()))].sort(), ["Doble", "Doble(n)", "Retornar n * 2"]);
    });
    await check("los textos se conservan literales y en sus líneas", async () => {
        const special = [`"<b>&amp;</b> 'x' ]]> & < >"`, `"ñandú  Ω 漢字 😀"`, `"\\\\ruta\\\\{0} %s $1 url(#x)"`, `"  a    b  "`];
        await panel.write(special.map(text => "escribir " + text).join("\n") + "\n", { fit: false });
        const { texts, collapsed } = await open(await exported());
        assert.deepEqual([collapsed, await state("panel.collapsed(panel.svg)")], [[], []], "Espacios perdidos");
        const joined = texts.map(text => text.replace(/\n/gu, "").replaceAll("\u00a0", " "));
        for (const text of special) { assert.ok(joined.some(seen => seen.includes(text)), `Falta ${text}: ${JSON.stringify(joined)}`); }
        await click("Ajustar diagrama completo");
        await compare(await exported());
    });
    await check("un carácter de control no impide exportar", async () => {
        await panel.write(`escribir "a\u0007b\ufffec"\n`, { fit: false });
        const { texts } = await open(await exported());
        assert.ok(texts.some(text => /a.b.c/u.test(text)), JSON.stringify(texts));
    });
    await check("con otra fuente el texto sigue dentro de su figura", async () => {
        // Una fuente estrecha en el editor, que falta donde se abre el archivo.
        await redraw(() => state(`panel.document.documentElement.style.setProperty("--vscode-editor-font-family", "Arial Narrow, Arial")`));
        const svg = await exported();
        await redraw(() => state(`panel.document.documentElement.style.removeProperty("--vscode-editor-font-family")`));
        for (const font of ["Courier New", "Georgia", "Verdana"]) {
            const { boxes } = await open(svg, font);
            for (const { text, shape, label } of boxes) {
                if (!label) { continue; }
                assert.ok(label[0] >= shape[0] - 1 && label[2] <= shape[2] + 1, `«${text}» se sale con ${font}: ${JSON.stringify([shape, label].map(box => box.map(Math.round)))}`);
            }
        }
    });
    await check("un color translúcido se guarda como se ve", async () => {
        const colors = { "--vscode-editorWidget-background": "#ffffff14", "--vscode-input-background": "rgba(255, 0, 0, 0.3)", "--vscode-sideBar-background": "#00ff0022" };
        const paint = clear => redraw(() => state(`(() => { for (const [name, value] of Object.entries(${JSON.stringify(colors)})) { panel.document.documentElement.style.setProperty(name, ${clear ? '""' : "value"}); } })()`));
        await redraw(() => choose("Tema del diagrama", "vscode"));
        await paint(false);
        await click("Ajustar diagrama completo");
        const svg = await exported();
        try {
            await compare(svg, { translucent: true });
            assert.doesNotMatch(svg, /="#(?:[\da-f]{4}|[\da-f]{8})"/iu);
        } finally { await paint(true); }
    });
    await check("exportar mientras se dibuja espera al dibujo nuevo", async () => {
        const changed = SOURCE.replace("total = 0", "total = 12345");
        await state("panel.expectRender()");
        panel.type(changed);
        saved.length = 0;
        host.failures.length = 0;
        await panel.pump();
        await state(`panel.document.querySelector('[aria-label="Exportar diagrama de flujo"]').click()`);
        await until(() => saved.length > 0 || host.failures.length > 0, "No respondió a Exportar.");
        assert.deepEqual(host.failures.map(({ message }) => message), []);
        assert.match(saved[0], /12345/u);
        await panel.updated();
    });
    await check("con código inválido se rechaza sin guardar nada", async () => {
        panel.type(SOURCE + "si (\n");
        await until(() => state('panel.notice()?.role === "alert"'), "Sin aviso.");
        saved.length = 0;
        host.failures.length = 0;
        await click("Exportar diagrama de flujo");
        await until(() => host.failures.length > 0, "No se informó.");
        assert.equal(saved.length, 0);
        const [{ message }] = host.failures;
        panel.type(SOURCE);
        await until(async () => await state("panel.notice()") === null, "Sigue el aviso.");
        return message;
    });
    return { results, problems };
}

const outcome = await runPanels({ browser, shards: SHARDS, source: SOURCE,
    workspace: { main: "C:/p/main.clrs" }, exercise, size: [1200, 900] });
process.exitCode = reportPanels(outcome) ? 1 : 0;
