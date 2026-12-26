// El informe de complejidad compilado, con la CSP, el análisis y el controlador reales.
// node scripts/architecture/verify-report-view.mjs <ruta de Edge o Chromium>
import assert from "node:assert/strict";
import { createViewDriver, withView } from "./view-session.mjs";
import { ComplexityReportController } from "../../extension/controllers/ComplexityReportController.js";
import { complexityReportBuilder } from "../../src/api/host/analysis.js";
import { createVisualizationMessage, decodeVisualizationMessage, WebviewDirection, WebviewMode } from "../../src/api/shared/webview.js";
import { CompilationService } from "../../src/compiler/services/CompilationService.js";
import { DocumentAnalysisService } from "../../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";
import { trustedTestCapabilities } from "../../test/support/trusted-workspace.js";
import { parsePdf, readTexts } from "../../test/fixtures/pdf/PdfReader.js";

const MAIN = "/p/orden.clrs";
const LIBRARY = "/p/partir.clrs";
const PARTITION = `PARTICION(A[], p, r)
    i = p - 1
    para j = p hasta r - 1
        si A[j] <= A[r]
            i = i + 1
    retornar i + 1
`;
const SOURCE = `incluir "./partir.clrs"

QUICKSORT(A[], p, r)
    si p < r
        q = PARTICION(A, p, r)
        QUICKSORT(A, p, q - 1)
        QUICKSORT(A, q + 1, r)

TABLA(filas, columnas_max)
    para fila = 1 hasta filas
        para columna = 1 hasta columnas_max
            escribir fila * columna

SIN_ORDEN(n)
    k = NULO
    leer k
    mientras n > 0
        n = n - k

LARGA(n)
${"    n = n + 1\n".repeat(2100)}`;

const browser = process.argv[2];

if (!browser) { throw new Error("Indica la ruta absoluta a Edge o Chromium."); }

const problems = [];
let correct = 0;

await withView({ browser, mode: WebviewMode.REPORT, size: [1400, 1200] }, ({ url, open }) => open(async command => {
    const driver = createViewDriver(command);
    const host = createHost();
    const { evaluate } = driver;
    // En el marco: `view` es su documento.
    const read = expression => evaluate(`(() => { const view = frames[0].document; return ${expression}; })()`);
    const until = (condition, failure) => driver.until(async () => {
        for (const message of await evaluate("outbox.splice(0)")) {
            await host.receive(decodeVisualizationMessage(WebviewMode.REPORT, WebviewDirection.REQUEST, message));
        }
        for (const message of host.posted.splice(0)) {
            const envelope = createVisualizationMessage(WebviewMode.REPORT, WebviewDirection.RESPONSE, message);
            await evaluate(`frames[0].postMessage(${JSON.stringify(envelope)}, location.origin)`);
        }
        return condition();
    }, failure, 20_000);
    const check = async (name, exercise) => {
        try {
            await exercise();
            correct += 1;
        } catch (error) {
            problems.push(`${name}: ${error.message}`);
        }
    };
    const choose = async name => {
        await read(`[...view.querySelectorAll(".report-item")].find(item => item.innerText.startsWith("${name}\\n")).click()`);
        await until(() => read(`view.querySelector("h1").innerText.startsWith("${name}(")`), `No se eligió ${name}.`);
    };

    await driver.navigate(url);
    await driver.until(() => evaluate('typeof outbox === "object"'), "No cargó la página del anfitrión.", 20_000);
    host.open();
    await until(() => evaluate("Boolean(frames[0]?.document.querySelector('.report-formula .katex'))"), "No se dibujó el informe.");

    await check("la vista dibuja las fórmulas y las curvas de la función elegida", async () => {
        assert.deepEqual(
            await read('[...view.querySelectorAll(".report-item-name")].map(item => item.innerText)'),
            ["PARTICION", "QUICKSORT", "TABLA", "SIN_ORDEN", "LARGA"]
        );
        await choose("TABLA");
        assert.equal(await read('view.querySelectorAll(".katex-error").length'), 0);
        assert.equal(await read('view.querySelectorAll(".growth-line").length'), 2);
        assert.equal(await read('view.querySelector(".report-formula").getAttribute("aria-label")'), "Θ(columnas_max filas)");
        // Diez marcas de tamaño: con dos medidas, la curva es la de un cuadrado.
        assert.deepEqual(
            await read('[...view.querySelector(".growth-ticks-time").children].map(tick => tick.innerText)'),
            ["100", "80", "60", "40", "20", "0"]
        );
    });

    await check("las fuentes de las fórmulas se cargan con la política de contenidos", async () => {
        await evaluate("frames[0].document.fonts.ready.then(() => true)");
        assert.ok(await read('[...view.fonts].filter(font => font.family.includes("KaTeX") && font.status === "loaded").length') >= 2);
    });

    await check("el cursor sobre la curva enseña el punto más cercano", async () => {
        const [x, y] = await read(`(() => {
            const area = view.querySelector(".growth-area");
            area.scrollIntoView({ block: "center" });
            const box = area.getBoundingClientRect();
            return [box.left + box.width * 0.71, box.top + box.height / 2];
        })()`);
        await command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        await until(() => read('Boolean(view.querySelector(".growth-tooltip"))'), "No apareció el cuadro.");
        assert.equal(await read('view.querySelector(".growth-tooltip").innerText'), "Tamaño de entrada: 7\nTiempo de ejecución: 49");
        await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 });
        await until(() => read('!view.querySelector(".growth-tooltip")'), "El cuadro no se quitó.");
    });

    await check("la curva toma los colores del tema activo sin volver a dibujarse", async () => {
        const stroke = () => read('frames[0].getComputedStyle(view.querySelector(".growth-line")).stroke');
        const before = await stroke();
        await read(`["orange", "green"].forEach(color =>
            view.documentElement.style.setProperty("--vscode-charts-" + color, "rgb(0, 0, 255)"))`);
        assert.notEqual(await stroke(), before);
        assert.match(await stroke(), /0 0 1|0, 0, 255/u);
    });

    await check("una función incluida, su traza y su grafo llevan a su código", async () => {
        await choose("QUICKSORT");
        assert.equal(await read('view.querySelectorAll(".scenario-card.worst .trace-children .trace-step").length'), 1);
        assert.equal(await read('view.querySelector(".scenario-card.worst .interprocedural small").innerText'), "1 llamada");
        await read('view.querySelector(".scenario-card.worst .trace-children .report-link").click()');
        await until(() => host.revealed.length === 1, "No se pidió ir al código.");
        assert.equal(host.revealed[0].sourceId, LIBRARY);
        // El grafo está plegado: su texto no se ve, pero está.
        assert.equal(await read('view.querySelector(".call-count").textContent'), "(2 llamadas)");
    });

    await check("sin orden no hay curva y la causa lleva a su línea", async () => {
        await choose("SIN_ORDEN");
        assert.equal(await read('view.querySelectorAll(".growth-line").length'), 0);
        assert.match(await read('view.querySelector(".growth-plot").getAttribute("aria-label")'), /sin datos/u);
        await read('view.querySelector(".unresolved").setAttribute("open", "")');
        assert.equal(await read('view.querySelector(".unresolved .report-link").innerText'), "Ir a la línea 17");
    });

    await check("una fórmula demasiado larga se lee como texto y no como LaTeX", async () => {
        await choose("LARGA");
        const text = await read('view.querySelector(".report-formula.plain").innerText.slice(0, 40)');
        assert.match(text, /^TLARGA\(n\) = c \+ c \+ c/u);
        assert.equal(await read('view.querySelector(".scenario-header .katex") != null'), true);
    });

    await check("el PDF lleva las fórmulas dibujadas y la curva", async () => {
        await choose("TABLA");
        await read('[...view.querySelectorAll(".function-buttons button")].find(button => button.innerText === "PDF").click()');
        await until(() => host.saved.length === 1, "No se guardó el PDF.");
        const { pages, fonts } = parsePdf(host.saved[0]);
        const text = pages.flatMap(page => readTexts(page, fonts)).map(item => item.text).join("\n");
        assert.match(text, /TABLA\(filas, columnas_max\)/u);
        assert.match(text, /Tamaño de entrada/u);
        // Una fórmula dibujada lleva su texto para los lectores; escrita, no.
        const described = [...pages[0].matchAll(/ActualText <FEFF([0-9a-f]+)>/giu)]
            .map(([, codes]) => codes.match(/.{4}/gu).map(code => String.fromCharCode(Number.parseInt(code, 16))).join(""));
        assert.deepEqual(described, ["Θ(columnas_max filas)", "Θ(columnas_max filas)"]);
    });

    await check("cambiar un archivo incluido vuelve a hacer el informe", async () => {
        await choose("PARTICION");
        host.include(PARTITION.replace("retornar i + 1", "para k = p hasta r\n        para h = p hasta r\n            i = i + 1\n    retornar i + 1"));
        await until(
            () => read('view.querySelector(".report-formula").getAttribute("aria-label").includes("^2")'),
            "El informe no se actualizó."
        );
    });

    await check("la política de contenidos no impidió nada", async () => {
        assert.deepEqual(await evaluate("[...new Set(blocked)]"), []);
    });
}));

