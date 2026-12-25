import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * retorno ::= "retornar" expresion
 *
 * @param {any} parser
 */
export function registerReturnRules(parser) {

  parser.RULE("returnStatement", () => {
    parser.CONSUME(Tokens.Return);
    parser.SUBRULE(parser.expression);
  });

}
