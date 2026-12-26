import {
    polynomialToCostExpression,
    requirePolynomial
} from "../algebra/NormalizedPolynomial.js";
import {
    EventualSign,
    constantOrder,
    isNonNegativeOrder,
    multiplyOrders,
    negatedOrder,
    powerOrder,
    signedSumOrders,
    withOrderMetadata
} from "./AsymptoticOrder.js";

export const ComplexityBoundKind =
    Object.freeze({
        TIGHT: "tight",
        UPPER: "upper",
        LOWER: "lower",
        UNKNOWN: "unknown"
    });

export const ComplexityEventualSign = EventualSign;

/**
 * Interpreta una forma polinómica normal sin confundir magnitud con ajuste.
 * Los coeficientes negativos se conservan para detectar cancelaciones. Si
 * dos términos incomparables tienen signos opuestos, sólo se afirma la cota
 * superior dada por la suma de sus magnitudes.
 */
export class ComplexityDomain {

    classifyPolynomial(
        polynomial,
        classifyAtom
    ) {
        requirePolynomial(polynomial);

        if (polynomial.isZero()) {
            return createComplexityValue({
                order: withOrderMetadata(
                    constantOrder(),
                    {
                        eventualSign:
                            ComplexityEventualSign
                                .ZERO,
                        normalForm:
                            polynomialToCostExpression(
                                polynomial
                            ),
                        evidence: [
                            "La forma polinómica normal cancela exactamente todos sus términos."
                        ]
                    }
                ),
                boundKind:
                    ComplexityBoundKind.TIGHT,
                eventualSign:
                    ComplexityEventualSign.ZERO,
                polynomial
            });
        }

        const terms = polynomial.terms.map(term => {
            const order = classifyPolynomialTerm(
                term,
                classifyAtom
            );

            return term.coefficient < 0
                ? negatedOrder(order)
                : order;
        });
        const unknown = terms.find(order =>
            !order.known
        );

        if (unknown != null) {
            return createComplexityValue({
                order: unknown,
                boundKind:
                    ComplexityBoundKind.UNKNOWN,
                eventualSign:
                    ComplexityEventualSign.UNKNOWN,
                polynomial
            });
        }

        const total = signedSumOrders(terms);
        // Con un término dividido por una variable (n·i⁻¹), el dominio no
        // ordena los monomios: n/i - i cambia de signo según la relación
        // entre n e i.
        const unordered = !terms.every(isNonNegativeOrder) &&
            terms.length > 1 &&
            terms.some(dividesByMeasure);
        const magnitude = unordered
            ? withOrderMetadata(total, {
                boundKind: total.boundKind === ComplexityBoundKind.TIGHT
                    ? ComplexityBoundKind.UPPER
                    : total.boundKind,
                eventualSign: ComplexityEventualSign.UNKNOWN
            })
            : total;
        const sign = magnitude.eventualSign;
        const boundKind = isNonNegativeOrder(magnitude) ||
            magnitude.boundKind !== ComplexityBoundKind.LOWER
            ? magnitude.boundKind
            : ComplexityBoundKind.UNKNOWN;
        const evidence = boundKind ===
            ComplexityBoundKind.TIGHT
            ? [
                "La forma normal conserva un término dominante positivo después de aplicar todas las cancelaciones."
            ]
            : [
                "La forma normal contiene términos dominantes con signo negativo o incomparable; se conserva la suma de magnitudes como cota superior."
            ];
        const order = withOrderMetadata(
            magnitude,
            {
                boundKind,
                eventualSign: sign,
                normalForm:
                    polynomialToCostExpression(
                        polynomial
                    ),
                evidence
            }
        );

        return createComplexityValue({
            order,
            boundKind,
            eventualSign: sign,
            polynomial
        });
    }
}

export function createComplexityValue({
    order,
    boundKind = ComplexityBoundKind.TIGHT,
    eventualSign =
        ComplexityEventualSign.UNKNOWN,
    polynomial = null
}) {
    return Object.freeze({
        kind: "complexity-domain-value",
        known: Boolean(order?.known),
        order,
        boundKind,
        eventualSign,
        polynomial
    });
}

function classifyPolynomialTerm(
    term,
    classifyAtom
) {
    if (term.factors.length === 0) {
        return constantOrder();
    }

    return multiplyOrders(
        term.factors.map(factor =>
            powerOrder(
                classifyAtom(
                    factor.expression
                ),
                factor.exponent
            )
        )
    );
}

function dividesByMeasure(order) {
    return order.terms.some(term =>
        Object.values(term.polynomial ?? {}).some(power => power < 0)
    );
}
