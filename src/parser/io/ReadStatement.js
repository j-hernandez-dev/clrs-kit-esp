import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * entrada ::= "leer" destino { "," destino }
 *
 * @param {any} parser
 */
export function registerReadRules(parser) {

  parser.RULE("readStatement", () => {
    parser.CONSUME(Tokens.Scan);
    parser.SUBRULE(parser.LValue);
    parser.MANY(() => {
      parser.CONSUME(Tokens.Comma);
      parser.SUBRULE2(parser.LValue);
    });
  });

}
