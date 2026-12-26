import { createContext, useContext } from "react";

import { renderClrsFormula } from "../math/RenderFormula.js";
import { useKaTeXHtml } from "../math/useKaTeXHtml.js";

/** Recuerda las fórmulas ya dibujadas de la función que se muestra. */
export const ReportFormulaRenderer = createContext(renderClrsFormula);

/**
 * Una fórmula dibujada con KaTeX. `text` es la misma fórmula como texto: la lee un
 * lector de pantalla y es lo que se ve si no se puede dibujar, por ejemplo por ser
 * demasiado larga.
 */
export default function Formula({ latex, text, isInline = false }) {
    const html = useKaTeXHtml(latex, useContext(ReportFormulaRenderer), !isInline);
    const className = isInline ? "report-formula-inline" : "report-formula";

    return html == null
        ? <div className={`${className} plain`}>{text}</div>
        : <div className={className} role="math" aria-label={text} dangerouslySetInnerHTML={{ __html: html }} />;
}
