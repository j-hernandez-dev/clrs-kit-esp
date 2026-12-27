import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * asignacion ::= destino "=" expresion
 * destino    ::= desreferencia | identificador { "[" expresion "]" }
 *
 * @param {any} parser
 */
export function registerAssignmentRules(parser) {

  parser.RULE("assignmentStatement", () => {
    parser.SUBRULE(parser.LValue);
    parser.CONSUME(Tokens.Assignment);
    parser.SUBRULE(parser.expression);
  });

  parser.RULE("LValue", () => {
    parser.OR([
      { ALT: () => parser.SUBRULE(parser.dereference) },
      {
        ALT: () => {
          parser.CONSUME(Tokens.Identifier);
          parser.MANY(() => {
            parser.CONSUME(Tokens.LBracket);
            parser.SUBRULE(parser.expression);
            parser.CONSUME(Tokens.RBracket);
          });
        }
      }
    ]);
  });

}
