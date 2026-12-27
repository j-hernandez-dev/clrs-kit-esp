import { ASTFactory } from "../../ast/utils/ASTFactory.js";
import { isLibraryPath } from "../../ast/core/IncludeNode.js";
import { FrontendInputError } from "../../errors/FrontendErrors.js";
import { IncludeError } from "../../errors/IncludeError.js";
import { SemanticError } from "../../errors/SemanticError.js";
import { includeProblem } from "../../semantic/IncludeValidation.js";
import { tryParseSource } from "../LanguageFrontend.js";
import { assignASTSource, readSourceId } from "../SourceIdentity.js";
import {
    normalizeSourcePath,
    relativeSourcePath,
    resolveIncludeTarget,
    sourceBaseName,
    sourceDirectory
} from "./SourcePaths.js";

/**
 * Enlaza un archivo CLRS con los que incluye.
 *
 * - Cada archivo se carga una vez, en su primera aparición, y sus
 *   dependencias van antes que él: A incluye B y C, ambos incluyen D →
 *   D, B, C, A.
 * - Repetir un archivo en una misma cabecera, un ciclo o un archivo que no
 *   existe son errores en la línea `incluir` que los produce. Los problemas
 *   de un archivo incluido se informan en la línea `incluir` del archivo
 *   analizado por la que se llegó a él.
 * - Cada archivo ve sus propios nombres y los de lo que incluye, de forma
 *   transitiva; nunca los del archivo que lo incluye.
 *
 * - Una biblioteca no es un archivo: no se lee ni ocupa un lugar en el orden
 *   de ejecución. Se ve igual que un archivo, también de forma transitiva.
 *
 * La forma de las rutas del archivo analizado y sus bibliotecas repetidas las
 * informa su análisis semántico; aquí solo se omiten esas inclusiones.
 *
 * @param {{
 *   sourceId: string,
 *   sourceCode?: string|null,
 *   frontend?: ReturnType<import("../LanguageFrontend.js").parseSource>|null,
 *   resolver: import("./SourceResolver.js").SourceResolver,
 *   parse?: typeof tryParseSource
 * }} request
 * `frontend` es el análisis de `sourceCode`, si ya se hizo: el enlace marca sus
 * ubicaciones con el archivo.
 * @returns {LinkedProgram}
 */
export function linkProgram(request = {}) {
    return new ProgramLinker(request).link();
}

/** Resultado del enlace. Sus unidades están en orden de ejecución. */
export class LinkedProgram {

    #units;

    #order;

    constructor({ rootId, units, errors }) {
        this.rootId = rootId;
        this.#units = new Map(units.map(unit => [unit.id, unit]));
        this.#order = new Map(units.map((unit, index) => [unit.id, index]));
        this.units = Object.freeze(units);
        this.errors = Object.freeze(errors);
        this.root = this.#units.get(rootId);
        this.ast = combinePrograms(this.root, units);
        this.displayOptions = Object.freeze({
            rootSourceId: rootId,
            sourceName: sourceId => this.sourceName(sourceId)
        });

        Object.freeze(this);
    }

    get ok() {
        return this.errors.length === 0 && this.ast != null;
    }

    unit(sourceId) {
        return this.#units.get(sourceId) ?? null;
    }

    /** Archivos cuyos nombres puede usar `sourceId`, incluido él mismo. */
    visibleFrom(sourceId) {
        return this.unit(sourceId)?.visible ?? new Set();
    }

    /** Bibliotecas cuyos nombres puede usar `sourceId`. */
    librariesFrom(sourceId) {
        return this.unit(sourceId)?.libraries ?? new Set();
    }

    /** Posición del archivo en el orden de ejecución, o -1 si no está. */
    orderOf(sourceId) {
        return this.#order.get(sourceId) ?? -1;
    }

    /**
     * Inclusión del archivo analizado por la que se llegó a `sourceId`: ahí
     * se muestran los problemas de ese archivo. null para el propio archivo.
     */
    entryOf(sourceId) {
        return this.unit(sourceId)?.entry ?? null;
    }

    /**
     * Dónde chocan dos archivos que no se ven entre sí: el primer archivo, en
     * orden de ejecución, que ve a ambos, y su inclusión por la que llega al
     * que se carga después.
     *
     * @returns {{ sourceId: string, include: any }|null}
     */
    collisionSite(firstId, secondId) {
        const [, later] = [firstId, secondId]
            .sort((left, right) => this.orderOf(left) - this.orderOf(right));

        for (const unit of this.units) {
            if (!unit.visible?.has(firstId) || !unit.visible.has(secondId)) {
                continue;
            }

            const record = unit.includes.find(item =>
                item.status === "linked" &&
                this.visibleFrom(item.targetId).has(later)
            );

            return record == null
                ? null
                : { sourceId: unit.id, include: record.node };
        }

        return null;
    }

