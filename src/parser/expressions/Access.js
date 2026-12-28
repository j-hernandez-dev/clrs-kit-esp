// acceso.js

import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * acceso    ::= primario { "[" expresion "]" } { seleccion }
 * seleccion ::= "." identificador ( "(" [ argumentos ] ")" | { "[" expresion "]" } )
 *
 * Sólo un nombre admite índices. Un campo se puede leer de todo lo que pueda dar un
 * puntero, también de `F(x)` o de `(*p)`. Con paréntesis no es un campo, sino la llamada
 * a un método.
 */

/**
 * @param {any} parser
 */
export function registerAccessRules(parser) {

  parser.RULE("access", () => {
    consumeOwner(parser);
    parser.MANY(() => parser.SUBRULE(parser.fieldSelection));
  });

  // La instrucción `p.Mostrar()`: aparte, porque un acceso solo no es una instrucción.
  parser.RULE("methodCallStatement", () => {
    consumeOwner(parser);
    parser.AT_LEAST_ONE2(() => parser.SUBRULE(parser.fieldSelection));
  });

  parser.RULE("fieldSelection", () => {
    parser.CONSUME(Tokens.Dot);
    parser.CONSUME(Tokens.Identifier);
    parser.OR([
      {
        ALT: () => {
          parser.CONSUME(Tokens.LParen);
          parser.OPTION(() => {
            parser.SUBRULE(parser.argumentsList);
          });
          parser.CONSUME(Tokens.RParen);
        }
      },
      {
        ALT: () => {
          parser.MANY(() => {
            parser.CONSUME(Tokens.LBracket);
            parser.SUBRULE(parser.expression);
            parser.CONSUME(Tokens.RBracket);
          });
        }
      }
    ]);
  });

}

/** Lo que va antes del primer punto. */
function consumeOwner(parser) {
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
}
