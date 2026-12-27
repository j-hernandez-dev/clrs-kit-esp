import { EOF } from "chevrotain";

import * as Tokens from "../../lexer/tokens/Index.js";
import { startsFunctionDeclaration } from "../declarations/FunctionDeclaration.js";

/**
 * instruccion ::=
 *       funcion | seleccion | mientras | para
 *     | ( entrada | salida | retorno | llamada | asignacion ) FIN_DE_LINEA
 *
 * Cada instrucción empieza en su propia línea. Las que tienen cuerpo terminan
 * con él; las demás, con su línea.
 *
 * @param {any} parser
 */
export function registerStatementRules(parser) {

  parser.RULE("statement", () => {
    parser.OR([
      {
        GATE: () => startsFunctionDeclaration(parser),
        ALT: () => parser.SUBRULE(parser.functionDeclaration)
      },
      { ALT: () => parser.SUBRULE(parser.ifStatement) },
      { ALT: () => parser.SUBRULE(parser.whileStatement) },
      { ALT: () => parser.SUBRULE(parser.forStatement) },
      {
        ALT: () => {
          parser.OR2([
            { ALT: () => parser.SUBRULE(parser.readStatement) },
            { ALT: () => parser.SUBRULE(parser.writeStatement) },
            { ALT: () => parser.SUBRULE(parser.returnStatement) },
            {
              GATE: () => isCallStatement(parser),
              ALT: () => parser.SUBRULE(parser.functionCall)
            },
            // Al final: también empieza con un identificador.
            { ALT: () => parser.SUBRULE(parser.assignmentStatement) }
          ]);
          parser.CONSUME(Tokens.EndOfLine);
        }
      }
    ]);

  });

}

/** `F(x)` como instrucción, y no el comienzo de `F(x).campo = 1`. */
function isCallStatement(parser) {
  if (parser.LA(2).tokenType !== Tokens.LParen) {
    return false;
  }

  let index = 3;

  for (let depth = 1; depth > 0; index += 1) {
    const { tokenType } = parser.LA(index);

    if (tokenType === Tokens.LParen) {
      depth += 1;
    } else if (tokenType === Tokens.RParen) {
      depth -= 1;
    } else if (tokenType === EOF) {
      return true;
    }
  }

  return parser.LA(index).tokenType !== Tokens.Dot;
}
