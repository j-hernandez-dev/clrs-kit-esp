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
            {
              GATE: () => isMethodCallStatement(parser),
              ALT: () => parser.SUBRULE(parser.methodCallStatement)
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

  const end = skipGroup(parser, 2);

  return end === null || parser.LA(end).tokenType !== Tokens.Dot;
}

/**
 * `p.Mostrar()`, `nodos[2].Mostrar()` o `Crear().Mostrar()` como instrucción: lo último que se
 * selecciona es un método. `p.Buscar(5).clave = 1` termina en un campo, y es una asignación.
 */
function isMethodCallStatement(parser) {
  let isMethod = false;
  let index = OPENINGS.has(parser.LA(1).tokenType) ? 1 : 2;

  while (true) {
    const { tokenType } = parser.LA(index);

    if (OPENINGS.has(tokenType)) {
      isMethod = tokenType === Tokens.LParen && parser.LA(index - 2).tokenType === Tokens.Dot;

      const end = skipGroup(parser, index);

      if (end === null) {
        return isMethod;
      }

      index = end;
    } else if (tokenType === Tokens.Dot && parser.LA(index + 1).tokenType === Tokens.Identifier) {
      isMethod = false;
      index += 2;
    } else {
      return isMethod && tokenType !== Tokens.Assignment;
    }
  }
}

const OPENINGS = new Set([Tokens.LParen, Tokens.LBracket]);
const CLOSINGS = new Set([Tokens.RParen, Tokens.RBracket]);

/** Lo que sigue a un paréntesis o un corchete ya cerrado, o null si no se cierra. */
function skipGroup(parser, start) {
  let index = start + 1;

  for (let depth = 1; depth > 0; index += 1) {
    const { tokenType } = parser.LA(index);

    if (OPENINGS.has(tokenType)) {
      depth += 1;
    } else if (CLOSINGS.has(tokenType)) {
      depth -= 1;
    } else if (tokenType === EOF) {
      return null;
    }
  }

  return index;
}
