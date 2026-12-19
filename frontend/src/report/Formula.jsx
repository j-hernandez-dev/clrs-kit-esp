import { createContext, useContext } from "react";
import {
    useKaTeXHtml
} from "../math/useKaTeXHtml.js";

export const ReportFormulaRenderer = createContext(null);

export default function Formula({
    latex,
    display = true
}) {
    const source = latex ?? "\\text{?}";
    const renderer = useContext(ReportFormulaRenderer);
    const html = useKaTeXHtml(source, {
        renderer,
        displayMode: display
    });

    return (
        <div
            className={
                display
                    ? "report-formula"
                    : "report-formula-inline"
            }
            {...(
                html == null
                    ? { children: source }
                    : {
                        dangerouslySetInnerHTML: {
                            __html: html
                        }
                    }
            )}
        />
    );
}
