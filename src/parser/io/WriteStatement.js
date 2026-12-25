import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * salida ::= "escribir" expresion { "," expresion }
 *
 * @param {any} parser
 */
export function registerWriteRules(parser) {

  parser.RULE("writeStatement", () => {
    parser.CONSUME(Tokens.Print);
    parser.SUBRULE(parser.expression);
    parser.MANY(() => {
      parser.CONSUME(Tokens.Comma);
      parser.SUBRULE2(parser.expression);
    });
  });

}
