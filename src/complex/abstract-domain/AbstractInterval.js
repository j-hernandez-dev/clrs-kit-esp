import { roundingToward } from "../../standard-library/Rounding.js";

/** Intervalos `[lower, upper]` de números, con extremos que pueden ser infinitos. */

export const AbstractSign =
    Object.freeze({
        NEGATIVE: "negative",
        NON_POSITIVE: "non-positive",
        ZERO: "zero",
        NON_NEGATIVE: "non-negative",
        POSITIVE: "positive",
        UNKNOWN: "unknown"
    });

export const UNKNOWN_INTERVAL =
    createAbstractInterval(
        -Infinity,
        Infinity
    );

export function createAbstractInterval(
    lower = -Infinity,
    upper = Infinity
) {
    const normalizedLower = Number(lower);
    const normalizedUpper = Number(upper);

    if (
        Number.isNaN(normalizedLower) ||
        Number.isNaN(normalizedUpper) ||
        normalizedLower > normalizedUpper
    ) {
        throw new TypeError(
            "An abstract interval requires lower <= upper numeric bounds."
        );
    }

    return Object.freeze({
        lower: normalizedLower,
        upper: normalizedUpper
    });
}

export function intersectIntervals(left, right) {
    const lower = Math.max(
        left.lower,
        right.lower
    );
    const upper = Math.min(
        left.upper,
        right.upper
    );

    return lower > upper
        ? null
        : createAbstractInterval(
            lower,
            upper
        );
}

export function signOfInterval(interval) {
    if (interval.lower === 0 && interval.upper === 0) {
        return AbstractSign.ZERO;
    }

    if (interval.lower > 0) {
        return AbstractSign.POSITIVE;
    }

    if (interval.lower >= 0) {
        return AbstractSign.NON_NEGATIVE;
    }

    if (interval.upper < 0) {
        return AbstractSign.NEGATIVE;
    }

    if (interval.upper <= 0) {
        return AbstractSign.NON_POSITIVE;
    }

    return AbstractSign.UNKNOWN;
}

export function normalizeInterval(interval) {
    if (interval == null) {
        return UNKNOWN_INTERVAL;
    }

    return createAbstractInterval(
        interval.lower,
        interval.upper
    );
}

export function addIntervals(left, right) {
    return createAbstractInterval(
        addBounds(left.lower, right.lower),
        addBounds(left.upper, right.upper)
    );
}

export function subtractIntervals(left, right) {
    return createAbstractInterval(
        subtractBounds(left.lower, right.upper),
        subtractBounds(left.upper, right.lower)
    );
}

export function multiplyIntervals(left, right) {
    if (
        !Number.isFinite(left.lower) ||
        !Number.isFinite(left.upper) ||
        !Number.isFinite(right.lower) ||
        !Number.isFinite(right.upper)
    ) {
        if (
            left.lower === 0 &&
            left.upper === 0 ||
            right.lower === 0 &&
            right.upper === 0
        ) {
            return createAbstractInterval(0, 0);
        }

        return UNKNOWN_INTERVAL;
    }

    const values = [
        left.lower * right.lower,
        left.lower * right.upper,
        left.upper * right.lower,
        left.upper * right.upper
    ];

    return createAbstractInterval(
        Math.min(...values),
        Math.max(...values)
    );
}

export function divideIntervals(left, right) {
    if (
        right.lower <= 0 &&
        right.upper >= 0 ||
        !Number.isFinite(left.lower) ||
        !Number.isFinite(left.upper) ||
        !Number.isFinite(right.lower) ||
        !Number.isFinite(right.upper)
    ) {
        return UNKNOWN_INTERVAL;
    }

    return multiplyIntervals(
        left,
        createAbstractInterval(
            1 / right.upper,
            1 / right.lower
        )
    );
}

