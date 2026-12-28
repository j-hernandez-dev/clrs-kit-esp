import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createDiagramRenderSession } from "../frontend/src/renderer/DiagramRenderJob.js";
import { createDefaultDiagram } from "../src/diagram/model/DefaultDiagram.js";

import {
    DEFAULT_THEME_ID,
    getAvailableThemes,
    getTheme
} from "../frontend/src/themes/ThemeManager.js";
import {
    createDocumentColorResolver,
    createVSCodeTheme
} from "../frontend/src/themes/presets/VSCodeTheme.js";
import { contrastRatio, ensureContrast, flattenColor, getColorAppearance, normalizeColor } from "../frontend/src/themes/Color.js";
import { DIAGRAM_NODE_TYPES, defineDiagramTheme, forNodes } from "../frontend/src/themes/DiagramTheme.js";
import { createDiagramStateColors } from "../frontend/src/themes/DiagramStateColors.js";
import {
    CONNECTION_STYLES
} from "../frontend/src/config/ConnectionStyles.js";

test("la selección anima sólo el contorno y el puntero sólo añade brillo", () => {
    const css = readFileSync(new URL("../frontend/src/style.css", import.meta.url), "utf8");
    const selection = css.match(/\.node\[data-clrs-ants\]\s*>[^{}]+\{([^}]+)\}/u);
    assert.ok(selection);
    assert.match(selection[1], /stroke-dasharray:\s*4 4 !important/u);
    assert.match(selection[1], /animation:\s*diagram-selection-ants/u);
    assert.doesNotMatch(selection[1], /(?:fill|transform|stroke-width|stroke):/u);
    assert.match(css, /@keyframes diagram-selection-ants\s*\{\s*from \{ stroke-dashoffset: 0; \}\s*to \{ stroke-dashoffset: -8; \}\s*\}/u);

    const hover = css.match(/\.node:hover[^{}]+\{([^}]+)\}/u);
    assert.ok(hover);
    assert.match(hover[1], /--clrs-glow:\s*5px/u);
    assert.doesNotMatch(hover[1], /(?:^|\s)(?:fill|stroke|stroke-width|transform|filter):/u);
});

