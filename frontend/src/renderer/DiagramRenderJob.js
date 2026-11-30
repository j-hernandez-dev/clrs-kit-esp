import { generateDiagram } from "../builders/DiagramGenerator.js";

/** Proyecta y monta una escena; su duración no depende del estado del playback. */
export function startDiagramRender({ model, themeConfig, onRendered, ...options }, render) {
    let disposed = false;
    let result = null;
    const direction = options.direction ?? model.direction;
    const diagram = generateDiagram({ ...model, direction, theme: themeConfig.theme });
    const ready = render({ ...options, direction, themeConfig, diagram, isCurrent: () => !disposed }).then(rendered => {
        if (disposed) {
            rendered?.viewport?.dispose();
            return null;
        }
        result = rendered;
        if (result != null) { onRendered?.(result); }
        return result;
    });
    return {
        ready,
        dispose() {
            if (disposed) { return; }
            disposed = true;
            result?.viewport?.dispose();
            result = null;
        }
    };
}