export function powerInterval(left, right) {
    if (
        right.lower !== right.upper ||
        !Number.isFinite(right.lower) ||
        right.lower < 0 ||
        !Number.isFinite(left.lower) ||
        !Number.isFinite(left.upper)
    ) {
        return UNKNOWN_INTERVAL;
    }

    const exponent = right.lower;

    if (!Number.isInteger(exponent)) {
        return left.lower >= 0
            ? createAbstractInterval(
                Math.pow(left.lower, exponent),
                Math.pow(left.upper, exponent)
            )
            : UNKNOWN_INTERVAL;
    }

    const values = [
        Math.pow(left.lower, exponent),
        Math.pow(left.upper, exponent)
    ];

    if (
        exponent % 2 === 0 &&
        left.lower <= 0 &&
        left.upper >= 0
    ) {
        values.push(0);
    }

    return createAbstractInterval(
        Math.min(...values),
        Math.max(...values)
    );
}

export function roundInterval(interval, direction) {
    const { round } = roundingToward(direction);

    return createAbstractInterval(
        roundBound(interval.lower, round),
        roundBound(interval.upper, round)
    );
}

export function absoluteInterval(interval) {
    if (interval.lower >= 0) {
        return interval;
    }

    if (interval.upper <= 0) {
        return createAbstractInterval(
            negateBound(interval.upper),
            negateBound(interval.lower)
        );
    }

    return createAbstractInterval(
        0,
        Math.max(
            Math.abs(interval.lower),
            Math.abs(interval.upper)
        )
    );
}

export function extremumInterval(intervals, operation) {
    if (operation === "minimum") {
        return createAbstractInterval(
            Math.min(...intervals.map(item => item.lower)),
            Math.min(...intervals.map(item => item.upper))
        );
    }

    return createAbstractInterval(
        Math.max(...intervals.map(item => item.lower)),
        Math.max(...intervals.map(item => item.upper))
    );
}

export function logarithmicInterval(interval, base = Math.E) {
    if (
        interval.lower < 1 ||
        base <= 0 ||
        base === 1
    ) {
        return UNKNOWN_INTERVAL;
    }

    return createAbstractInterval(
        Math.log(interval.lower) /
            Math.log(base),
        Number.isFinite(interval.upper)
            ? Math.log(interval.upper) /
                Math.log(base)
            : Infinity
    );
}

export function rootInterval(interval, exponent = 1 / 2) {
    if (interval.lower < 0 || exponent <= 0) {
        return UNKNOWN_INTERVAL;
    }

    return createAbstractInterval(
        Math.pow(interval.lower, exponent),
        Number.isFinite(interval.upper)
            ? Math.pow(interval.upper, exponent)
            : Infinity
    );
}

export function exponentialInterval(interval, base = Math.E) {
    if (base <= 0 || base === 1) {
        return UNKNOWN_INTERVAL;
    }

    return createAbstractInterval(
        Number.isFinite(interval.lower)
            ? Math.pow(base, interval.lower)
            : interval.lower === -Infinity
                ? 0
                : Infinity,
        Number.isFinite(interval.upper)
            ? Math.pow(base, interval.upper)
            : interval.upper === -Infinity
                ? 0
                : Infinity
    );
}

export function joinIntervals(left, right) {
    return createAbstractInterval(
        Math.min(left.lower, right.lower),
        Math.max(left.upper, right.upper)
    );
}

function addBounds(left, right) {
    if (
        left === -Infinity &&
        right === Infinity ||
        left === Infinity &&
        right === -Infinity
    ) {
        return left === -Infinity
            ? -Infinity
            : Infinity;
    }

    return left + right;
}

function subtractBounds(left, right) {
    return addBounds(
        left,
        negateBound(right)
    );
}

export function negateBound(value) {
    return value === Infinity
        ? -Infinity
        : value === -Infinity
            ? Infinity
            : -value;
}

function roundBound(value, round) {
    return Number.isFinite(value)
        ? round(value)
        : value;
}