console.log(`Informe: ${correct} comprobaciones correctas, ${problems.length} fallos.`);
problems.forEach(problem => console.log("  - " + problem.slice(0, 600)));
process.exitCode = problems.length > 0 ? 1 : 0;

/** El controlador de la extensión con un documento en memoria. */
function createHost() {
    let library = PARTITION;
    const compilation = new CompilationService();
    const analysis = new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService({
            sourceResolver: { canonicalize: path => path === LIBRARY ? path : null, read: () => library }
        }),
        analyzeCost: ast => compilation.analyzeCostAST(ast)
    });
    const document = { uri: `file://${MAIN}`, version: 1, getText: () => SOURCE };
    const posted = [];
    const revealed = [];
    const saved = [];
    const none = () => ({ dispose() {} });
    const panel = { postMessage: message => { posted.push(message); return true; }, onMessage: none, onDispose: none, reveal() {} };
    const session = {
        documentUri: document.uri, fileName: "orden.clrs", version: 1,
        getAnalysisDocument: () => document,
        metadata: () => ({ uri: document.uri, fileName: "orden.clrs", version: 1 }),
        isForeign: sourceId => sourceId !== MAIN
    };
    const controller = new ComplexityReportController({
        host: {
            getActiveDocument: () => session,
            createPanel: () => panel,
            onDocumentChange: none,
            schedule(callback) { const timer = setTimeout(callback, 0); return { dispose: () => clearTimeout(timer) }; },
            async revealLocation(_document, location) { revealed.push(location); return true; },
            async savePdf(pdf) { saved.push(pdf); return true; }
        },
        presenter: { present(result) { problems.push(`Aviso: ${result.error?.message}`); }, info() {} },
        capabilities: trustedTestCapabilities,
        product: { name: "CLRS Kit Español", version: "9.9.9" },
        documentAnalysisService: analysis,
        reportBuilder: complexityReportBuilder
    });

    return {
        posted, revealed, saved,
        open: () => controller.openReport({}),
        receive: message => controller.handlePanelMessage(message, panel),
        include(text) {
            library = text;
            analysis.invalidateSource(LIBRARY);
        }
    };
}
