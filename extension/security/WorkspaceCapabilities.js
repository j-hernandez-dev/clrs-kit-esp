import { ApplicationError } from "../../src/api/shared/application.js";

export const WORKSPACE_TRUST_REQUIRED = "CLRS_WORKSPACE_TRUST_REQUIRED";

export const WorkspaceCapability = Object.freeze({
    RUN_PROGRAM: "run-program",
    DEBUG_PROGRAM: "debug-program",
    RUN_TESTS: "run-tests",
    WRITE_FILES: "write-files",
    EDIT_DIAGRAM_SOURCE: "edit-diagram-source",
    WRITE_PERSONAL_CONFIGURATION: "write-personal-configuration"
});

const actions = {
    [WorkspaceCapability.RUN_PROGRAM]: "ejecutar programas CLRS",
    [WorkspaceCapability.DEBUG_PROGRAM]: "depurar programas CLRS",
    [WorkspaceCapability.RUN_TESTS]: "ejecutar pruebas CLRS",
    [WorkspaceCapability.WRITE_FILES]: "guardar o generar archivos desde CLRS",
    [WorkspaceCapability.EDIT_DIAGRAM_SOURCE]: "modificar el programa desde el diagrama",
    [WorkspaceCapability.WRITE_PERSONAL_CONFIGURATION]: "instalar instrucciones personales para Copilot CLI"
};

/** La decisión se toma en el Host y se consulta de nuevo antes de cada acción. */
export function createWorkspaceCapabilities(workspace) {
    function check(capability) {
        if (!Object.hasOwn(actions, capability)) {
            throw new TypeError("Unknown CLRS workspace capability: " + capability);
        }
        if (workspace?.isTrusted === true) {
            return null;
        }

        return new ApplicationError(
            `El modo restringido no permite ${actions[capability]}. Para continuar, administra la confianza del espacio de trabajo en VS Code.`,
            { code: WORKSPACE_TRUST_REQUIRED }
        );
    }

    return Object.freeze({
        check,
        require(capability) {
            const denied = check(capability);
            if (denied) { throw denied; }
        }
    });
}
