import { canonicalSource, scanVisibleSources } from "../language/linking/IncludeHeader.js";
import { relativeSourcePath, sourceBaseName, sourceDirectory, sourceRoot } from "../language/linking/SourcePaths.js";
import { createRequirementProject } from "./RequirementProject.js";
import { RequirementSourceCache } from "./RequirementSource.js";

/**
 * Evita recorrer un disco entero si `#proyecto` queda en una carpeta muy
 * general. Se recorre por niveles, así que faltarían las más profundas.
 */
const MAX_DIRECTORIES = 5000;
// Abrir todos los archivos a la vez agotaría los que admite el sistema.
const FILES_AT_ONCE = 64;

/**
 * Carga el proyecto de un documento:
 *
 *  - con `#proyecto`, los `.clrs` de la carpeta más cercana hacia arriba que
 *    lo declara y de sus subcarpetas, salvo las que tienen su propio proyecto;
 *  - sin él, el documento y los archivos que incluye.
 *
 * @param {{
 *   sourceCode: string|null, documentName: string,
 *   readFunctions: (source: string) => Promise<import("./LinkTargets.js").FunctionLines>, sourcePath?: string|null,
 *   resolver?: import("../language/linking/SourceResolver.js").SourceResolver|null,
 *   sources?: RequirementSourceCache, maxDirectories?: number
 * }} document
 *   `documentName` nombra un documento sin guardar, que no tiene `sourcePath`.
 *   Con `sourceCode` null, el documento se lee del disco como los demás. Si su
 *   archivo ya no existe pero está dentro de un proyecto, se carga el proyecto.
 */
export async function loadRequirementProject({
    sourceCode, documentName, readFunctions, sourcePath = null, resolver = null,
    sources = new RequirementSourceCache(), maxDirectories = MAX_DIRECTORIES
}) {
    const documentId = sourcePath == null || resolver == null ? null : canonicalSource(resolver, sourcePath);

    if (documentId != null) {
        const reader = new ProjectReader({ resolver, sources, readFunctions, documentId, documentSource: sourceCode });
        const root = await reader.findRoot();

        if (root != null) {
            return reader.readProject(root, maxDirectories);
        }
    }

    const files = scanVisibleSources(sourceCode ?? resolver.read(documentId), { sourcePath, resolver }).map(({ id, name, sourceCode: text }) => ({
        sourceId: id,
        name: name ?? (id == null ? documentName : sourceBaseName(id)),
        source: sources.read(id, text)
    }));
    // Un documento guardado con `#proyecto` ya tiene raíz: aquí sólo puede
    // declararlo uno sin guardar.
    const declarations = documentId == null ? declarationsOf(files.slice(0, 1)) : [];

    await readFunctionsOf(files, readFunctions);

    return createRequirementProject({
        title: declarations[0]?.title ?? files[0].name,
        files,
        declarations
    });
}

class ProjectReader {
    #resolver;
    #sources;
    #readFunctions;
    #documentId;
    #documentSource;
    #files = new Map();
    #unreadable = new Set();

    constructor({ resolver, sources, readFunctions, documentId, documentSource }) {
        this.#resolver = resolver;
        this.#sources = sources;
        this.#readFunctions = readFunctions;
        this.#documentId = documentId;
        this.#documentSource = documentSource;
    }

    async findRoot() {
        let directory = sourceDirectory(this.#documentId);

        for (;;) {
            const { files } = await this.#list(directory);

            if (declarationsOf(await this.#readAll(files)).length > 0) {
                return directory;
            }

            if (directory === sourceRoot(directory) || isIgnoredDirectory(directory)) {
                return null;
            }

            directory = parentDirectory(directory);
        }
    }

    async readProject(root, maxDirectories) {
        const files = [];
        let declarations = [];
        let level = [root];
        let remaining = maxDirectories;
        let isPartial = false;

        while (level.length > 0) {
            const directories = level.slice(0, remaining);
            isPartial ||= directories.length < level.length;
            remaining -= directories.length;
            level = [];

            const listings = await Promise.all(directories.map(directory => this.#list(directory)));

            await this.#readAll(listings.flatMap(listing => listing.files));

            for (const listing of listings) {
                const found = await this.#readAll(listing.files);
                const declared = declarationsOf(found);

                if (listing.directory === root) {
                    declarations = declared;
                } else if (declared.length > 0) {
                    continue;
                }

                files.push(...found);
                level.push(...listing.directories.filter(directory => !isIgnoredDirectory(directory)));
            }
        }

        await readFunctionsOf(files, this.#readFunctions);

        const named = new Map(files.map(file => [file, { ...file, name: relativeSourcePath(root, file.sourceId) }]));

        return createRequirementProject({
            title: declarations[0].title ?? sourceBaseName(declarations[0].file.sourceId),
            root,
            isDeclared: true,
            files: [...named.values()],
            declarations: declarations.map(declaration => ({ ...declaration, file: named.get(declaration.file) })),
            unreadable: [...this.#unreadable].map(path => relativeSourcePath(root, path)),
            isPartial
        });
    }

    async #list(directory) {
        const { files, directories } = await this.#resolver.listDirectory(directory);
        const sources = files.filter(file => file.endsWith(".clrs"));

        // El documento puede no estar todavía en el disco.
        if (this.#documentSource != null && directory === sourceDirectory(this.#documentId) &&
            !sources.includes(this.#documentId)) {
            sources.push(this.#documentId);
        }

        return { directory, files: sources.sort(), directories: [...directories].sort() };
    }

    async #readAll(sourceIds) {
        const pending = sourceIds.filter(sourceId => !this.#files.has(sourceId));

        for (let index = 0; index < pending.length; index += FILES_AT_ONCE) {
            await Promise.all(pending.slice(index, index + FILES_AT_ONCE)
                .map(async sourceId => this.#files.set(sourceId, await this.#load(sourceId))));
        }

        return sourceIds.map(sourceId => this.#files.get(sourceId)).filter(file => file != null);
    }

    async #load(sourceId) {
        if (sourceId === this.#documentId && this.#documentSource != null) {
            return { sourceId, source: this.#sources.read(sourceId, this.#documentSource) };
        }

        try {
            return { sourceId, source: await this.#sources.load(sourceId, this.#resolver) };
        } catch {
            this.#unreadable.add(sourceId);
            return null;
        }
    }
}

const readFunctionsOf = (files, readFunctions) => Promise.all(files.map(({ source }) => source.readFunctions(readFunctions)));

function declarationsOf(files) {
    return files.flatMap(file => file.source.comments.projects.map(project => ({ file, ...project })));
}

function parentDirectory(directory) {
    return sourceDirectory(directory.slice(0, -1));
}

/** Dependencias, carpetas ocultas y salidas del kit, que empiezan con punto. */
function isIgnoredDirectory(directory) {
    const name = sourceBaseName(directory.slice(0, -1));

    return name.startsWith(".") || name === "node_modules";
}
