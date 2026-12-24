import { canonicalSource, scanVisibleSources } from "../language/linking/IncludeHeader.js";
import { relativeSourcePath, sourceBaseName, sourceDirectory, sourceRoot } from "../language/linking/SourcePaths.js";
import { createRequirementProject } from "./RequirementProject.js";
import { RequirementSourceCache } from "./RequirementSource.js";

/**
 * Evita recorrer un disco entero si `@proyecto` queda en una carpeta muy
 * general. Se recorre por niveles, así que faltarían las más profundas.
 */
const MAX_DIRECTORIES = 5000;

/**
 * Carga el proyecto de un documento:
 *
 *  - con `@proyecto`, los `.clrs` de la carpeta más cercana hacia arriba que
 *    lo declara y de sus subcarpetas, salvo las que tienen su propio proyecto;
 *  - sin él, el documento y los archivos que incluye.
 *
 * @param {{
 *   sourceCode: string|null, documentName: string, sourcePath?: string|null,
 *   resolver?: import("../language/linking/SourceResolver.js").SourceResolver|null,
 *   sources?: RequirementSourceCache, maxDirectories?: number
 * }} document
 *   `documentName` nombra un documento sin guardar, que no tiene `sourcePath`.
 *   Con `sourceCode` null, el documento se lee del disco como los demás. Si su
 *   archivo ya no existe pero está dentro de un proyecto, se carga el proyecto.
 */
export async function loadRequirementProject({
    sourceCode, documentName, sourcePath = null, resolver = null,
    sources = new RequirementSourceCache(), maxDirectories = MAX_DIRECTORIES
}) {
    const documentId = sourcePath == null || resolver == null ? null : canonicalSource(resolver, sourcePath);

    if (documentId != null) {
        const reader = new ProjectReader({ resolver, sources, documentId, documentSource: sourceCode });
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
    // Un documento guardado con `@proyecto` ya tiene raíz: aquí sólo puede
    // declararlo uno sin guardar.
    const declarations = documentId == null ? declarationsOf(files.slice(0, 1)) : [];

    return createRequirementProject({
        title: declarations[0]?.title ?? files[0].name,
        files,
        declarations
    });
}

class ProjectReader {
    #resolver;
    #sources;
    #documentId;
    #documentSource;
    #files = new Map();
    #unreadable = new Set();

    constructor({ resolver, sources, documentId, documentSource }) {
        this.#resolver = resolver;
        this.#sources = sources;
        this.#documentId = documentId;
        this.#documentSource = documentSource;
    }

    async findRoot() {
        let directory = sourceDirectory(this.#documentId);

        for (;;) {
            const { files } = await this.#list(directory);

            if (declarationsOf(this.#readAll(files)).length > 0) {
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

            for (const listing of await Promise.all(directories.map(directory => this.#list(directory)))) {
                const found = this.#readAll(listing.files);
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

    #readAll(sourceIds) {
        return sourceIds.map(sourceId => this.#read(sourceId)).filter(file => file != null);
    }

    #read(sourceId) {
        if (!this.#files.has(sourceId)) {
            this.#files.set(sourceId, this.#load(sourceId));
        }

        return this.#files.get(sourceId);
    }

    #load(sourceId) {
        let text = this.#documentSource;

        if (sourceId !== this.#documentId || text == null) {
            try {
                text = this.#resolver.read(sourceId);
            } catch {
                this.#unreadable.add(sourceId);
                return null;
            }
        }

        return { sourceId, source: this.#sources.read(sourceId, text) };
    }
}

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
