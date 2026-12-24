import mermaid from "mermaid";
import { createMermaidRenderer } from "../../frontend/src/renderer/MermaidRenderer.js";
import { generateMermaidDefinition } from "../../frontend/src/builders/DiagramGenerator.js";
import { installDiagramProbe } from "./browser-probe.mjs";

// Inyectar las mediciones en el adaptador sin modificar el singleton de Mermaid.
installDiagramProbe({
    start({ times, now, renderStart, expectedUnits }) {
        let generated;
        const phases = { engineEnd: undefined };
        const renderer = createMermaidRenderer({
            generate(options) {
                const source = generateMermaidDefinition(options);
                generated = now();
                times.definitionMs = generated - renderStart();
                if (source.length !== expectedUnits) {
                    throw new Error("Definición diferente de la preparada en el Host");
                }
                return source;
            },
            api: {
                async render(...args) {
                    const engineStart = now();
                    times.prepareMs = engineStart - generated;
                    try {
                        return await mermaid.render(...args);
                    } finally {
                        phases.engineEnd = now();
                        times.engineMs = phases.engineEnd - engineStart;
                    }
                }
            }
        });
        return { renderer, phases };
    },
    rejection: error => error.message?.includes("Edge limit exceeded") ? "edge-limit" : null,
    warning: (svgElement, nodes) => svgElement.textContent.includes("Maximum text size in diagram exceeded") &&
        svgElement.querySelectorAll(".node").length !== nodes ? "text-limit" : null
});
