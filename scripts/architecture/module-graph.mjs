import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import path from "node:path";

import { Linter } from "eslint";
import { DirectedCallGraph } from "../../src/call-graph/DirectedCallGraph.js";

const ROOTS = ["src", "extension", "frontend/src"];
const SOURCE_EXTENSION = /\.[cm]?jsx?$/u;
// `?inline` pide a Vite el contenido de un recurso en lugar de su dirección.
const INLINE_ASSET = /(?<=\.(?:png|ttf))\?inline$/u;
const TYPED_SOURCE_EXTENSION = /(?<!\.d)\.(?:[cm]?ts|tsx)$/u;
const BROWSER_ENTRY = "frontend/src/main.jsx";

export async function collectModuleGraph(root) {
    const files = listSourceFiles(root);
    const known = new Set(files);
    const linter = new Linter();
    const modules = [];

    for (const file of files) {
        const source = await readFile(path.join(root, file), "utf8");
        const references = sourceReferences(linter, file, source)
            .map(reference => resolveReference(root, known, file, reference));
        modules.push({
            file,
            lines: source === "" ? 0 : source.replace(/\r?\n$/u, "").split(/\r?\n/u).length,
            references
        });
    }

    const edges = modules.flatMap(({ file, references }) => {
        const targets = new Set(references.filter(ref => ref.category === "module").map(ref => ref.target));
        return [...targets].sort().map(target => ({ source: file, target }));
    });
    const graph = new DirectedCallGraph({
        vertices: files,
        edges,
        getVertexId: vertex => vertex,
        getEdgeSource: edge => edge.source,
        getEdgeTarget: edge => edge.target
    });
    if (!known.has(BROWSER_ENTRY)) {
        throw new Error(`Falta el punto de entrada del navegador: ${BROWSER_ENTRY}`);
    }

    const browserModules = reachableModules(graph, BROWSER_ENTRY);
    const unresolved = referenceOccurrences(modules, ref => ref.category === "unresolved");
    const computed = referenceOccurrences(modules, ref => ref.category === "computed");
    return {
        roots: ROOTS,
        summary: {
            moduleCount: files.length,
            filesByRoot: countBy(files, rootOf),
            localEdgeCount: edges.length,
            edgesBetweenRoots: countBy(crossingEdges(edges, rootOf), edge => route(edge, rootOf)),
            edgesBetweenAreas: countBy(crossingEdges(edges, areaOf), edge => route(edge, areaOf)),
            cycles: graph.recursiveComponents().map(component => component.vertexIds),
            unresolvedCount: unresolved.length,
            computedCount: computed.length,
            browserEntry: BROWSER_ENTRY,
            browserReachableModuleCount: browserModules.size,
            browserPlatformReferences: referenceOccurrences(
                modules.filter(module => browserModules.has(module.file)),
                ref => ref.category === "node" || ref.specifier === "vscode"
            )
        },
        edgesBetweenRoots: crossingEdges(edges, rootOf),
        unresolved,
        computed,
        modules
    };
}

function listSourceFiles(root) {
    const output = execFileSync("git", [
        "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...ROOTS
    ], { cwd: root, encoding: "utf8" });
    const files = [...new Set(output.split("\0").filter(Boolean))]
        .filter(file => existsSync(path.join(root, file)));
    const typed = files.filter(file => TYPED_SOURCE_EXTENSION.test(file));
    if (typed.length > 0) {
        throw new Error(
            "Amplía el analizador de arquitectura antes de introducir fuentes TypeScript: "
            + typed.join(", ")
        );
    }
    return files.filter(file => SOURCE_EXTENSION.test(file)).sort();
}

