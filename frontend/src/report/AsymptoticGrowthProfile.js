const SAMPLE_SIZES = Object.freeze([
    0,
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10
]);

export function createAsymptoticGrowthProfile(
    notation
) {
    const expression = normalizeExpression(
        notation
    );
    const family = classifyFamily(expression);

    if (family == null) {
        return Object.freeze({
            available: false,
            notation: String(notation ?? "O(?)"),
            family: "unknown",
            samples: Object.freeze([])
        });
    }

    const samples = SAMPLE_SIZES.map(size =>
        Object.freeze({
            size,
            time: safeGrowthValue(
                family.evaluate(size)
            )
        })
    );

    return Object.freeze({
        available: true,
        notation: String(notation),
        family: family.id,
        rank: family.rank,
        samples: Object.freeze(samples)
    });
}

function normalizeExpression(notation) {
    const value = String(notation ?? "")
        .trim()
        .replace(/²/gu, "^2")
        .replace(/³/gu, "^3")
        .replace(/√/gu, "sqrt ")
        .replace(/\s+/gu, " ");
    const match = value.match(
        /^(?:O|Θ|Ω)\((.*)\)$/u
    );

    // Sólo se dibuja un orden explícito. Un texto como «No determinado»
    // contiene letras que parecerían una variable y daría una recta falsa.
    return (match?.[1] ?? "")
        .trim()
        .toLocaleLowerCase("en");
}

function classifyFamily(expression) {
    if (
        expression.length === 0 ||
        expression.includes("?")
    ) {
        return null;
    }

    if (expression.includes("!")) {
        return family(
            "factorial",
            10,
            factorial
        );
    }

    if (isQuasiPolynomial(expression)) {
        return family(
            "quasi-polynomial",
            8,
            size => Math.pow(
                size,
                Math.log2(
                    Math.max(size, 2)
                )
            )
        );
    }

    const exponentialBase =
        numericExponentialBase(expression);

    if (exponentialBase != null) {
        return family(
            "exponential",
            9,
            size => Math.pow(
                exponentialBase,
                size
            )
        );
    }

    const polynomialDegree =
        dominantPolynomialDegree(expression);

    if (polynomialDegree != null) {
        if (polynomialDegree < 1) {
            return family(
                "sublinear",
                3,
                size => Math.pow(
                    size,
                    polynomialDegree
                )
            );
        }

        if (polynomialDegree > 1) {
            return family(
                "polynomial",
                Math.min(
                    7,
                    4 + polynomialDegree
                ),
                size => Math.pow(
                    size,
                    polynomialDegree
                )
            );
        }
    }

    if (/\bsqrt\b/u.test(expression)) {
        return family(
            "sublinear",
            3,
            Math.sqrt
        );
    }

    if (
        /(?:^|\s)(?!log\b)[a-z]\w*(?:\s*\^[^\s]+)?\s+log(?:_|\b)/iu
            .test(expression)
    ) {
        return family(
            "linearithmic",
            5,
            size =>
                size * Math.log2(
                    Math.max(size, 1)
                )
        );
    }

    const logarithmDepth =
        countLogarithms(expression);

    if (logarithmDepth > 0) {
        return family(
            logarithmDepth > 1
                ? "iterated-logarithmic"
                : "logarithmic",
            logarithmDepth > 1 ? 1 : 2,
            size => iteratedLog(
                size,
                logarithmDepth
            )
        );
    }

    if (hasVariable(expression)) {
        return family(
            "linear",
            4,
            size => size
        );
    }

    return family(
        "constant",
        0,
        () => 1
    );
}

function family(id, rank, evaluate) {
    return { id, rank, evaluate };
}

function isQuasiPolynomial(expression) {
    return (
        /[a-z]\s*\^\s*\([^)]*log/iu
            .test(expression) ||
        /[a-z]\s*\^\s*[a-z]/iu
            .test(expression)
    );
}

function numericExponentialBase(expression) {
    const match = expression.match(
        /(?:^|\s|\()([0-9]+(?:\.[0-9]+)?)\s*\^\s*(?:[a-z]|\()/iu
    );
    const value = Number(match?.[1]);

    return Number.isFinite(value) && value > 1
        ? value
        : null;
}

function dominantPolynomialDegree(expression) {
    const degrees = [...expression.matchAll(
        /[a-z]\s*\^\s*(-?[0-9]+(?:\.[0-9]+)?|k)\b/giu
    )].map(match =>
        match[1] === "k"
            ? 4
            : Number(match[1])
    ).filter(Number.isFinite);

    return degrees.length === 0
        ? null
        : Math.max(...degrees);
}

function hasVariable(expression) {
    const withoutLogarithms = expression
        .replace(/\blog(?:_[0-9]+)?\b/giu, "");

    return /\b[a-z]\w*\b/iu
        .test(withoutLogarithms);
}

function countLogarithms(expression) {
    return (
        expression.match(/\blog(?:_[0-9]+)?\b/giu) ??
        []
    ).length;
}

function iteratedLog(size, depth) {
    let value = Math.max(size, 1);

    for (let index = 0; index < depth; index += 1) {
        value = Math.log2(
            Math.max(value, 1)
        );
    }

    return value;
}

function factorial(size) {
    let value = 1;

    for (let factor = 2; factor <= size; factor += 1) {
        value *= factor;
    }

    return value;
}

function safeGrowthValue(value) {
    if (!Number.isFinite(value)) {
        return 1_000_000_000_000;
    }

    return Math.min(
        1_000_000_000_000,
        Math.max(0, value)
    );
}

/**
 * Color de la curva: del extremo bajo al alto según el orden. Los extremos
 * son canales RGB que la gráfica toma del tema activo de VS Code.
 */
export function growthColor(rank, scale, alpha = 1) {
    return `rgba(${growthChannels(rank, scale).join(", ")}, ${alpha})`;
}

export function growthChannels(rank, { low, high }) {
    const ratio = Math.min(
        1,
        Math.max(0, (rank ?? 0) / 10)
    );

    return low.map(
        (start, index) => Math.round(
            start + (high[index] - start) * ratio
        )
    );
}

export function formatGrowthTime(value) {
    return new Intl.NumberFormat("es-MX", {
        maximumFractionDigits: 2,
        notation:
            Math.abs(value) >= 1_000_000
                ? "compact"
                : "standard"
    }).format(value);
}
