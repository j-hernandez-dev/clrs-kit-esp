import * as Tokens from "../../../lexer/tokens/Index.js";
import { consumeBody } from "../../core/BlockRules.js";

/**
 * sino_si ::= "sino" "si" expresion cuerpo
 *
 * @param {any} parser
 */
export function registerElseIfRules(parser) {

  parser.RULE("elseIfClause", () => {
    parser.CONSUME(Tokens.Else);
    parser.CONSUME(Tokens.If);
    parser.SUBRULE(parser.expression);
    consumeBody(parser);
  });

}
