// acceso.js

import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * acceso    ::= primario { "[" expresion "]" } { seleccion }
 * seleccion ::= "." identificador { "[" expresion "]" }
 *
 * Sólo un nombre admite índices. Un campo se puede leer de todo lo que pueda dar un
 * puntero, también de `F(x)` o de `(*p)`.
 */

/**
 * @param {any} parser
 */
export function registerAccessRules(parser) {

  parser.RULE("access", () => {

    parser.OR([
      {
        GATE: () =>
          parser.LA(1).tokenType === Tokens.Identifier &&
          parser.LA(2).tokenType === Tokens.LBracket,
        ALT: () => {
          parser.SUBRULE(parser.primary);

          parser.AT_LEAST_ONE(() => {
            parser.CONSUME(Tokens.LBracket);
            parser.SUBRULE(parser.expression);
            parser.CONSUME(Tokens.RBracket);
          });
        }
      },
      {
        ALT: () => {
          parser.SUBRULE2(parser.primary);
        }
      }
    ]);

    parser.MANY(() => {
      parser.SUBRULE(parser.fieldSelection);
    });

  });

  parser.RULE("fieldSelection", () => {
    parser.CONSUME(Tokens.Dot);
    parser.CONSUME(Tokens.Identifier);
    parser.MANY(() => {
      parser.CONSUME(Tokens.LBracket);
      parser.SUBRULE(parser.expression);
      parser.CONSUME(Tokens.RBracket);
    });
  });

}
