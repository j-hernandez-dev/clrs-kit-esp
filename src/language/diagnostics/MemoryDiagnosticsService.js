import { unwrapGroup } from "../../ast/expressions/GroupExpressionNode.js";
import { describeExpression } from "../../ast/utils/ExpressionText.js";
import { EndCause } from "../../semantic/MemoryFacts.js";
import { findMemoryProblems, MemoryProblem as P } from "../../semantic/MemoryFlow.js";
import { MemoryFunctionName as M } from "../../standard-library/LibraryNames.js";
import { LanguageDiagnosticSeverity } from "./LanguageDiagnostic.js";

const NO_DIAGNOSTICS = Object.freeze([]);
const DIAGNOSTICS_BY_SNAPSHOT = new WeakMap();

/**
 * Avisos sobre la memoria de un programa sin errores: lo que siempre fallará al llegar a una
 * línea, y lo que se perderá. No impiden ejecutarlo: así se puede ver qué ocurre.
 */
export class MemoryDiagnosticsService {

    /** @param {{ ok: boolean, ast: any, semanticModel: any, linked: any }} snapshot */
    diagnose(snapshot) {
        if (snapshot?.ok !== true || snapshot.semanticModel == null) { return NO_DIAGNOSTICS; }

        const known = DIAGNOSTICS_BY_SNAPSHOT.get(snapshot);

        if (known !== undefined) { return known; }

        const { ast, linked = null, semanticModel } = snapshot;
        const isOwn = ({ node: { location } }) => linked === null || location?.sourceId === linked.rootId;
        const diagnostics = Object.freeze(findMemoryProblems(linked?.ast ?? ast, semanticModel)
            .filter(isOwn)
            .map(createWarning));

        DIAGNOSTICS_BY_SNAPSHOT.set(snapshot, diagnostics);

        return diagnostics;
    }
}

const place = ({ startLine }) => `la línea ${startLine}`;

const ENDINGS = {
    [EndCause.MOVED]: (name, line) => [`«${name}» ya no tiene su bloque: se transfirió en ${line}.`, "Aquí se transfirió."],
    [EndCause.RELEASED]: (name, line, isRelease) => [
        isRelease ? `«${name}» ya se liberó en ${line}.` : `«${name}» apunta a un bloque que se liberó en ${line}.`, "Aquí se liberó."],
    [EndCause.LEFT]: (name, line) => [`«${name}» dejó de ser dueño de su bloque en ${line}.`, "Aquí dejó de ser su dueño."],
    [EndCause.RESIZED]: (name, line) => [
        `«${name}» apunta al bloque de antes de «${M.RESIZE}», en ${line}. Usa el puntero que devolvió esa llamada.`, "Aquí cambió de bloque."],
    [EndCause.LOAN]: (name, line) => [`«${name}» es un préstamo que terminó en ${line}.`, "Aquí terminó."]
};

/** Lo que dice cada aviso, y lo que necesita su corrección. */
const DESCRIBE = {
    [P.ENDED]({ node, ended, isRelease = false }) {
        const [message, related] = ENDINGS[ended.cause](node.name, place(ended.location), isRelease);

        return { message, related: [{ message: related, location: ended.location }] };
    },
    [P.NULL]: ({ node }) => ({ message: `«${node.name}» vale NULO aquí: no apunta a ningún bloque.` }),
    [P.COPY]({ node: { name }, isShared, isPlace }) {
        const ways = [
            ...(isShared ? [[M.SHARE, "añade otro dueño"]] : []),
            [M.TRANSFER, isShared ? "pasa el suyo" : "pasa la propiedad"],
            ...(isPlace ? [] : [[M.LEND, "deja usarlo"]]),
            ...(isShared ? [] : [[M.CLONE, "crea otro bloque igual"]])
        ];
        const text = ways.map(([way, effect]) => `«${way}(${name})» ${effect}`);

        return {
            message: `«${name}» ${isShared ? "es dueño de un bloque compartido, y así no se copia" : "tiene la propiedad de su bloque, y un bloque sólo tiene un dueño"}. ` +
                `${text.slice(0, -1).join(", ")} y ${text.at(-1)}.`,
            data: { kind: "memory-copy", name, functions: ways.map(([way]) => way) }
        };
    },
    [P.MEMBER]({ node, object, type, isMethod, similar }) {
        const owner = describeExpression(unwrapGroup(object));
        const kind = isMethod ? "método" : "campo";

        if (typeof type === "string") {
            return { message: `«${owner}» apunta a un elemento de «${type}», que no tiene ${kind}s.` };
        }

        return {
            message: `«${owner}» apunta a una estructura «${type.name}», que no tiene el ${kind} «${node.name}».` +
                (similar === null ? "" : ` ¿Quisiste escribir «${similar}»?`),
            ...(similar === null ? {} : { data: { kind: "similar-name", similar } })
        };
    },
    [P.INDEX]: ({ name, index, count }) => ({
        message: `El índice ${index} está fuera del bloque «${name}», que tiene ${count === 1 ? "1 elemento: el 0" : `${count} elementos: del 0 al ${count - 1}`}.`
    }),
    [P.MISFIT]: ({ reason }) => ({ message: reason }),
    [P.READ_ONLY]: ({ node }) => ({
        message: `«${node.name}» es un préstamo de lectura, que no permite cambiar el bloque. Para eso está «${M.LEND_MUTABLE}».`
    }),
    [P.LOCAL_LOAN]: ({ owner }) => ({
        message: `Este préstamo es de «${owner}», que termina con la función. Un préstamo no puede durar más que el dueño: devuelve «${owner}».`
    }),
    [P.UNSTORED]({ name, isOwned, pointer }) {
        if (name === M.RESIZE) {
            const variable = describeExpression(pointer);

            return {
                message: `Nadie guarda lo que devuelve «${name}», y «${variable}» deja de servir. Guárdalo, como en «${variable} = ${name}(${variable}, 10)».`,
                data: { kind: "memory-unstored", name: variable }
            };
        }

        return {
            message: isOwned
                ? "Nadie guarda este bloque, y se libera al terminar la instrucción."
                : "Nadie guarda este bloque, y no se podrá usar ni liberar. Guárdalo en una variable."
        };
    }
};

function createWarning(problem) {
    const { message, data = null, related = null } = DESCRIBE[problem.kind](problem);

    return Object.freeze({
        code: `CLRS_MEMORY_${problem.kind.replace("-", "_").toUpperCase()}`,
        message,
        phase: "memory",
        severity: LanguageDiagnosticSeverity.WARNING,
        location: problem.node.location,
        ...(data === null ? {} : { data: Object.freeze(data) }),
        ...(related === null ? {} : { related: Object.freeze(related) })
    });
}