test("coloca el selector de conexiones después de la dirección y vuelve a renderizar", () => {
    const toolbar = readFileSync(
        new URL(
            "../frontend/src/preview/PreviewToolbar.jsx",
            import.meta.url
        ),
        "utf8"
    );
    const preview = readFileSync(
        new URL(
            "../frontend/src/preview/DiagramPreview.jsx",
            import.meta.url
        ),
        "utf8"
    );
    const directionSelector =
        toolbar.indexOf(
            'aria-label="Dirección del diagrama"'
        );
    const connectionSelector =
        toolbar.indexOf(
            'aria-label="Estilo de conexiones"'
        );
    const scopeSelector = toolbar.indexOf(
        'aria-label="Flujo visible"'
    );

    assert.ok(directionSelector >= 0);
    assert.ok(
        connectionSelector > directionSelector
    );
    assert.ok(scopeSelector > connectionSelector);
    assert.match(toolbar, /↷ Curvo/u);
    assert.match(toolbar, /↘ Lineal/u);
    assert.match(toolbar, /↴ Ortogonal/u);
    assert.match(
        preview,
        /rendering\.start\(\{[\s\S]*?connectionStyle[\s\S]*?\}\)/u
    );
    assert.match(
        preview,
        /onConnectionStyleChange=\{[\s\S]*?setConnectionStyle/u
    );
});

test("una tarea de render conserva dirección y estilo y libera resultados obsoletos", async () => {
    const pending = Promise.withResolvers();
    let options, released = 0;
    const model = createDefaultDiagram();
    const session = createDiagramRenderSession({
        render(request) {
            options = request;
            return pending.promise;
        }
    });
    const job = session.start({ model, themeConfig: getTheme(), direction: "LR",
        connectionStyle: CONNECTION_STYLES.ORTHOGONAL, documentVersion: 9,
        onRendered() { assert.fail("Se intentó montar un resultado obsoleto."); } });
    assert.equal(Object.hasOwn(options, "model"), false);
    assert.equal(options.scene.direction, "LR");
    assert.equal(Object.hasOwn(options, "diagram"), false);
    assert.equal(options.scene.connectionStyle, CONNECTION_STYLES.ORTHOGONAL);
    assert.equal(options.documentVersion, 9);
    assert.equal(options.signal.aborted, false);
    job.dispose();
    assert.equal(options.signal.aborted, true);
    pending.resolve({ dispose() { released += 1; } });
    assert.equal(await job.ready, null);
    job.dispose();
    assert.equal(released, 1);
});

test("las figuras se miden y se muestran con la fuente del editor", () => {
    const read = file => readFileSync(new URL(`../frontend/src/${file}`, import.meta.url), "utf8")
        .replaceAll("\r\n", "\n");
    const stylesheet = read("style.css");
    const label = stylesheet.match(/^\.diagram-canvas \{\n {4}(font:[^;]*);/mu)?.[1];
    const field = stylesheet.match(
        /\.diagram-node-editor-field textarea \{\n[^}]*?(font:[^;]*);/u
    )?.[1];

    for (const font of [label, field]) {
        for (const property of ["weight", "size"]) {
            assert.match(font ?? "", new RegExp(`var\\(--ui-code-font-${property}\\)`, "u"));
        }
        assert.match(font, /var\(--ui-code-font\)/u);
    }
    for (const name of ["family", "size", "weight"]) {
        assert.match(read("controls.css"), new RegExp(`--ui-code-font\\S*: var\\(--vscode-editor-font-${name},`, "u"));
    }
});

test("el tema de VS Code es el predeterminado y aparece primero", () => {
    const available =
        getAvailableThemes();
    const configuration =
        getTheme();

    assert.equal(
        DEFAULT_THEME_ID,
        "vscode"
    );
    assert.equal(
        available[0].id,
        DEFAULT_THEME_ID
    );
    assert.equal(
        configuration.theme.id,
        DEFAULT_THEME_ID
    );
});

test("resuelve colores de VS Code a literales portátiles", () => {
    const colors = {
        "--vscode-editor-background":
            "rgb(250, 250, 250)",
        "--vscode-editor-foreground":
            "#202020",
        "--vscode-contrastBorder":
            "rgba(1, 2, 3, 0.5)",
        "--vscode-contrastActiveBorder":
            "#123",
        "--vscode-symbolIcon-variableForeground":
            "rgb(10, 20, 30)",
        "--vscode-symbolIcon-functionForeground":
            "#456789",
        "--vscode-editorWarning-foreground":
            "#AA5500",
        "--vscode-textLink-foreground":
            "#0066CC"
    };
    const theme =
        createVSCodeTheme(
            (name, fallback) =>
                colors[name] ??
                fallback
        );

    assert.equal(
        theme.canvas.background,
        "#FAFAFA"
    );
    assert.equal(
        theme.appearance,
        "light"
    );
    assert.equal(
        theme.subgraph.stroke,
        "#01020380"
    );
    assert.equal(
        theme.subgraph.fill,
        theme.canvas.background
    );
    assert.equal(
        theme.nodes.process.stroke,
        "#0A141E"
    );
    assert.equal(
        theme.nodes.call.stroke,
        "#456789"
    );
    assert.equal(
        theme.nodes.decision.stroke,
        "#AA5500"
    );
    assert.equal(
        theme.nodes.write.stroke,
        "#0066CC"
    );
    assert.equal(
        containsCssVariable(theme),
        false
    );
    assert.equal(
        containsColorWithComma(theme),
        false
    );
});

test("el resolvedor documental usa variables efectivas y fallbacks", () => {
    const resolver =
        createDocumentColorResolver({
            documentElement: {},
            defaultView: {
                getComputedStyle() {
                    return {
                        getPropertyValue(name) {
                            return (
                                name ===
                                "--vscode-editor-background"
                                    ? " #F0F0F0 "
                                    : ""
                            );
                        }
                    };
                }
            }
        });

    assert.equal(
        resolver(
            "--vscode-editor-background",
            "#000000"
        ),
        "#F0F0F0"
    );
    assert.equal(
        resolver(
            "--vscode-missing",
            "#ABCDEF"
        ),
        "#ABCDEF"
    );
});

test("clasifica fondos claros y oscuros", () => {
    assert.equal(
        getColorAppearance("#1E1E1E"),
        "dark"
    );
    assert.equal(
        getColorAppearance(
            "rgb(245, 245, 245)"
        ),
        "light"
    );
});

// Paletas representativas del editor. La última es deliberadamente adversa:
// sin contraste entre texto y fondo, y con colores translúcidos.
const PALETTES = {
    "oscuro": {
        "editor-background": "#1F1F1F", "editor-foreground": "#CCCCCC", "editorWidget-background": "#202020",
        "panel-border": "#2B2B2B", focusBorder: "#0078D4", "input-background": "#313131", "input-foreground": "#CCCCCC",
        "sideBar-background": "#181818", "button-background": "#0078D4", "button-foreground": "#FFFFFF",
        "editorHoverWidget-background": "#202020", "symbolIcon-variableForeground": "#75BEFF",
        "symbolIcon-functionForeground": "#B180D7", "editorWarning-foreground": "#CCA700",
        "textLink-foreground": "#4DAAFC", "testing-iconPassed": "#73C991"
    },
    "claro": {
        "editor-background": "#FFFFFF", "editor-foreground": "#3B3B3B", "editorWidget-background": "#F8F8F8",
        "panel-border": "#E5E5E5", focusBorder: "#005FB8", "input-background": "#FFFFFF", "input-foreground": "#3B3B3B",
        "sideBar-background": "#F8F8F8", "button-background": "#005FB8", "button-foreground": "#FFFFFF",
        "editorHoverWidget-background": "#F8F8F8", "symbolIcon-variableForeground": "#007ACC",
        "symbolIcon-functionForeground": "#652D90", "editorWarning-foreground": "#BF8803",
        "textLink-foreground": "#005FB8", "testing-iconPassed": "#73C991"
    },
    "alto contraste oscuro": {
        "editor-background": "#000000", "editor-foreground": "#FFFFFF", contrastBorder: "#6FC3DF",
        contrastActiveBorder: "#F38518", "editorWidget-background": "#0C141F", "input-background": "#000000",
        "input-foreground": "#FFFFFF", "sideBar-background": "#000000", "button-foreground": "#FFFFFF"
    },
    "alto contraste claro": {
        "editor-background": "#FFFFFF", "editor-foreground": "#292929", contrastBorder: "#0F4A85",
        contrastActiveBorder: "#006BBD", "button-background": "#0F4A85", "button-foreground": "#FFFFFF",
        "editorWarning-foreground": "#895503"
    },
    "adverso": {
        "editor-background": "#808080", "editor-foreground": "#8A8A8A", "editorWidget-background": "rgba(255, 255, 0, 0.4)",
        "input-background": "#FFFFFF80", "input-foreground": "#EEEEEE", "button-background": "#FFEE00",
        "button-foreground": "#FFFFFF", focusBorder: "#80808040", "textLink-foreground": "no es un color"
    }
};
const resolverFor = palette => (name, fallback) => palette[name.replace("--vscode-", "")] ?? fallback;

function assertLegible(theme, label) {
    const { canvas, subgraph, branch, arrow, nodes } = theme;
    const frame = flattenColor(subgraph.fill, canvas.background);
    const check = (color, background, minimum, part) => {
        const value = contrastRatio(color, background);
        assert.ok(value >= minimum, `${label}, ${part}: ${value.toFixed(2)}`);
    };
    check(subgraph.text, frame, 4.5, "título");
    check(branch.text, flattenColor(branch.fill, frame), 4.5, "rótulo de rama");
    for (const surface of [frame, canvas.background]) { check(arrow.color, surface, 3, "flecha"); }
    assert.deepEqual(Object.keys(nodes), [...DIAGRAM_NODE_TYPES]);
    for (const [type, { fill, stroke, text }] of Object.entries(nodes)) {
        check(stroke, frame, 3, "contorno de " + type);
        // Una unión no lleva texto.
        if (type !== "merge") { check(text, flattenColor(fill, frame), 4.5, "texto de " + type); }
    }
}

test("los temas fijos son tokens completos, inmutables y legibles", () => {
    assert.deepEqual(getAvailableThemes().map(theme => theme.id),
        ["vscode", "classic", "modern", "pastel", "sober", "dark"]);
    for (const { id } of getAvailableThemes().slice(1)) {
        const { theme } = getTheme(id);
        assert.equal(theme.id, id);
        assert.equal(theme.appearance, id === "dark" ? "dark" : "light");
        assert.equal(getTheme(id), getTheme(id));
        for (const part of [theme, theme.canvas, theme.arrow, theme.branch, theme.subgraph, theme.nodes, theme.nodes.call]) {
            assert.ok(Object.isFrozen(part));
        }
        assertLegible(theme, id);
    }
    assert.equal(getTheme("no existe").theme.id, "vscode");
});

test("Moderno conserva sus rellenos y sólo oscurece el texto que no se leía", () => {
    const { nodes } = getTheme("modern").theme;
    assert.deepEqual(Object.fromEntries(Object.entries(nodes).map(([type, style]) => [type, style.fill])), {
        merge: "#64748B", process: "#45A7F9", call: "#90D2D0", start: "#5764AD", return: "#5764AD",
        decision: "#F6CB31", preparation: "#C5BEE9", read: "#56B698", write: "#D6D40D", structure: "#F2A98C"
    });
    assert.equal(nodes.start.text, "#FFFFFF");
    assert.equal(nodes.decision.text, "#1F2020");
});

test("el tema de VS Code se lee en cualquier paleta y no altera una que ya cumple", () => {
    for (const [name, palette] of Object.entries(PALETTES)) {
        assertLegible(createVSCodeTheme(resolverFor(palette)), name);
    }
    for (const name of ["oscuro", "claro"]) {
        const palette = PALETTES[name];
        const theme = createVSCodeTheme(resolverFor(palette));
        assert.equal(theme.canvas.background, palette["editor-background"]);
        assert.equal(theme.arrow.color, palette["editor-foreground"]);
        assert.equal(theme.nodes.process.stroke, palette["symbolIcon-variableForeground"]);
        assert.equal(theme.nodes.call.stroke, palette["symbolIcon-functionForeground"]);
        assert.equal(theme.nodes.decision.stroke, palette["editorWarning-foreground"]);
        assert.equal(theme.nodes.start.fill, palette["button-background"]);
        assert.equal(theme.nodes.start.text, palette["button-foreground"]);
    }
});

test("los estados se distinguen sobre el lienzo elegido, no sólo sobre el editor", () => {
    for (const [name, palette] of Object.entries(PALETTES)) {
        const resolveColor = resolverFor(palette);
        for (const { id } of getAvailableThemes()) {
            const { theme } = getTheme(id, { resolveColor });
            const colors = createDiagramStateColors(theme, { resolveColor });
            const { "--diagram-surface": surface, ...states } = colors;
            assert.equal(surface, theme.subgraph.fill);
            assert.equal(Object.keys(states).length, 9);
            for (const [state, color] of Object.entries(states)) {
                for (const surface of [theme.canvas.background, theme.subgraph.fill]) {
                    assert.ok(contrastRatio(color, surface) >= 3, `${name}/${id}: ${state} ${color}`);
                }
            }
            assert.equal(createDiagramStateColors(theme, { resolveColor, previous: colors }), colors);
        }
    }
    // Editor oscuro con un lienzo oscuro: el color del editor queda intacto.
    const resolveColor = resolverFor(PALETTES.oscuro);
    const on = id => createDiagramStateColors(getTheme(id, { resolveColor }).theme, { resolveColor });
    assert.equal(on("vscode")["--diagram-state-success"], "#73C991");
    assert.notEqual(on("classic")["--diagram-state-success"], "#73C991");
    // El recorrido no sigue al editor: es un verde vivo en cualquier lienzo.
    for (const { id } of getAvailableThemes()) {
        const { theme } = getTheme(id, { resolveColor });
        const green = on(id)["--diagram-state-execution"];
        const [red, high, blue] = green.slice(1).match(/../gu).map(pair => parseInt(pair, 16));
        assert.ok((high - Math.max(red, blue)) / high > 0.45, `${id}: ${green} es apagado`);
        for (const surface of [theme.canvas.background, theme.subgraph.fill]) { assert.ok(contrastRatio(green, surface) >= 4, `${id}: ${green}`); }
    }
});

test("sin cambios de color se conserva la misma configuración", () => {
    const colors = { ...PALETTES.oscuro };
    const first = getTheme("vscode", { resolveColor: resolverFor(colors) });
    assert.equal(getTheme("vscode", { resolveColor: resolverFor(colors), previous: first }), first);
    colors["editor-foreground"] = "#FFFFFF";
    const second = getTheme("vscode", { resolveColor: resolverFor(colors), previous: first });
    assert.notEqual(second, first);
    assert.equal(second.theme.arrow.color, "#FFFFFF");
    assert.notEqual(getTheme("vscode", { resolveColor: resolverFor(colors), previous: getTheme("dark") }), getTheme("dark"));
});

test("el ajuste de contraste es mínimo, conserva el tono y considera la transparencia", () => {
    assert.equal(contrastRatio("#000000", "#FFFFFF"), 21);
    assert.equal(ensureContrast("#767676", "#FFFFFF", 4.5), "#767676");
    const green = ensureContrast("#73C991", "#FFFFFF", 3);
    assert.ok(contrastRatio(green, "#FFFFFF") >= 3 && contrastRatio(green, "#FFFFFF") < 3.3);
    const [red, high, blue] = green.slice(1).match(/../gu).map(pair => parseInt(pair, 16));
    assert.ok(high > blue && blue > red, "Sigue siendo verde");
    // Negro al 25 % sobre blanco se ve gris claro: no basta con mirar su RGB.
    assert.ok(contrastRatio("#00000040", "#FFFFFF") < 2);
    assert.ok(contrastRatio(ensureContrast("#00000040", "#FFFFFF", 4.5), "#FFFFFF") >= 4.5);
    assert.equal(flattenColor("#00000080", "#FFFFFF"), "#7F7F7F");
    assert.equal(normalizeColor("#abc"), "#AABBCC");
    assert.equal(normalizeColor("url(#x)"), null);
});

test("un tema incompleto o con un valor activo se rechaza al definirlo", () => {
    const style = { fill: "#FFFFFF", stroke: "#000000", text: "#000000" };
    const base = {
        id: "prueba", name: "Prueba", canvas: { background: "#FFF" }, arrow: { color: "#000" },
        subgraph: style, nodes: forNodes(DIAGRAM_NODE_TYPES, style)
    };
    assert.equal(defineDiagramTheme(base).canvas.background, "#FFFFFF");
    const { merge, ...missing } = base.nodes;
    assert.ok(merge);
    assert.throws(() => defineDiagramTheme({ ...base, nodes: missing }), /prueba\.nodes\.merge\.fill/u);
    assert.throws(() => defineDiagramTheme({ ...base, arrow: { color: "var(--vscode-foreground)" } }), /arrow\.color/u);
    assert.throws(() => defineDiagramTheme({ ...base, canvas: {} }), /canvas\.background/u);
});

test("los temas no conocen el motor y los estados del lienzo no leen el editor directamente", () => {
    const folder = new URL("../frontend/src/themes/", import.meta.url);
    for (const file of readdirSync(folder, { recursive: true }).filter(name => name.endsWith(".js"))) {
        assert.doesNotMatch(readFileSync(new URL(file.replaceAll("\\", "/"), folder), "utf8"), /\.\.\/renderer/iu, file);
    }
    const css = readFileSync(new URL("../frontend/src/style.css", import.meta.url), "utf8");
    for (const [rule] of css.matchAll(/\.diagram-canvas svg[^{}]*\{[^}]*\}/gu)) {
        assert.doesNotMatch(rule, /--vscode-/u, rule);
    }
});

function containsCssVariable(value) {
    return allStrings(value)
        .some(text =>
            text.includes("var(") ||
            text.includes("--vscode-")
        );
}

function containsColorWithComma(value) {
    return allStrings(value)
        .some(text =>
            /^(?:rgb|hsl)a?\(/i
                .test(text)
        );
}

function allStrings(value) {
    if (typeof value === "string") {
        return [value];
    }

    if (
        !value ||
        typeof value !== "object"
    ) {
        return [];
    }

    return Object.values(value)
        .flatMap(allStrings);
}
