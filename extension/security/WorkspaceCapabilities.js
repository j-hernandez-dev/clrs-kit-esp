import { ApplicationError } from "../../src/api/shared/application.js";

export const WORKSPACE_TRUST_REQUIRED = "CLRS_WORKSPACE_TRUST_REQUIRED";

export const WorkspaceCapability = Object.freeze({
    RUN_PROGRAM: "run-program",
    DEBUG_PROGRAM: "debug-program",
    RUN_TESTS: "run-tests",
    PREPARE_GUI: "prepare-gui",
    WRITE_FILES: "write-files",
    EDIT_DIAGRAM_SOURCE: "edit-diagram-source",
    WRITE_PERSONAL_CONFIGURATION: "write-personal-configuration",
    USE_BROKER: "use-broker",
    USE_LLM_PROVIDER: "use-llm-provider"
});

const actions = {
    [WorkspaceCapability.RUN_PROGRAM]: "ejecutar programas CLRS",
    [WorkspaceCapability.DEBUG_PROGRAM]: "depurar programas CLRS",
    [WorkspaceCapability.RUN_TESTS]: "ejecutar pruebas CLRS",
    [WorkspaceCapability.PREPARE_GUI]: "preparar el entorno gráfico de CLRS",
    [WorkspaceCapability.WRITE_FILES]: "guardar o generar archivos desde CLRS",
    [WorkspaceCapability.EDIT_DIAGRAM_SOURCE]: "modificar el programa desde el diagrama",
    [WorkspaceCapability.WRITE_PERSONAL_CONFIGURATION]: "instalar instrucciones personales para Copilot CLI",
    [WorkspaceCapability.USE_BROKER]: "usar BROKER.95",
    [WorkspaceCapability.USE_LLM_PROVIDER]: "conectar con un proveedor de modelos desde BROKER.95"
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

/** Limita un puerto de efectos asíncronos sin trasladar la política al núcleo. */
export function guardWorkspacePort(capabilities, capability, port, methods) {
    return Object.freeze(Object.fromEntries(methods.map(method => {
        if (typeof port?.[method] !== "function") {
            throw ApplicationError.configuration("workspace effect", method + "()");
        }
        return [method, async (...args) => {
            capabilities.require(capability);
            return port[method](...args);
        }];
    })));
}
