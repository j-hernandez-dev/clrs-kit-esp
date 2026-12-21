// forRules.js

import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * ==================================
 * FOR
 * ==================================
 *
 * for_stmt ::=
 *     "para" identificador "=" expresion
 *     ( "hasta" | "bajahasta" ) expresion
 *     [ "paso" expresion ]
 *     INDENT bloque DEDENT ;
 *
 * Las cuatro formas siguen a CLRS (to, downto, by):
 *
 *     para i = a hasta b
 *     para i = a bajahasta b
 *     para i = a hasta b paso k
 *     para i = a bajahasta b paso k
 *
 * El paso es una magnitud: la dirección la da hasta o bajahasta.
 */

/**
 * @param {any} parser
 */
export function registerForRules(parser) {

  parser.RULE("forStatement", () => {

    parser.CONSUME(Tokens.For);

    parser.CONSUME(Tokens.Identifier);

    parser.CONSUME(Tokens.Assignment);

    parser.SUBRULE(parser.expression);

    parser.OR([
      {
        ALT: () => parser.CONSUME(Tokens.To)
      },
      {
        ALT: () => parser.CONSUME(Tokens.Downto)
      }
    ]);

    parser.SUBRULE2(parser.expression);

    parser.OPTION(() => {

      parser.CONSUME(Tokens.By);

      parser.SUBRULE3(parser.expression);

    });

    parser.CONSUME(Tokens.Indent);

    parser.SUBRULE(parser.block);

    parser.CONSUME(Tokens.Dedent);

  });

}