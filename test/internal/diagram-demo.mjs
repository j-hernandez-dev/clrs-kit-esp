import { build } from "../../src/diagram/model/DiagramVisitor.js";
import { parseSource } from "../../src/api/shared/language.js";

const code = `
PRINCIPAL()
    para i = 0 hasta 10
        retornar a

    mientras a > 0
        retornar a

    para i = 10 bajahasta 0
        retornar a
`;

const { ast } = parseSource(code);

console.log(JSON.stringify(ast, null, 4));

const diagram = build(ast);

console.log(JSON.stringify(diagram, null, 4));
