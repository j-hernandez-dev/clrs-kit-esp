import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * programa  ::= { inclusion } { instruccion }
 * inclusion ::= "incluir" cadena FIN_DE_LINEA
 *
 * Las inclusiones forman la cabecera del archivo: fuera de ella «incluir» no
 * inicia ninguna regla y el parser lo informa como error de sintaxis.
 *
 * @param {any} parser
 */
export function registerProgramRules(parser) {

  parser.RULE("includeStatement", () => {
    parser.CONSUME(Tokens.Include);
    parser.CONSUME(Tokens.StringLiteral);
    parser.CONSUME(Tokens.EndOfLine);
  });

  parser.RULE("program", () => {
    parser.MANY(() => {
      parser.SUBRULE(parser.includeStatement);
    });
    parser.MANY2(() => {
      parser.SUBRULE(parser.statement);
    });
  });

}
