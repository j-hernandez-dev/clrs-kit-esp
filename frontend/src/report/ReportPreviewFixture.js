const formula = (text, latex = text) => ({
    text,
    latex
});

function scenario(
    name,
    notation,
    latex,
    status = "known",
    bounds = null
) {
    const original = formula(
        "TOrdenar(A) = 4c + nc log n",
        "TOrdenar\\left(A\\right) = 4c + nc\\log\\left(n\\right)"
    );
    const simplified = formula(
        "TOrdenar(A) = 4c + cn log n",
        "TOrdenar\\left(A\\right) = 4c + cn\\log\\left(n\\right)"
    );

    // Con un intervalo disponible el escenario no tiene Θ: es una cota
    // superior, como en el informe real.
    const upper = bounds?.range != null;

    return {
        name,
        status,
        confidence: upper ? "upper-bound" : "exact",
        bounds,
        conclusion: {
            kind: upper ? "upper-bound" : "tight",
            confidence: upper ? "upper-bound" : "exact",
            conditional: false,
            operator: upper ? "O" : "Θ",
            notation: upper
                ? notation
                : notation.replace(
                    /^O(?=\()/,
                    "Θ"
                ),
            sourceNotation: notation,
            label: upper
                ? "Cota superior demostrada"
                : "Orden ajustado",
            summary: upper
                ? "Se garantiza que el crecimiento no supera asintóticamente esta cota; podría existir una cota más ajustada."
                : "El crecimiento está demostrado como cota superior e inferior dentro del modelo de costo.",
            proof: {
                status: "verified",
                confidence: upper ? "upper-bound" : "exact",
                boundKind: upper ? "upper" : "tight",
                evidence: []
            },
            latex: upper
                ? latex
                : latex.replace(
                    "\\mathcal{O}",
                    "\\Theta"
                )
        },
        original,
        simplified,
        asymptotic: {
            notation,
            latex,
            status,
            code: null,
            message: null,
            conditions: []
        },
        explanations: [{
            stage: "model",
            title: "Función de costo",
            formula: original,
            explanation:
                "Se suman los costos de las instrucciones y de cada nivel de iteración."
        }, {
            stage: "algebra",
            title: "Simplificación algebraica",
            formula: simplified,
            explanation:
                "Se agrupan coeficientes y términos equivalentes mediante identidades seguras."
        }, {
            stage: "asymptotic",
            title: "Clasificación asintótica",
            formula: formula(notation, latex),
            explanation:
                "Se conserva el término con mayor crecimiento asintótico."
        }],
        reasons: []
    };
}

export const reportPreviewFixture = {
    kind: "complexity-report",
    document: {
        uri: "file:///ordenamiento.clrs",
        fileName: "ordenamiento.clrs",
        version: 12
    },
    status: "known",
    functions: [{
        id: "TOrdenar",
        name: "Ordenar",
        costName: "TOrdenar",
        parameters: ["A"],
        signature: "Ordenar(A)",
        location: {
            startLine: 1,
            startColumn: 1,
            endLine: 12,
            endColumn: 1
        },
        status: "known",
        best: scenario(
            "best",
            "O(n log n)",
            "\\mathcal{O}\\left(n\\log(n)\\right)",
            "known",
            {
                lower: null,
                upper: null,
                range: null,
                witness: {
                    id: "orden-ascendente",
                    label: "arreglos en orden ascendente con valores distintos"
                },
                rule: {
                    code: "witness-bounds",
                    label: "una entrada testigo alcanza la cota y toda ejecución la respeta"
                }
            }
        ),
        worst: scenario(
            "worst",
            "O(n^2)",
            "\\mathcal{O}\\left(n^2\\right)",
            "known",
            {
                lower: {
                    notation: "Ω(n log n)",
                    latex: "\\Omega\\left(n\\log\\left(n\\right)\\right)",
                    from: "best",
                    conditions: []
                },
                upper: {
                    notation: "O(n^2)",
                    latex: "\\mathcal{O}\\left({n}^{2}\\right)",
                    from: null,
                    conditions: []
                },
                range: "entre Ω(n log n) y O(n^2)",
                witness: null,
                rule: {
                    code: "recurrence:variable-split",
                    label: "pivote libre: reparto más desigual"
                },
                measure: "r - p + 1",
                measureName: "n"
            }
        ),
        assumptions: [
            "La entrada contiene n elementos."
        ],
        evidence: [
            "El ciclo exterior progresa linealmente."
        ],
        callGraph: {
            nodes: [{
                id: "TPrincipal",
                label: "Principal",
                current: false,
                location: {
                    startLine: 14,
                    startColumn: 1
                }
            }, {
                id: "TOrdenar",
                label: "Ordenar",
                current: true,
                location: {
                    startLine: 1,
                    startColumn: 1
                }
            }],
            edges: [{
                id: "call:0",
                from: "TPrincipal",
                to: "TOrdenar"
            }]
        }
    }, {
        id: "TPrincipal",
        name: "Principal",
        costName: "TPrincipal",
        parameters: [],
        signature: "Principal()",
        location: {
            startLine: 14,
            startColumn: 1
        },
        status: "known",
        best: scenario(
            "best",
            "O(n log n)",
            "\\mathcal{O}\\left(n\\log(n)\\right)"
        ),
        worst: scenario(
            "worst",
            "O(n^2)",
            "\\mathcal{O}\\left(n^2\\right)"
        ),
        assumptions: [],
        evidence: [],
        callGraph: null
    }]
};
