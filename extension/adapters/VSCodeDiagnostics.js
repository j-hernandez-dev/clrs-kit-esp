import { createForeignRange, createVSCodeRange } from "./VSCodeLocations.js";

const DIAGNOSTIC_SOURCE = "CLRS";

/** Un aviso de la extensión, como lo muestra VS Code en el editor y en el panel Problemas. */
export function createVSCodeDiagnostic(vscode, document, { location, message, severity, code, unnecessary, related }) {
    const { Diagnostic, DiagnosticSeverity, DiagnosticTag } = vscode;
    const item = new Diagnostic(createVSCodeRange(vscode, document, location), message, {
        warning: DiagnosticSeverity.Warning,
        information: DiagnosticSeverity.Information,
        hint: DiagnosticSeverity.Hint
    }[severity] ?? DiagnosticSeverity.Error);

    item.code = code;
    item.source = DIAGNOSTIC_SOURCE;
    if (unnecessary === true) { item.tags = [DiagnosticTag.Unnecessary]; }

    const places = createRelatedInformation(vscode, related);

    if (places.length > 0) { item.relatedInformation = places; }

    return item;
}

/** Los lugares de otros archivos que explican el aviso: VS Code los muestra como enlaces debajo. */
function createRelatedInformation(vscode, related) {
    return (related ?? [])
        .filter(item => typeof item.location?.sourceId === "string")
        .map(({ location, message }) => new vscode.DiagnosticRelatedInformation(
            new vscode.Location(vscode.Uri.file(location.sourceId), createForeignRange(vscode, location)),
            message
        ));
}
