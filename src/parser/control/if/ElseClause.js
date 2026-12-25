import * as Tokens from "../../../lexer/tokens/Index.js";
import { consumeBody } from "../../core/BlockRules.js";

/**
 * sino ::= "sino" cuerpo
 *
 * @param {any} parser
 */
export function registerElseRules(parser) {

  parser.RULE("elseClause", () => {
    parser.CONSUME(Tokens.Else);
    consumeBody(parser);
  });

}
