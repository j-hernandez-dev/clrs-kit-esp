import * as Tokens from "../../../lexer/tokens/Index.js";
import { consumeBody } from "../../core/BlockRules.js";

/**
 * seleccion ::= "si" expresion cuerpo { sino_si } [ sino ]
 *
 * @param {any} parser
 */
export function registerIfRules(parser) {

  parser.RULE("ifStatement", () => {
    parser.CONSUME(Tokens.If);
    parser.SUBRULE(parser.expression);
    consumeBody(parser);

    parser.MANY(() => {
      parser.SUBRULE(parser.elseIfClause);
    });

    parser.OPTION(() => {
      parser.SUBRULE(parser.elseClause);
    });
  });

}
