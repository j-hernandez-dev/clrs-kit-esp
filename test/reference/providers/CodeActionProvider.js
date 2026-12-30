import { requirePort } from "../../../src/api/shared/application.js";
import { createVSCodeOffsetRange, createVSCodeRange } from "../../../extension/adapters/VSCodeLocations.js";
import { DocumentProvider } from "./DocumentProvider.js";

export const CLRS_EXPLAIN_CORRECTION_COMMAND = "CLRS.explainCorrection";

/** Proyecta planes neutrales como acciones rápidas nativas de VS Code. */
export class CLRSCodeActionProvider extends DocumentProvider {

    constructor(options = {}) {
        super(options);
        this.correctionPlanner = requirePort(
            options.correctionPlanner, "correctionPlanner", ["planInequivocalCorrections"]);
        this.explanationPlanner = requirePort(
            options.explanationPlanner, "correctionExplanationPlanner", ["planExplanatoryCorrections"]);
        // Los avisos que también tienen corrección no están en el análisis del documento.
        this.derivedDiagnosticsServices = (options.derivedDiagnosticsServices ?? [])
            .map(service => requirePort(service, "derivedDiagnosticsService", ["diagnose"]));
    }

    provideCodeActions(document, range, context, cancellationToken) {
        return cancellationToken?.isCancellationRequested ? [] : this.respond(document, [], snapshot => {
            const request = {
                sourceCode: document.getText(),
                diagnostics: [...snapshot.diagnostics, ...this.derivedDiagnosticsServices.flatMap(service => service.diagnose(snapshot))]
            };
            const isRelevant = plan => range == null ||
                [plan.targetLocation, plan.diagnosticLocation].some(location => intersects(location, range));

            return [
                ...withoutRepeatedEdits(
                    this.correctionPlanner.planInequivocalCorrections(request).filter(isRelevant)
                ).map(plan => this.createEditAction(document, plan, context)),
                ...this.explanationPlanner.planExplanatoryCorrections(request).filter(isRelevant)
                    .map(plan => this.createExplanationAction(plan, context))
            ];
        });
    }

    createEditAction(document, plan, context) {
        const action = this.#createAction(plan, context);

        action.edit = new this.vscode.WorkspaceEdit();
        action.isPreferred = plan.preferred === true;

        for (const edit of plan.edits) {
            action.edit.replace(document.uri, createEditRange(this.vscode, document, edit), edit.newText);
        }

        return action;
    }

    createExplanationAction(plan, context) {
        const action = this.#createAction(plan, context);

        action.isPreferred = false;
        action.command = {
            command: CLRS_EXPLAIN_CORRECTION_COMMAND,
            title: plan.title,
            arguments: [plan.explanation]
        };

        return action;
    }

    async presentExplanation(explanation) {
        if (this.disposed || !isExplanation(explanation)) {
            return false;
        }

        await this.vscode.window.showInformationMessage(explanation.title, {
            modal: true,
            detail: [
                explanation.summary,
                "",
                "Qué puedes revisar:",
                ...explanation.guidance.map((item, index) => `${index + 1}. ${item}`)
            ].join("\n")
        });

        return true;
    }

    #createAction({ title, diagnosticCode }, context) {
        const action = new this.vscode.CodeAction(title, this.vscode.CodeActionKind.QuickFix);

        action.diagnostics = (Array.isArray(context?.diagnostics) ? context.diagnostics : [])
            .filter(({ code }) => (code?.value ?? code) === diagnosticCode);

        return action;
    }
}

/** Una edición abarca una ubicación o un rango de desplazamientos. */
function createEditRange(vscode, document, { location, startOffset, endOffset }) {
    return location == null
        ? createVSCodeOffsetRange(vscode, document, startOffset, endOffset)
        : createVSCodeRange(vscode, document, location);
}

/**
 * Dos diagnósticos del rango pueden tener la misma corrección, como dos
 * funciones de una biblioteca sin incluir: se ofrece una vez.
 */
function withoutRepeatedEdits(plans) {
    return [...Map.groupBy(plans, ({ edits }) => JSON.stringify(edits)).values()].map(([first]) => first);
}

function intersects(location, { start, end } = {}) {
    if (location == null || start == null || end == null) {
        return false;
    }

    const first = { line: location.startLine - 1, character: location.startColumn - 1 };
    const last = {
        line: (location.endLine ?? location.startLine) - 1,
        character: location.endColumn ?? location.startColumn
    };

    return comparePositions(last, start) >= 0 && comparePositions(first, end) <= 0;
}

function comparePositions(left, right) {
    return left.line - right.line || left.character - right.character;
}

function isExplanation(value) {
    return typeof value?.title === "string" && value.title.length > 0 &&
        typeof value.summary === "string" &&
        Array.isArray(value.guidance) &&
        value.guidance.every(item => typeof item === "string" && item.length > 0);
}
