import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * parametros  ::= parametro { "," parametro }
 * parametro   ::= identificador [ dimensiones ]
 * dimensiones ::= "[" "]" { "[" "]" }
 *
 * @param {any} parser
 */
export function registerParameterRules(parser) {

  parser.RULE("parameterDimensionList", () => {
    parser.AT_LEAST_ONE(() => {
      parser.CONSUME(Tokens.LBracket);
      parser.CONSUME(Tokens.RBracket);
    });
  });

  parser.RULE("parameter", () => {
    parser.CONSUME(Tokens.Identifier);
    parser.OPTION(() => {
      parser.SUBRULE(parser.parameterDimensionList);
    });
  });

  parser.RULE("parameterList", () => {
    parser.SUBRULE(parser.parameter);
    parser.MANY(() => {
      parser.CONSUME(Tokens.Comma);
      parser.SUBRULE2(parser.parameter);
    });
  });

}