    /** Nombre del archivo respecto de la carpeta del archivo analizado. */
    sourceName(sourceId) {
        return relativeSourcePath(
            sourceDirectory(this.rootId),
            sourceId
        );
    }

    /**
     * Tabla de archivos del JavaScript generado y del depurador: las
     * identidades en orden de ejecución y sus nombres relativos al archivo
     * analizado. Un nombre nunca es una ruta absoluta: si un archivo está en
     * otra unidad, se usa solo su nombre. Las ubicaciones de un archivo
     * incluido llevan su posición en esta tabla (`sourceIndex`).
     */
    get runtimeSources() {
        const ids = this.units.map(unit => unit.id);
        const names = ids.map(id => {
            const name = this.sourceName(id);

            return normalizeSourcePath(name) == null
                ? name
                : sourceBaseName(id);
        });

        return Object.freeze({
            rootId: this.rootId,
            ids: Object.freeze(ids),
            names: Object.freeze(names)
        });
    }

    /**
     * Archivos de los que depende el resultado, aparte del analizado: los
     * enlazados y los que se buscaron sin encontrarse, que pueden aparecer.
     */
    get dependencies() {
        const ids = new Set();

        for (const unit of this.units) {
            if (unit.id !== this.rootId) {
                ids.add(unit.id);
            }

            for (const record of unit.includes) {
                if (record.targetId == null && record.candidate != null) {
                    ids.add(record.candidate);
                }
            }
        }

        return [...ids];
    }

    /** Un solo error para quien necesita lanzar, o null si no hay errores. */
    toError() {
        if (this.errors.length === 0) {
            return null;
        }

        return this.errors.every(error => error instanceof IncludeError)
            ? IncludeError.aggregate(this.errors)
            : this.errors[0];
    }
}

class ProgramLinker {

    constructor({
        sourceId,
        sourceCode = null,
        frontend = null,
        resolver,
        parse = tryParseSource
    }) {
        const declared = readSourceId({ sourceId });

        if (declared == null) {
            throw new FrontendInputError(
                "Para enlazar un programa hace falta la ruta de su archivo."
            );
        }

        if (
            typeof resolver?.canonicalize !== "function" ||
            typeof resolver?.read !== "function"
        ) {
            throw new TypeError(
                "El enlazador necesita un resolutor de fuentes con canonicalize y read."
            );
        }

        const normalized = normalizeSourcePath(declared);

        if (normalized == null) {
            throw new FrontendInputError(
                `La ruta del archivo a enlazar debe ser absoluta: «${declared}».`
            );
        }

        this.resolver = resolver;
        this.parse = parse;
        this.rootId = resolver.canonicalize(normalized) ?? normalized;
        this.rootCode = sourceCode;
        this.rootFrontend = frontend;
        this.units = new Map();
        this.order = [];
        this.stack = [];
        this.rootErrors = [];
        this.nestedErrors = new Map();
    }

    link() {
        const root = this.load(
            this.rootId,
            this.rootCode ?? this.readRoot()
        );

        if (root.ast == null) {
            return new LinkedProgram({
                rootId: this.rootId,
                units: [root],
                errors: root.errors
            });
        }

        this.visit(root, null);
        this.computeVisibility();

        return new LinkedProgram({
            rootId: this.rootId,
            units: this.order,
            errors: [
                ...this.rootErrors,
                ...this.surfaceNestedErrors(root)
            ].sort(byLocation)
        });
    }

    readRoot() {
        try {
            return this.resolver.read(this.rootId);
        } catch (cause) {
            throw new FrontendInputError(
                `No se pudo leer el archivo «${this.rootId}».`,
                null,
                { cause }
            );
        }
    }

    load(id, sourceCode, entry = null) {
        const parsed = id === this.rootId && this.rootFrontend != null
            ? { ok: true, value: { ...this.rootFrontend, ast: assignASTSource(this.rootFrontend.ast, id) }, errors: [] }
            : this.parse(sourceCode, { sourceId: id });
        const unit = {
            id,
            entry,
            sourceCode,
            ast: parsed.ok ? parsed.value.ast : null,
            // Tokens, CST y AST del análisis, para el editor.
            frontend: parsed.ok ? parsed.value : null,
            includes: [],
            dependencies: [],
            visible: null,
            libraries: new Set(),
            errors: parsed.ok ? [] : parsed.errors
        };

        this.units.set(id, unit);

        return unit;
    }

    /**
     * Recorrido en profundidad. `entry` es la inclusión del archivo analizado
     * por la que se llegó a esta unidad; null para el propio archivo.
     */
    visit(unit, entry) {
        this.stack.push(unit.id);

        const seen = new Map();

        for (const include of unit.ast.includes ?? []) {
            const record = this.resolveInclude(unit, include, entry ?? include, seen);

            unit.includes.push(Object.freeze(record));
        }

        this.stack.pop();
        this.order.push(unit);
    }

