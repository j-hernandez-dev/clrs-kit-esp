// Fachada histórica. El código nuevo ensambla el runtime con el contexto del artefacto.
import { buildProgramRuntime } from "./runtime/ProgramRuntimeSource.js";

export const { dependencies, library: standartLibrary, endProgram } = buildProgramRuntime();
