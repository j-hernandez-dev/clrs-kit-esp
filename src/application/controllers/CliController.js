import {
    ApplicationError
} from "../../errors/ApplicationError.js";
import {
    applicationFailure
} from "../ApplicationResult.js";
import {
    requireFunction,
    requirePort
} from "../ports/ApplicationPorts.js";

export class CliController {

    constructor(options = {}) {
        this.sourceFileReader =
            requirePort(
                options.sourceFileReader,
                "sourceFileReader",
                ["read"]
            );
        this.runProgramUseCase =
            requirePort(
                options.runProgramUseCase,
                "runProgramUseCase",
                ["execute"]
            );
        this.presenter =
            requirePort(
                options.presenter,
                "presenter",
                ["present"]
            );
        this.resolvePath =
            requireFunction(
                options.resolvePath,
                "resolvePath"
            );
        this.getDisplayName =
            options.getDisplayName ??
            (sourcePath => sourcePath);
        // Un archivo de pruebas ejecuta sus pruebas en vez del programa.
        this.isTestFile = options.isTestFile ?? (() => false);
        this.runTestsUseCase = options.runTestsUseCase ?? null;
        this.testPresenter = options.testPresenter ?? null;
        // Quien muestra los pasos de cada prueba, si los pidió.
        this.testTrace = options.testTrace ?? null;
        this.successExitCode = options.successExitCode ?? 0;
        this.failureExitCode = options.failureExitCode ?? 1;
        this.signal = options.signal ?? null;
        this.workingDirectory = options.workingDirectory ?? null;
    }

    async execute(args = []) {
        const fileArgument = args[0];

        if (!fileArgument) {
            const result =
                applicationFailure(
                    ApplicationError
                        .invalidRequest(
                            "Debe indicar un archivo CLRS."
                        )
                );

            return {
                result,
                exitCode:
                    this.presenter
                        .present(result)
            };
        }

        const sourcePath =
            this.resolvePath(fileArgument);
        let sourceCode;

        try {
            sourceCode =
                await this.sourceFileReader
                    .read(sourcePath);
        } catch (error) {
            const result =
                applicationFailure(error);

            return {
                result,
                exitCode:
                    this.presenter
                        .present(
                            result,
                            {
                                displayName:
                                    this.getDisplayName(
                                        sourcePath
                                    )
                            }
                        )
            };
        }

        if (this.isTestFile(sourcePath)) {
            return this.executeTests({ sourceCode, sourcePath });
        }

        const result =
            await this.runProgramUseCase
                .execute({
                    sourceCode,
                    sourcePath
                });
        const exitCode =
            this.presenter.present(
                result,
                {
                    displayName:
                        this.getDisplayName(
                            sourcePath
                        )
                }
            );

        return {
            result,
            exitCode
        };
    }

    /** El código de salida dice si alguna prueba no pasó, para usarlo en una integración continua. */
    async executeTests({ sourceCode, sourcePath }) {
        const displayName = this.getDisplayName(sourcePath);
        let isStarted = false;
        const begin = () => {
            if (!isStarted) {
                isStarted = true;
                this.testPresenter.begin(displayName);
            }
        };
        const result = await this.runTestsUseCase.execute({
            sourceCode,
            sourcePath,
            workingDirectory: this.workingDirectory,
            signal: this.signal,
            recordsSteps: this.testTrace != null,
            onStart: test => { begin(); this.testPresenter.start(test); },
            onResult: outcome => {
                begin();
                this.testPresenter.result(outcome);
                this.testTrace?.result(outcome);
            }
        });

        if (!result.ok) {
            return { result, exitCode: this.presenter.present(result, { displayName }) };
        }

        begin();
        if (result.value.isCancelled) { this.testTrace?.cancel(); }

        return { result, exitCode: this.testPresenter.end(result.value) ? this.successExitCode : this.failureExitCode };
    }
}
