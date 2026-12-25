import * as Tokens from "../../lexer/tokens/Index.js";
import { consumeBody } from "../core/BlockRules.js";

/**
 * mientras ::= "mientras" expresion cuerpo
 *
 * @param {any} parser
 */
export function registerWhileRules(parser) {

  parser.RULE("whileStatement", () => {
    parser.CONSUME(Tokens.While);
    parser.SUBRULE(parser.expression);
    consumeBody(parser);
  });

}
