import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * llamada    ::= identificador "(" [ argumentos ] ")"
 * argumentos ::= expresion { "," expresion }
 *
 * @param {any} parser
 */
export function registerFunctionCallRules(parser) {

  parser.RULE("argumentsList", () => {
    parser.SUBRULE(parser.expression);
    parser.MANY(() => {
      parser.CONSUME(Tokens.Comma);
      parser.SUBRULE2(parser.expression);
    });
  });

  parser.RULE("functionCall", () => {
    parser.CONSUME(Tokens.Identifier);
    parser.CONSUME(Tokens.LParen);
    parser.OPTION(() => {
      parser.SUBRULE(parser.argumentsList);
    });
    parser.CONSUME(Tokens.RParen);
  });

}
