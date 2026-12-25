import path from "node:path";
import { NodeGtkDependencyManager } from "../../infrastructure/gui/NodeGtkDependencyManager.js";
import { GuiRuntimePreparation } from "../../compiler/gui/GuiRuntimePreparation.js";
import { NodeProgramRunner } from "../../compiler/adapters/NodeProgramRunner.js";

// La CLI solo ejecuta: el servicio sin análisis de costo arranca más rápido.
import {
    ProgramCompilationService
} from "../../compiler/services/ProgramCompilationService.js";
import {
    NodeSourceFileReader
} from "../adapters/NodeSourceFileReader.js";
import {
    createCliConfiguration
} from "../config/CliConfiguration.js";
import {
    CliController
} from "../controllers/CliController.js";
import {
    ConsolePresenter
} from "../presenters/ConsolePresenter.js";
import {
    GuiRuntimeProgressPresenter
} from "../presenters/GuiRuntimeProgressPresenter.js";
import {
    RunProgramUseCase
} from "../usecases/RunProgramUseCase.js";
import { RunTestsUseCase } from "../usecases/RunTestsUseCase.js";
import { TestResultsPresenter } from "../presenters/TestResultsPresenter.js";
import { TestExecutor, TestSessionProcess } from "../../testing/program/index.js";
import { isTestFile } from "../../standard-library/testing/TestConventions.js";

/**
 * Raíz de composición del ejecutable de consola.
 */
export function createCliApplication(
    options = {}
) {
    const config =
        createCliConfiguration(
            options.config
        );
    const guiRuntimeProgressPresenter =
        options.guiRuntimeProgressPresenter ??
        new GuiRuntimeProgressPresenter({
            logger:
                options.logger ?? console,
            stream:
                options.standardOutput ??
                process.stdout,
            environment:
                options.environment ??
                process.env
        });
    const compilationService =
        options.compilationService ??
        new ProgramCompilationService({
            runtimeSignal: options.signal,
            programRunner: options.programRunner ?? new NodeProgramRunner({
                command: options.nodeCommand,
                environment: options.environment,
                logger: options.logger,
                developerLogger: options.developerLogger,
                standardOutput: options.standardOutput,
                debug: options.debug,
                // El entrypoint ya convierte las señales del padre en una cancelación explícita.
                ...(options.signal ? { signalSource: null } : {})
            }),
            runtimePreparation: options.runtimePreparation ?? (options.extensionRoot ? new GuiRuntimePreparation({
                dependencyManager: new NodeGtkDependencyManager({ extensionRoot: options.extensionRoot,
                    nodeCommand: options.nodeCommand,
                    onState: state =>
                        guiRuntimeProgressPresenter
                            .present(state) }),
                getFactorySource: options.getGuiFactorySource
            }) : null)
        });
    const sourceFileReader =
        options.sourceFileReader ??
        new NodeSourceFileReader();
    const presenter =
        options.presenter ??
        new ConsolePresenter({
            logger:
                options.logger ?? console,
            developerLogger:
                options.developerLogger ??
                options.logger ??
                console,
            debug:
                options.debug,
            successExitCode:
                config.successExitCode,
            failureExitCode:
                config.failureExitCode
        });
    const runProgramUseCase =
        options.runProgramUseCase ??
        new RunProgramUseCase({
            compilationService
        });
    const runTestsUseCase =
        options.runTestsUseCase ??
        new RunTestsUseCase({
            compilationService,
            testExecutor: new TestExecutor({
                generator: compilationService.generator,
                runtimePreparation: compilationService.runtimePreparation,
                sessionProcess: new TestSessionProcess({
                    command: options.nodeCommand,
                    environment: options.environment
                })
            })
        });
    const controller =
        options.controller ??
        new CliController({
            sourceFileReader,
            runProgramUseCase,
            presenter,
            resolvePath:
                options.resolvePath ??
                path.resolve,
            getDisplayName:
                options.getDisplayName ??
                path.basename,
            // Depurar sigue ejecutando el archivo como un programa.
            isTestFile: sourcePath => options.isDebugging !== true && isTestFile(sourcePath),
            runTestsUseCase,
            testPresenter: options.testPresenter ?? new TestResultsPresenter({
                logger: options.logger,
                standardOutput: options.standardOutput,
                environment: options.environment
            }),
            successExitCode: config.successExitCode,
            failureExitCode: config.failureExitCode,
            signal: options.signal,
            // Las rutas relativas parten de donde las busca un programa normal.
            workingDirectory: options.workingDirectory ?? process.cwd()
        });

    return Object.freeze({
        config,
        compilationService,
        sourceFileReader,
        presenter,
        runProgramUseCase,
        controller,
        execute:
            args => controller.execute(args),
        dispose: () =>
            guiRuntimeProgressPresenter
                .dispose?.()
    });
}
