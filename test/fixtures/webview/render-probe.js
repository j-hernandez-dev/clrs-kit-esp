/* global document */
import { DiagramService } from "../../../frontend/src/services/DiagramService.js";
import { parseDiagramSvgPreview } from "../../../frontend/src/renderer/DiagramSvgPreview.js";
import { startMermaidDiagramRender } from "../../../frontend/src/renderer/MermaidRenderer.js";
import { exportSvg } from "../../../frontend/src/renderer/SvgExporter.js";
import { createVSCodeTheme } from "../../../frontend/src/themes/presets/VSCodeTheme.js";

const literal = "A & B <img src=x> %%{init: {'securityLevel':'loose'}}%% #60; $$x$$";
const source = `CALCULAR(x)\n    si x < 3\n        retornar "${literal}"\n    retornar 0\n\nPRINCIPAL()\n    escribir CALCULAR(1)`;
const result = document.createElement("pre");
result.id = "clrs-render-result";
document.body.append(result);

async function run() {
    const model = new DiagramService().buildFromSource(source);
    if (!model.ok) { throw new Error("No se construyó el modelo CLRS."); }
    const theme = createVSCodeTheme();
    const container = document.querySelector("#diagram");
    const render = startMermaidDiagramRender({ container, model: model.value.diagram, themeConfig: { type: "custom", theme }, direction: "TB", documentVersion: 3 });
    const rendered = await render.ready;
    if (!rendered) { throw new Error("Mermaid no produjo la vista previa."); }
    const svg = await exportSvg({ expectedDocumentVersion: 3 });
    const labels = [...container.querySelectorAll(".nodeLabel")].map(label => label.textContent.trim());
    const paths = container.querySelectorAll("path.flowchart-link[marker-end]").length;
    const hasStyle = container.querySelector("svg style") != null;
    render.dispose();

    const preview = parseDiagramSvgPreview(document, '<svg id="untrusted" onload="blocked()">' +
        '<a href="https://example.invalid"><text>enlace</text></a>' +
        '<style>.x{background:url(https://example.invalid)}</style>' +
        '<g style="fill:#00f"><foreignObject><div><span>Texto</span><img src="x"></div></foreignObject></g>' +
        '</svg>', "untrusted");
    return { labels, literal, paths, svg, preview: preview?.outerHTML, hasStyle };
}

void run().then(value => { result.dataset.output = encodeURIComponent(JSON.stringify(value)); }, error => {
    result.dataset.output = encodeURIComponent(JSON.stringify({ error: error.message }));
});
