import {
    build
} from "esbuild";
import {
    mkdir,
    rm
} from "node:fs/promises";
import path from "node:path";
import {
    fileURLToPath
} from "node:url";

const projectRoot = path.resolve(
    fileURLToPath(
        new URL("..", import.meta.url)
    )
);
const outputDirectory = path.join(
    projectRoot,
    "extension-dist"
);

if (
    path.dirname(outputDirectory) !==
        projectRoot ||
    path.basename(outputDirectory) !==
        "extension-dist"
) {
    throw new Error(
        "Unsafe extension bundle output path."
    );
}

await rm(outputDirectory, {
    recursive: true,
    force: true
});
await mkdir(outputDirectory, {
    recursive: true
});

const { metafile } = await build({
    absWorkingDir: projectRoot,
    entryPoints: [path.join(projectRoot, "extension", "extension.js")],
    outfile: path.join(outputDirectory, "extension.js"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    sourcemap: false,
    minifySyntax: true,
    treeShaking: true,
    legalComments: "none",
    external: ["vscode"],
    metafile: true,
    logLevel: "warning"
});
const { bytes, modules } = summarize(metafile);

console.log(`Extension Host bundle: ${formatBytes(bytes)}, ${modules} modules`);

function summarize(metafile) {
    return {
        modules:
            Object.keys(
                metafile.inputs
            ).length,
        bytes:
            Object.values(
                metafile.outputs
            ).reduce(
                (total, output) =>
                    total + output.bytes,
                0
            )
    };
}

function formatBytes(bytes) {
    return `${(
        bytes / 1024 / 1024
    ).toFixed(2)} MB`;
}
