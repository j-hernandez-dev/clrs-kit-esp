import { Identifier } from "../../lexer/tokens/Index.js";
import { SourceReading } from "../intelligence/SourceReading.js";
import {
    diagnosticCodeValue, locationOf, requestedDiagnostics, requireSourceCode, withoutRepeatedPlans
} from "./CorrectionPlans.js";

/** Los diagnósticos que dependen de una decisión del usuario y quién la explica. */
const EXPLANATIONS = new Map([
    ["CLRS_UNDEFINED_IDENTIFIER", explainUndefined],
    ["CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT", explainEarlyRead],
    ["CLRS_VARIABLE_OUT_OF_SCOPE", explainScope]
]);
const NO_EDITS = Object.freeze([]);

/**
 * Convierte diagnósticos ambiguos en orientación determinista. Sus planes no
 * contienen ediciones: explican las decisiones que el usuario debe tomar.
 */
export class CLRSCorrectionExplanationPlanner {

    /** @param {{ sourceCode: string, diagnostics?: object[], diagnostic?: object }} request */
    planExplanatoryCorrections(request = {}) {
        const sourceCode = requireSourceCode(request.sourceCode);
        const diagnostics = requestedDiagnostics(request)
            .filter(({ code, location }) => EXPLANATIONS.has(diagnosticCodeValue(code)) && location != null);

        if (diagnostics.length === 0) {
            return Object.freeze([]);
        }

        const reading = new SourceReading(sourceCode);

        return withoutRepeatedPlans(diagnostics.map(diagnostic => createPlan(reading, diagnostic)));
    }
}

function createPlan(reading, { code, data, location }) {
    const diagnosticCode = diagnosticCodeValue(code);
    const word = reading.wordAt({ line: location.startLine, column: location.startColumn });
    const isName = word?.tokenType === Identifier;
    const { id, action, title, summary, guidance } = EXPLANATIONS.get(diagnosticCode)({
        ...data,
        name: isName ? `«${word.image}»` : "este nombre",
        isCall: isName && reading.hasArguments(word),
        // `Nombre(a, b)` solo en su línea también es el encabezado de una función sin escribir.
        mayBeDeclaration: isName && reading.isHeader(word)
    });

    return Object.freeze({
        id: `explain:${id}:${location.startLine}:${location.startColumn}`,
        correctionId: id,
        title: `Explicar ${action}`,
        preferred: false,
        diagnosticCode,
        diagnosticLocation: locationOf(location),
        edits: NO_EDITS,
        explanation: Object.freeze({ title, summary, guidance: Object.freeze(guidance) })
    });
}

function explainUndefined({ name, isCall, mayBeDeclaration }) {
    return isCall ? {
        id: "create-undefined-function",
        action: `cómo crear ${name}`,
        title: `No existe una declaración para ${name}`,
        summary: "La llamada aporta un nombre y argumentos, pero no determina por sí sola los parámetros ni el valor de retorno correctos.",
        guidance: [
            ...(mayBeDeclaration
                ? ["Si la estás declarando, escribe sus instrucciones debajo, con sangría: un comentario no basta."]
                : []),
            `Comprueba si el nombre ${name} contiene un error de escritura.`,
            "Si la función es nueva, declara un parámetro por cada dato que necesite recibir.",
            "Decide si debe retornar un resultado y utiliza la llamada de acuerdo con esa decisión."
        ]
    } : {
        id: "initialize-undefined-variable",
        action: `cómo inicializar ${name}`,
        title: `${name} se utiliza antes de tener un valor`,
        summary: "CLRS no puede elegir un valor inicial sin conocer el propósito de la variable.",
        guidance: [
            `Comprueba primero si ${name} está escrito correctamente.`,
            "Si es una variable nueva, asígnale un valor antes de esta lectura.",
            "Elige un valor inicial compatible con el problema; no siempre debe ser cero."
        ]
    };
}

/** `shadowsOuter`: fuera de la función hay una variable con ese nombre. */
function explainEarlyRead({ name, shadowsOuter = false }) {
    return {
        id: "assign-before-first-read",
        ...(shadowsOuter ? {
            action: `por qué ${name} es local en esta función`,
            title: `En esta función, ${name} es una variable local`,
            summary: "Una función que asigna un nombre crea su propia variable; no modifica la variable exterior del mismo nombre.",
            guidance: [
                "Si necesitas el valor exterior, recíbelo como parámetro y retorna el resultado para asignarlo fuera.",
                "Si quieres una variable propia, asígnale un valor antes de leerla o usa otro nombre."
            ]
        } : {
            action: `cómo asignar ${name} antes de leerla`,
            title: `${name} se lee antes de su primera asignación`,
            summary: "Una variable existe a partir de su primera asignación; antes de ella no tiene valor.",
            guidance: [
                `Mueve la asignación de ${name} antes de esta lectura, si el orden lo permite.`,
                "Si necesitas un valor inicial, asígnalo antes; la asignación posterior lo actualizará.",
                "Elige un valor inicial compatible con el problema; no siempre debe ser cero."
            ]
        })
    };
}

/** `loopVariable`: el nombre sólo lo asigna el encabezado de un `para`. */
function explainScope({ name, loopVariable = false }) {
    return {
        id: "declare-before-block",
        ...(loopVariable ? {
            action: `por qué ${name} no existe después del ciclo`,
            title: `${name} pertenece al ciclo «para»`,
            summary: "La variable de control de un «para» existe sólo dentro del ciclo que la controla.",
            guidance: [
                `Si necesitas su último valor, asigna ${name} antes del ciclo: entonces el «para» la reutiliza y la conserva después.`,
                "También puedes guardar el valor que necesites en otra variable asignada antes del ciclo."
            ]
        } : {
            action: `cómo usar ${name} fuera de su bloque`,
            title: `${name} sólo existe dentro del bloque donde se asignó`,
            summary: "Una variable asignada dentro de un «si», «sino» o «mientras» termina con ese bloque, aunque se asigne en todas las ramas.",
            guidance: [
                `Asigna ${name} antes del bloque con un valor inicial; dentro del bloque, la asignación la actualizará.`,
                "Comprueba que el valor inicial tenga sentido cuando el bloque no se ejecute."
            ]
        })
    };
}
