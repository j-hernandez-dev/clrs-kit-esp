import { randomUUID } from "node:crypto";
import { createTemporaryRunFiles } from "../../infrastructure/process/TemporaryRunFiles.js";
import { createGenerationContext } from "../GenerationContext.js";

export function createExecutionGenerationContext() {
    return createGenerationContext("run_" + randomUUID().replaceAll("-", ""));
}

/** Sólo esta fase abre un directorio o escribe el artefacto. */
export async function materializeArtifact(artifact, fileEmitter, {
    createRunFiles = createTemporaryRunFiles, assertActive = () => {}
} = {}) {
    assertActive();
    const files = artifact.temporary ? await createRunFiles() : null;
    try {
        assertActive();
        const materialized = files ? artifact.withTemporaryFiles(files) : artifact;
        await fileEmitter.writeArtifact(materialized);
        // No se borra una salida persistente ya escrita: sólo la ejecución posee su temporal.
        if (files) { assertActive(); }
        return materialized;
    } catch (error) {
        await files?.dispose();
        throw error;
    }
}
