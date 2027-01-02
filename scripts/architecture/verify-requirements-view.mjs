// La ventana de requisitos compilada, con la CSP, el proyecto y el controlador reales.
// node scripts/architecture/verify-requirements-view.mjs <ruta de Edge o Chromium> [carpeta para capturas]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { RequirementsController } from "../../extension/controllers/RequirementsController.js";
import { createVisualizationMessage, decodeVisualizationMessage, WebviewDirection, WebviewMode } from "../../src/api/shared/webview.js";
import { MemorySourceResolver } from "../../test/support/MemorySourceResolver.js";
import { RequirementProjectService } from "../../src/requirements/RequirementProjectService.js";
import { parsePdf, readTexts } from "../../test/fixtures/pdf/PdfReader.js";
import { trustedTestCapabilities } from "../../test/support/trusted-workspace.js";
import { createViewDriver, withView } from "./view-session.mjs";
import { programReader } from "../../test/support/ProgramReader.js";

const COUNT = 40;
const idOf = number => `RF-${String(number).padStart(3, "0")}`;
const FILES = {
    "/p/principal.clrs": `/* #proyecto Gestión de inventario */\n${Array.from({ length: COUNT }, (_, index) => `
/*
#id ${idOf(index + 1)}
#requisito ${index === 1 ? "Un nombre muy largo para comprobar cómo se reparte entre varias líneas sin empujar los botones" : `Función número ${index + 1}`}
#descripcion El programa debe cumplir el punto ${index + 1}.
    ${index === 2 ? "palabra_larguísima_".repeat(20) : "Con un segundo renglón."}
#titulo Gestión
    #estado ${index % 2 === 0 ? "Aprobado" : "Propuesto"}
    #prioridad ${["Alta", "Media", "Baja"][index % 3]}
${index === 0 ? `    #dependencias\n        - ${idOf(COUNT)} para terminar` : ""}
*/`).join("\n")}\n`,
    "/p/lib/orden.clrs": "/*\n#id RNF-001\n#requisito Memoria\n#descripcion O(1).\n#costo Bajo\n*/\n/* #implementa RF-001 */\nOrdenar(A)\n    retornar A\n",
    "/p/pruebas/orden.prueba.clrs": "/* #verifica RF-001:Aprobada */\nProbarUno()\n    escribir 1\n/* #verifica RF-002:Fallida */\nProbarDos()\n    escribir 2\n"
};

const [browser, captures] = process.argv.slice(2);

if (!browser) { throw new Error("Indica la ruta absoluta a Edge o Chromium."); }

const problems = [];
let correct = 0;

