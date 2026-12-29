// Compilación, exportación, runtime y traza del host.
export { TerminalUI } from "../../application/presenters/TerminalUI.js";
export { TestResultsPresenter } from "../../application/presenters/TestResultsPresenter.js";
export { GenerateJavaScriptUseCase } from "../../application/usecases/GenerateJavaScriptUseCase.js";
export { RunTestsUseCase } from "../../application/usecases/RunTestsUseCase.js";
export { findDebugStatements, findDeclaredFunctions } from "../../compiler/runtime/DebugStatements.js";
export { JavaScriptExportProfiles } from "../../compiler/export/JavaScriptExportProfile.js";
export { GuiRuntimePreparation } from "../../compiler/gui/GuiRuntimePreparation.js";
export { CompilationService } from "../../compiler/services/CompilationService.js";
export { NodeGtkDependencyManager } from "../../infrastructure/gui/NodeGtkDependencyManager.js";
export { createTemporaryRunFilesSync, removeAbandonedRunFiles, RunFilesPrefix } from "../../infrastructure/process/TemporaryRunFiles.js";
export { NodeSourceResolver } from "../../infrastructure/sources/NodeSourceResolver.js";
export { createTerminalEnvironment } from "../../infrastructure/process/ProcessEnvironment.js";
export { RuntimePerformanceMonitor } from "../../performance/RuntimePerformanceMonitor.js";
export { ExecutionTraceService } from "../../runtime/ExecutionTraceService.js";
export { decodeExecutionTraceLine } from "../../runtime/ExecutionTraceProtocol.js";
