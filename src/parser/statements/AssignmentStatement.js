import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * asignacion ::= destino "=" expresion
 * destino    ::= desreferencia
 *              | ( llamada | "(" expresion ")" ) seleccion { seleccion }
 *              | identificador { "[" expresion "]" } { seleccion }
 *
 * De lo que da una llamada o un paréntesis sólo se puede cambiar un campo.
 *
 * @param {any} parser
 */
export function registerAssignmentRules(parser) {

  parser.RULE("assignmentStatement", () => {
    parser.SUBRULE(parser.LValue);
    parser.CONSUME(Tokens.Assignment);
    parser.SUBRULE(parser.expression);
  });

  parser.RULE("LValue", () => {
    parser.OR([
      { ALT: () => parser.SUBRULE(parser.dereference) },
      {
        ALT: () => {
          parser.OR2([
            { ALT: () => parser.SUBRULE(parser.functionCall) },
            {
              ALT: () => {
                parser.CONSUME(Tokens.LParen);
                parser.SUBRULE(parser.expression, { LABEL: "group" });
                parser.CONSUME(Tokens.RParen);
              }
            }
          ]);
          parser.AT_LEAST_ONE(() => parser.SUBRULE(parser.fieldSelection));
        }
      },
      // Al final: una llamada también empieza con un identificador.
      {
        ALT: () => {
          parser.CONSUME(Tokens.Identifier);
          parser.MANY(() => {
            parser.CONSUME(Tokens.LBracket);
            parser.SUBRULE2(parser.expression);
            parser.CONSUME(Tokens.RBracket);
          });
          parser.MANY2(() => parser.SUBRULE2(parser.fieldSelection));
        }
      }
    ]);
  });

}