function sourceReferences(linter, file, source) {
    const references = [];
    const remember = (node, specifier, kind) => references.push({
        line: node.loc.start.line,
        kind,
        specifier: literalSpecifier(specifier)
    });
    const messages = linter.verify(source, {
        files: ["**/*.{js,jsx,mjs,cjs}"],
        linterOptions: { reportUnusedDisableDirectives: "off" },
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: file.endsWith(".cjs") ? "commonjs" : "module",
            parserOptions: { ecmaFeatures: { jsx: true } }
        },
        plugins: {
            architecture: {
                rules: {
                    "collect-imports": {
                        create() {
                            return {
                                ImportDeclaration: node => remember(node, node.source, "import"),
                                ExportAllDeclaration: node => remember(node, node.source, "reexport-all"),
                                ExportNamedDeclaration(node) {
                                    if (node.source) { remember(node, node.source, "reexport"); }
                                },
                                ImportExpression: node => remember(node, node.source, "dynamic-import"),
                                CallExpression(node) {
                                    const { callee } = node;
                                    if (callee.type === "Identifier" && callee.name === "require") {
                                        remember(node, node.arguments[0], "require");
                                    }
                                    if (callee.type !== "MemberExpression") { return; }
                                    const property = callee.computed
                                        ? literalSpecifier(callee.property)
                                        : callee.property.name;
                                    if (callee.object.type === "Identifier") {
                                        if (callee.object.name === "module" && property === "require") {
                                            remember(node, node.arguments[0], "require");
                                        } else if (callee.object.name === "require" && property === "resolve") {
                                            remember(node, node.arguments[0], "require-resolve");
                                        }
                                    } else if (callee.object.type === "MetaProperty" &&
                                        callee.object.meta.name === "import" &&
                                        callee.object.property.name === "meta" &&
                                        ["glob", "globEager"].includes(property)) {
                                        // Una expansión Vite puede introducir dependencias que no vemos en el AST.
                                        remember(node, null, "import-glob");
                                    }
                                }
                            };
                        }
                    }
                }
            }
        },
        rules: { "architecture/collect-imports": "error" }
    }, { filename: file });
    if (messages.length > 0) {
        const details = messages.map(message => `${message.line ?? 0}: ${message.message}`);
        throw new Error(`No se pudo analizar ${file}: ${details.join("; ")}`);
    }
    return references;
}

function literalSpecifier(node) {
    if (typeof node?.value === "string") {
        return node.value;
    }
    if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
        return node.quasis[0].value.cooked;
    }
    return null;
}

function resolveReference(root, known, file, found) {
    if (found.specifier === null) {
        return { ...found, category: "computed" };
    }
    const specifier = found.specifier.replace(INLINE_ASSET, "");
    const reference = { ...found, specifier };
    if (!specifier.startsWith("./") && !specifier.startsWith("../")) {
        return { ...reference, category: isBuiltin(specifier) ? "node" : "external" };
    }
    const base = path.posix.join(path.posix.dirname(file), specifier);
    const extensions = [".js", ".jsx", ".mjs", ".cjs"];
    const candidates = [base, ...extensions.map(ext => base + ext), ...extensions.map(ext => base + "/index" + ext)];
    for (const target of candidates) {
        if (known.has(target)) {
            return { ...reference, category: "module", target };
        }
        if (!target.startsWith("../") && SOURCE_EXTENSION.test(target) && existsSync(path.join(root, target))) {
            return { ...reference, category: "outside-graph", target };
        }
    }
    if (!base.startsWith("../") && existsSync(path.join(root, base))) {
        return { ...reference, category: "outside-graph", target: base };
    }
    return { ...reference, category: "unresolved" };
}

function reachableModules(graph, entry) {
    const seen = new Set();
    const pending = [entry];
    while (pending.length > 0) {
        const file = pending.pop();
        if (seen.has(file)) { continue; }
        seen.add(file);
        for (const { target } of graph.outgoing(file)) {
            pending.push(target);
        }
    }
    return seen;
}

function referenceOccurrences(modules, predicate) {
    return modules.flatMap(({ file, references }) => references.filter(predicate)
        .map(reference => ({ file, ...reference })));
}

function rootOf(file) {
    return ROOTS.find(root => file.startsWith(`${root}/`));
}

function areaOf(file) {
    const root = rootOf(file);
    const relative = file.slice(root.length + 1);
    return relative.includes("/") ? `${root}/${relative.split("/")[0]}` : root;
}

function crossingEdges(edges, groupOf) {
    return edges.filter(edge => groupOf(edge.source) !== groupOf(edge.target));
}

function route(edge, groupOf) {
    return `${groupOf(edge.source)} -> ${groupOf(edge.target)}`;
}

function countBy(values, keyOf) {
    const counts = new Map();
    for (const value of values) {
        const key = keyOf(value);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Object.fromEntries([...counts.keys()].sort().map(key => [key, counts.get(key)]));
}