await withView({ browser, mode: WebviewMode.REQUIREMENTS, size: [1200, 900] }, ({ url, open }) => open(async command => {
    const driver = createViewDriver(command);
    const host = createHost();
    const { evaluate } = driver;
    // En el marco: `view` es su documento.
    const read = expression => evaluate(`(() => { const view = frames[0].document; return ${expression}; })()`);
    const until = (condition, failure) => driver.until(async () => {
        for (const message of await evaluate("outbox.splice(0)")) {
            await host.receive(decodeVisualizationMessage(WebviewMode.REQUIREMENTS, WebviewDirection.REQUEST, message));
        }
        for (const message of host.posted.splice(0)) {
            const envelope = createVisualizationMessage(WebviewMode.REQUIREMENTS, WebviewDirection.RESPONSE, message);
            await evaluate(`frames[0].postMessage(${JSON.stringify(envelope)}, location.origin)`);
        }
        return condition();
    }, failure);
    const check = async (name, exercise) => {
        try {
            await exercise();
            correct += 1;
        } catch (error) {
            problems.push(`${name}: ${error.message}`);
            await capture(`fallo-${correct}`);
        }
    };
    const capture = async name => {
        if (captures) {
            const size = await evaluate("[innerWidth, innerHeight]");
            await writeFile(path.join(captures, `${name}.png`), Buffer.from(await driver.shot({ x: 0, y: 0, width: size[0], height: size[1] }), "base64"));
        }
    };
    const center = selector => read(`(() => { const box = view.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; })()`);
    const click = async selector => driver.click(await center(selector));
    const current = () => read('view.querySelector(".report-item[aria-current]")?.innerText.split(" ")[0] ?? null');
    const shown = () => read('view.querySelectorAll(".requirement").length');
    const topOf = id => read(`Math.round(view.querySelector('[data-section="${id}"]').getBoundingClientRect().top - view.querySelector(".report-workspace").getBoundingClientRect().top)`);
    const type = async text => { await click(".sidebar-search"); await driver.insertText(text); };

    await driver.navigate(url);
    await driver.until(() => evaluate('typeof outbox === "object"'), "No cargó la página del anfitrión.", 20_000);
    await host.open();
    await until(() => evaluate("Boolean(frames[0]?.document.querySelector('.requirement'))"), "No se dibujó la especificación.");
    await capture("inicio");

    await check("cada requisito tiene su ficha y su lugar en la lista", async () => {
        assert.equal(await shown(), COUNT + 1);
        assert.equal(await read('view.querySelectorAll(".report-item").length'), COUNT + 1);
        assert.equal(await current(), "RF-001");
        assert.equal(await read('view.querySelector(".warnings summary").innerText.trim()'), "1 aviso por revisar");
    });

    await check("elegir en la lista lleva a la ficha, y leer mueve la lista", async () => {
        await read(`view.querySelectorAll(".report-item")[20].click()`);
        assert.equal(await current(), idOf(21));
        await until(async () => Math.abs(await topOf(idOf(21))) <= 41, async () => `La ficha quedó a ${await topOf(idOf(21))} puntos.`);
        await read('view.querySelector(".report-workspace").scrollTo({ top: 0 })');
        await until(async () => await current() === idOf(1), "La lista no siguió la lectura.");
        // La última no llega arriba, y aun así es la elegida.
        await read(`view.querySelectorAll(".report-item")[${COUNT}].click()`);
        await until(async () => await current() === "RNF-001", "La última ficha no quedó elegida.");
    });

    await check("la lista se recorre con el teclado y Entrar pasa a la ficha", async () => {
        await read('view.querySelectorAll(".report-item")[0].focus()');
        for (const key of ["End", "Home", "ArrowDown", "ArrowDown"]) { await driver.press(key); }
        assert.equal(await current(), idOf(3));
        await driver.press("Enter");
        await until(() => read(`view.activeElement.dataset.section === "${idOf(3)}"`), "El foco no llegó a la ficha.");
    });

    await check("una dependencia oculta por la búsqueda quita la búsqueda", async () => {
        await type("número 1");
        await until(async () => await shown() < COUNT, "La búsqueda no filtró.");
        await until(async () => await current() === idOf(1), "No se volvió al principio.");
        await click(".requirement td .report-link");
        await until(async () => await shown() === COUNT + 1, "La búsqueda no se quitó.");
        assert.equal(await current(), idOf(COUNT));
        assert.equal(await read(`view.activeElement.dataset.section`), idOf(COUNT));
    });

    await check("sin resultados se dice, y se puede volver a verlos todos", async () => {
        await type("zzz");
        await until(async () => await shown() === 0, "La búsqueda no filtró.");
        assert.equal(await read('[...view.querySelectorAll(".document-actions button")].every(button => button.disabled)'), true);
        await click(".document-notice[role=status] button");
        await until(async () => await shown() === COUNT + 1, "No volvieron.");
    });

    await check("un enlace con el código abre su lugar", async () => {
        await read(`view.querySelector('[data-section="${idOf(1)}"] .requirement-links .report-link').click()`);
        await until(() => host.revealed.length === 1, "No se pidió ir al código.");
        assert.deepEqual([host.revealed[0].sourceId, host.revealed[0].startLine], ["/p/lib/orden.clrs", 8]);
    });

    await check("al cambiar el código se conserva la ficha que se leía", async () => {
        await read(`view.querySelectorAll(".report-item")[14].click()`);
        const before = await topOf(idOf(15));
        await host.edit("/p/principal.clrs", text => text.replace("el punto 1.", "el punto 1, que ahora ocupa mucho más.\n    - uno\n    - dos\n    - tres"));
        await until(() => read(`view.querySelector('[data-section="${idOf(1)}"]').innerText.includes("tres")`), "No se actualizó.");
        assert.equal(await current(), idOf(15));
        assert.ok(Math.abs(await topOf(idOf(15)) - before) < 4, `La ficha se movió ${await topOf(idOf(15)) - before} puntos.`);
    });

    await check("al buscar y al dejar de buscar se sigue en la ficha que se leía", async () => {
        await read(`view.querySelectorAll(".report-item")[24].click()`);
        const isReading = async id => await current() === id && await topOf(id) >= -1 && await topOf(id) <= 300;
        await type("número 25");
        await until(async () => await shown() < COUNT, "La búsqueda no filtró.");
        assert.ok(await isReading(idOf(25)), `Al buscar quedó a ${await topOf(idOf(25))} puntos.`);
        await click(".sidebar-search");
        await driver.press("Escape");
        await until(async () => await shown() === COUNT + 1, "Escape no vació la búsqueda.");
        await until(() => isReading(idOf(25)), async () => `Al dejar de buscar, la lista marca ${await current()} y la ficha está a ${await topOf(idOf(25))} puntos.`);
    });

    await check("los archivos exportados llevan lo que se ve", async () => {
        await type("memoria");
        await until(async () => await shown() === 1, "La búsqueda no filtró.");
        for (const name of ["PDF", "MD"]) {
            await read(`[...view.querySelectorAll(".document-actions button")].find(button => button.innerText === "${name}").click()`);
            await until(() => host.saved.has(name), `No se guardó el ${name}.`);
        }
        const { pages, fonts } = parsePdf(host.saved.get("PDF"));
        const text = pages.flatMap(page => readTexts(page, fonts)).map(item => item.text).join("\n");
        assert.match(text, /1 de 41/u);
        assert.doesNotMatch(text, /Función número/u);
        assert.match(host.saved.get("MD"), /^# Gestión de inventario\n\nSelección: 1 de 41 requisitos/u);
        await click(".sidebar-search");
        await driver.press("Escape");
        await until(async () => await shown() === COUNT + 1, "Escape no vació la búsqueda.");
    });

    for (const [width, height] of [[1200, 900], [700, 600], [420, 700], [300, 500]]) {
        await check(`con ${width} px nada se sale ni se tapa`, async () => {
            await driver.resize(width, height);
            await until(async () => await evaluate("innerWidth") === width, "No cambió el tamaño.");
            await capture(`ancho-${width}`);
            const wide = await read(`(() => {
                const limit = view.documentElement.clientWidth;
                return [...view.querySelectorAll(".requirement *, .document-header *")]
                    .filter(element => element.getBoundingClientRect().right > limit + 1)
                    .map(element => element.tagName + "." + element.className + " " + Math.round(element.getBoundingClientRect().right)).slice(0, 5);
            })()`);
            assert.deepEqual(wide, []);
            assert.ok(await read('view.querySelector(".report-workspace").clientHeight') >= height / 2 - 40, "El documento queda con menos de la mitad.");
        });
    }
    await driver.resize(1200, 900);

    await check("sin requisitos, con dos proyectos o sin el archivo se explica", async () => {
        await host.edit("/p/principal.clrs", () => "/* #proyecto Uno */\n/* #proyecto Dos */\n");
        await until(() => read('Boolean(view.querySelector(".document-notice.error"))'), "No se vio el conflicto.");
        assert.equal(await read('view.querySelectorAll(".document-actions button").length'), 0);
        await host.edit("/p/principal.clrs", () => "/* #proyecto Uno */\n");
        await host.edit("/p/lib/orden.clrs", () => "x = 1\n");
        await until(() => read('view.body.innerText.includes("No hay requisitos")'), "No se explicó cómo declarar uno.");
        await capture("vacio");
        host.close();
        await until(() => read('view.body.innerText.includes("se cerró sin guardarse")'), "No se explicó por qué no hay nada.");
        await capture("cerrado");
    });

    await check("la política de contenidos no impidió nada", async () => {
        assert.deepEqual(await evaluate("[...new Set(blocked)]"), []);
    });
}));

console.log(`Requisitos: ${correct} comprobaciones correctas, ${problems.length} fallos.`);
problems.forEach(problem => console.log("  - " + problem.slice(0, 600)));
process.exitCode = problems.length > 0 ? 1 : 0;

/** El controlador de la extensión con un proyecto en memoria. */
function createHost() {
    const files = { ...FILES };
    // Lee siempre lo último, como el disco.
    const resolver = Object.fromEntries(["canonicalize", "read", "listDirectory"]
        .map(name => [name, argument => new MemorySourceResolver(files)[name](argument)]));
    const posted = [];
    const revealed = [];
    const saved = new Map();
    const none = () => ({ dispose() {} });
    const panel = { postMessage: message => { posted.push(message); return true; }, onMessage: none, onDispose: none, setTitle() {}, reveal() {} };
    const session = { path: "/p/principal.clrs" };
    let isClosed = false;
    let notify = () => {};
    const controller = new RequirementsController({
        host: {
            getActiveSession: () => session,
            describe: ({ path: file }) => isClosed ? null : { sourceCode: files[file], documentName: path.posix.basename(file), sourcePath: file },
            findSavedCopy: () => null,
            onDidMove: none,
            createPanel: () => panel,
            titleOf: name => name,
            schedule(callback) { const timer = setTimeout(callback, 0); return { dispose: () => clearTimeout(timer) }; },
            async revealLocation(_session, location) { revealed.push(location); return true; },
            async savePdf(pdf) { saved.set("PDF", pdf); return true; },
            async saveMarkdown(markdown) { saved.set("MD", markdown); return true; }
        },
        presenter: { present(result) { problems.push(`Aviso: ${result.error?.message}`); }, info() {} },
        projectService: new RequirementProjectService({ readFunctions: source => programReader.readFunctions(source), sourceResolver: resolver }),
        changeMonitor: { onDidChange(listener) { notify = listener; return none(); } },
        capabilities: trustedTestCapabilities,
        product: { name: "CLRS Kit Español", version: "9.9.9" }
    });

    return {
        posted, revealed, saved,
        open: () => controller.open({}),
        receive: message => controller.handleMessage(message, panel),
        async edit(file, change) { files[file] = change(files[file]); notify(); },
        close() { isClosed = true; notify(); }
    };
}
