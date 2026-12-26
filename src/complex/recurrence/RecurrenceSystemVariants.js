import { createRecurrenceSystem } from "./RecurrenceSystem.js";

/** Sistemas que resultan de elegir una alternativa de cada recurrencia. */

const MAX_SYSTEM_VARIANTS = 256;

export function expandSystemVariants(system) {
    const alternatives =
        system.equations.map(
            equation => ({
                equation,
                forms:
                    equation.forms.filter(
                        form =>
                            form.recursive
                    )
            })
        );
    const count =
        alternatives.reduce(
            (total, item) =>
                total *
                item.forms.length,
            1
        );

    if (count > MAX_SYSTEM_VARIANTS) {
        return {
            variants:
                [upperEnvelope(system)],
            truncated: true
        };
    }

    const variants = [];

    enumerateVariants(
        alternatives,
        0,
        [],
        equations => {
            variants.push(
                recurrenceVariant(
                    system,
                    equations,
                    "tight"
                )
            );
        }
    );

    return {
        variants,
        truncated: false
    };
}

function enumerateVariants(
    alternatives,
    index,
    selected,
    accept
) {
    if (index === alternatives.length) {
        accept([...selected]);
        return;
    }

    const item = alternatives[index];

    for (const form of item.forms) {
        selected.push({
            ...item.equation,
            forms: [form],
            transitionTerms:
                form.terms,
            enveloped: false
        });
        enumerateVariants(
            alternatives,
            index + 1,
            selected,
            accept
        );
        selected.pop();
    }
}

function upperEnvelope(system) {
    return recurrenceVariant(
        system,
        system.equations.map(
            equation => ({
                ...equation,
                forms:
                    equation.forms.filter(
                        form =>
                            form.recursive
                    ),
                transitionTerms:
                    equation.forms
                        .filter(form =>
                            form.recursive
                        )
                        .flatMap(
                            form =>
                                form.terms
                        ),
                enveloped: true
            })
        ),
        "upper"
    );
}

function recurrenceVariant(
    system,
    equations,
    boundKind
) {
    return createRecurrenceSystem({
        componentId:
            system.componentId,
        names: system.names,
        equations,
        reductionKind:
            reductionKindFor(
                equations
            ),
        hasBaseCase:
            system.hasBaseCase,
        boundKind
    });
}

function reductionKindFor(equations) {
    const kinds =
        new Set(
            equations.flatMap(
                equation =>
                    equation.transitionTerms
                        .map(term =>
                            term.relation.kind
                        )
            )
        );

    return kinds.size === 1
        ? [...kinds][0]
        : "mixed";
}
