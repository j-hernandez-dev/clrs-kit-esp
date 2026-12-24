import assert from "node:assert/strict";
import {
    readFile
} from "node:fs/promises";
import test from "node:test";

test("las bibliotecas visuales permanecen fuera de la entrada común", async () => {
    const [
        main,
        formula,
        katexLoader,
        reportStyles
    ] = await Promise.all([
        source("frontend/src/main.jsx"),
        source("frontend/src/report/Formula.jsx"),
        source(
            "frontend/src/math/useKaTeXHtml.js"
        ),
        source(
            "frontend/src/report/report.css"
        )
    ]);

    for (const view of ["DiagramRoot", "ComplexityReportApp", "RequirementsApp"]) {
        assert.match(main, new RegExp(`lazy\\(\\(\\) => import\\("[^"]*${view}\\.jsx"\\)\\)`, "u"));
        assert.doesNotMatch(main, new RegExp(`import ${view}`, "u"));
    }
    assert.doesNotMatch(main, /broker/iu);
    assert.doesNotMatch(
        formula,
        /import\s+katex\s+from/u
    );
    assert.match(katexLoader, /import\("katex"\)/u);
    assert.match(
        katexLoader,
        /import\("katex\/dist\/katex\.min\.css"\)/u
    );
    assert.doesNotMatch(
        reportStyles,
        /@import\s+["']katex/u
    );
});

function source(relativePath) {
    return readFile(
        new URL(
            `../${relativePath}`,
            import.meta.url
        ),
        "utf8"
    );
}
