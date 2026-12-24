// Entradas del contrato v1. No dependen de la representación textual de ningún motor.
// Los tamaños lineales incluyen Inicio y Fin. No modificar en función de los resultados.
const linear = size => Array(size - 2).fill("a = 1").join("\n");

const catalog = `SUMAR(a, b)
    retornar a + b

PRINCIPAL()
    activo = VERDAD
    dato = NULO
    leer dato
    total = 0
    para i = 1 hasta 5 paso 2
        si i == dato
            escribir "Coincidencia"
        sino
            total = SUMAR(total, i)
    para j = 3 bajahasta 1
        escribir j
    mientras activo
        escribir total
        activo = FALSO
    SUMAR(1, 2)`;

const calculator = `CALCULAR(a, b, operacion)
    si operacion == "+"
        retornar a + b
    sino si operacion == "-"
        retornar a - b
    sino si operacion == "*"
        retornar a * b
    sino si operacion == "/"
        si b == 0
            escribir "No se puede dividir entre 0"
            retornar 0
        sino
            retornar a / b
    sino si operacion == "%"
        si b == 0
            escribir "No se puede dividir entre 0"
            retornar 0
        sino
            retornar a % b
    sino
        escribir "Operación no válida"
        retornar 0

PRINCIPAL()
    continuar = "s"
    mientras continuar == "s" o continuar == "S"
        a = NULO
        b = NULO
        operacion = NULO
        leer a, operacion, b
        escribir "Resultado: ", CALCULAR(a, b, operacion)
        leer continuar
        si continuar != "s" y continuar != "S"
            si continuar != "n" y continuar != "N"
                continuar = "n"
            sino
                escribir "Gracias por usar la calculadora."
        sino
            escribir "Continuando..."`;

function nested(depth) {
    const lines = ["a = 0"];
    for (let i = 0; i < depth; i++) {
        lines.push("    ".repeat(i) + `si a < ${i + 1}`);
    }
    lines.push("    ".repeat(depth) + "a = 1");
    for (let i = depth - 1; i >= 0; i--) {
        lines.push("    ".repeat(i) + "sino", "    ".repeat(i + 1) + `a = ${i}`);
    }
    return lines.join("\n");
}

function functions(count) {
    const names = Array.from({ length: count }, (_, i) => `FUNCION_${i}`);
    return [
        ...names.map(name => `${name}(n)\n    mientras n > 0\n        n = n - 1\n    retornar n`),
        "PRINCIPAL()",
        ...names.map(name => `    ${name}(3)`)
    ].join("\n");
}

const longText = width => Array(100).fill(`escribir "${"x".repeat(width)}"`).join("\n");
const cases = [
    { id: "empty", source: "" },
    { id: "catalog", source: catalog },
    { id: "calculator", source: calculator },
    { id: "nested-12", source: nested(12) },
    { id: "functions-20", source: functions(20) },
    { id: "labels", source: `datos = [1, 2, 3]
escribir "A & B <img src=x> #60; $$x$$ ¿Árbol? 🔎", datos[1]
escribir "${"Información con espacios y acentos. ".repeat(12)}"` },
    ...[10, 50, 100, 250, 500, 501, 502, 1000].map(size =>
        ({ id: `linear-${size}`, source: linear(size), linear: true })),
    { id: "text-below", source: longText(420) },
    { id: "text-above", source: longText(450) }
];

export const diagramPerformanceCorpus = Object.freeze(cases.map(item =>
    Object.freeze({ direction: "TB", connectionStyle: "curved", ...item })));
