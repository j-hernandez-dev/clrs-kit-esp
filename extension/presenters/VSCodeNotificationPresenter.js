import {
    formatDeveloperError,
    formatLanguageError,
    shouldLogDeveloperError
} from "../../src/api/shared/diagnostics.js";

export class VSCodeNotificationPresenter {

    constructor(vscodeWindow, options = {}) {
        this.window = vscodeWindow;
        this.developerLogger =
            options.developerLogger ??
            console;
    }

    /** Con botones, da el que se pulse. */
    info(message, ...buttons) {
        return this.window.showInformationMessage(message, ...buttons);
    }

    /** @param {any} error un error o su mensaje */
    error(error) {
        return this.window.showErrorMessage(typeof error === "string" ? error : formatLanguageError(error));
    }

    present(result) {
        if (result.ok) { return result; }

        for (const error of result.errors) {
            this.error(error);

            if (
                shouldLogDeveloperError(error)
            ) {
                const writer =
                    this.developerLogger.error ??
                    this.developerLogger.log;

                writer?.call(
                    this.developerLogger,
                    formatDeveloperError(error)
                );
            }
        }

        return result;
    }
}
