import * as Tokens from "../../lexer/tokens/Index.js";
import { consumeBody } from "../core/BlockRules.js";

/**
 * para ::=
 *     "para" identificador "=" expresion ( "hasta" | "bajahasta" ) expresion
 *     [ "paso" expresion ] cuerpo
 *
 * Las cuatro formas siguen a CLRS (to, downto, by). El paso es una magnitud:
 * la dirección la da hasta o bajahasta.
 *
 * @param {any} parser
 */
export function registerForRules(parser) {

  parser.RULE("forStatement", () => {
    parser.CONSUME(Tokens.For);
    parser.CONSUME(Tokens.Identifier);
    parser.CONSUME(Tokens.Assignment);
    parser.SUBRULE(parser.expression);

    parser.OR([
      { ALT: () => parser.CONSUME(Tokens.To) },
      { ALT: () => parser.CONSUME(Tokens.Downto) }
    ]);

    parser.SUBRULE2(parser.expression);

    parser.OPTION(() => {
      parser.CONSUME(Tokens.By);
      parser.SUBRULE3(parser.expression);
    });

    consumeBody(parser);
  });

}
