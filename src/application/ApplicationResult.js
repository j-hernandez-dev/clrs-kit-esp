// @ts-check

import {
    ApplicationError
} from "../errors/ApplicationError.js";
import {
    LanguageError
} from "../errors/LanguageError.js";

/** @template T @typedef {{ok: true, value: T, errors: [], metadata: object}} ApplicationSuccess */
/** @typedef {{ok: false, value: null, errors: LanguageError[], metadata: object}} ApplicationFailure */

/**
 * @template T
 * @param {T} value
 * @param {object} [metadata]
 * @returns {ApplicationSuccess<T>}
 */
export function applicationSuccess(
    value,
    metadata = {}
) {
    return {
        ok: true,
        value,
        errors: [],
        metadata
    };
}

/**
 * @param {unknown} errors
 * @param {object} [metadata]
 * @returns {ApplicationFailure}
 */
export function applicationFailure(
    errors,
    metadata = {}
) {
    const errorList =
        Array.isArray(errors)
            ? errors
            : [errors];

    return {
        ok: false,
        value: null,
        errors: errorList.map(
            normalizeApplicationError
        ),
        metadata
    };
}

/** @param {unknown} error */
export function normalizeApplicationError(
    error
) {
    if (error instanceof LanguageError) {
        return error;
    }

    return new ApplicationError(
        error instanceof Error
            ? error.message
            : "Unknown application error.",
        {
            cause: error,
            audience: "developer",
            publicMessage:
                "Ocurrió un error interno en la aplicación."
        }
    );
}

/**
 * @template T
 * @param {() => T} operation
 * @param {object} [metadata]
 * @returns {Promise<ApplicationSuccess<Awaited<T>> | ApplicationFailure>}
 */
export async function tryApplicationOperation(
    operation,
    metadata = {}
) {
    try {
        return applicationSuccess(
            await operation(),
            metadata
        );
    } catch (error) {
        return applicationFailure(
            error,
            metadata
        );
    }
}

/**
 * @template T
 * @param {() => T} operation
 * @param {object} [metadata]
 * @returns {ApplicationSuccess<T> | ApplicationFailure}
 */
export function tryApplicationOperationSync(
    operation,
    metadata = {}
) {
    try {
        return applicationSuccess(
            operation(),
            metadata
        );
    } catch (error) {
        return applicationFailure(
            error,
            metadata
        );
    }
}
