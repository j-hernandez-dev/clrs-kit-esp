import { createElkLayout } from "../../frontend/src/layout/ElkLayout.js";
import { createNativeSvgRenderer } from "../../frontend/src/renderer/NativeSvgRenderer.js";
import { installDiagramProbe } from "./browser-probe.mjs";

// Como en un panel abierto, el worker sobrevive entre revisiones. Su arranque
// sólo pesa en la primera pasada, igual que la carga diferida de Mermaid.
const engine = createElkLayout();
const layoutEngine = { layout: engine.layout, dispose() {} };
const renderer = createNativeSvgRenderer();

installDiagramProbe({
    start({ times, now, renderStart }) {
        const phases = { engineEnd: undefined };
        return {
            phases, layoutEngine,
            renderer: {
                // El trabajo comparte cada promesa: esperar aquí separa las
                // fases sin repetirlas cuando el adaptador las solicita.
                async render(request) {
                    const projected = now();
                    times.definitionMs = projected - renderStart();
                    await request.resolvePorts();
                    const engineStart = now();
                    times.prepareMs = engineStart - projected;
                    await request.resolveLayout();
                    phases.engineEnd = now();
                    times.engineMs = phases.engineEnd - engineStart;
                    return renderer.render(request);
                }
            }
        };
    },
    // Este motor no tiene topes propios: cualquier fallo interrumpe el ensayo.
    rejection: () => null,
    warning: () => null
});