    resolveInclude(unit, include, entry, seen) {
        const pathNode = include.path;
        const path = pathNode?.value;
        const record = {
            node: include, path, candidate: null, targetId: null, library: null, status: "invalid"
        };
        const reason = includeProblem(path);

        if (reason != null) {
            if (unit.id !== this.rootId) {
                this.report(unit, entry, SemanticError.invalidIncludePath(pathNode, { reason, path }));
            }

            return record;
        }

        if (isLibraryPath(path)) {
            const first = seen.get(path);

            record.library = path;
            record.status = first == null ? "linked" : "duplicate";

            if (first != null && unit.id !== this.rootId) {
                this.report(unit, entry, SemanticError.duplicateLibrary(pathNode, first));
            }

            seen.set(path, first ?? pathNode);
            unit.libraries.add(path);
            return record;
        }

        const candidate = resolveIncludeTarget(unit.id, path);
        const targetId = this.resolver.canonicalize(candidate);
        const key = targetId ?? candidate;
        const first = seen.get(key);

        record.candidate = candidate;
        record.targetId = targetId;

        if (first != null) {
            record.status = "duplicate";
            this.report(unit, entry, IncludeError.duplicate(pathNode, first, targetId ?? candidate));
            return record;
        }

        seen.set(key, pathNode);

        if (targetId == null) {
            record.status = "not-found";
            this.report(unit, entry, IncludeError.notFound(pathNode, candidate));
            return record;
        }

        const cycleStart = this.stack.indexOf(targetId);

        if (cycleStart >= 0) {
            const cycle = [...this.stack.slice(cycleStart), targetId];

            record.status = "cycle";
            this.report(
                unit,
                entry,
                IncludeError.cycle(pathNode, cycle.map(id => this.displayName(id)), cycle)
            );
            return record;
        }

        let target = this.units.get(targetId);

        if (target == null) {
            let sourceCode;

            try {
                sourceCode = this.resolver.read(targetId);
            } catch (cause) {
                record.status = "unreadable";
                this.report(unit, entry, IncludeError.unreadable(pathNode, targetId, cause));
                return record;
            }

            target = this.load(targetId, sourceCode, entry);

            if (target.ast == null) {
                this.nestedFailure(target, entry);
            } else {
                this.visit(target, entry);
            }
        }

        if (target.ast == null) {
            record.status = "failed";
            return record;
        }

        record.status = "linked";
        unit.dependencies.push(targetId);

        return record;
    }

    /** Un archivo incluido que no se pudo analizar no se enlaza. */
    nestedFailure(target, entry) {
        this.order.push(target);

        for (const error of target.errors) {
            this.report(target, entry, error);
        }
    }

    report(unit, entry, error) {
        if (unit.id === this.rootId) {
            this.rootErrors.push(error);
            return;
        }

        const errors = this.nestedErrors.get(entry) ?? [];

        errors.push(error);
        this.nestedErrors.set(entry, errors);
    }

    surfaceNestedErrors(root) {
        return (root.ast.includes ?? [])
            .filter(include => this.nestedErrors.has(include))
            .map(include => {
                const record = root.includes.find(item => item.node === include);

                return IncludeError.inIncludedFile(
                    include.path,
                    this.nestedErrors.get(include),
                    record?.targetId ?? null
                );
            });
    }

    /** Las dependencias van antes en `order`: su visibilidad ya está lista. */
    computeVisibility() {
        for (const unit of this.order) {
            const visible = new Set([unit.id]);

            for (const dependency of unit.dependencies) {
                for (const id of this.units.get(dependency)?.visible ?? []) {
                    visible.add(id);
                }

                for (const library of this.units.get(dependency)?.libraries ?? []) {
                    unit.libraries.add(library);
                }
            }

            unit.visible = visible;
        }

        for (const unit of this.order) {
            Object.freeze(unit.dependencies);
            Object.freeze(unit.includes);
            Object.freeze(unit);
        }
    }

    displayName(sourceId) {
        return relativeSourcePath(sourceDirectory(this.rootId), sourceId);
    }
}

function byLocation(left, right) {
    return (
        (left.location?.startLine ?? 0) - (right.location?.startLine ?? 0) ||
        (left.location?.startColumn ?? 0) - (right.location?.startColumn ?? 0)
    );
}

/**
 * El programa completo: las instrucciones de cada archivo en orden de
 * ejecución, y sus estructuras. Conserva la cabecera y la ubicación del archivo
 * analizado.
 */
function combinePrograms(root, units) {
    if (root?.ast == null) {
        return null;
    }

    return ASTFactory.program(
        units.flatMap(unit => unit.ast?.statements ?? []),
        root.ast.location,
        root.ast.includes,
        units.flatMap(unit => unit.ast?.structures ?? [])
    );
}
