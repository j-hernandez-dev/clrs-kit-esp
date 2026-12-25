import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * bloque ::= { instruccion }
 *
 * @param {any} parser
 */
export function registerBlockRules(parser) {

  parser.RULE("block", () => {
    parser.MANY(() => {
      parser.SUBRULE(parser.statement);
    });
  });

}

/**
 * cuerpo ::= FIN_DE_LINEA SANGRIA bloque FIN_DE_SANGRIA
 *
 * Lo que sigue al encabezado de una función, una selección o un ciclo. No es
 * una regla aparte para que cada una conserve su bloque como hijo directo.
 *
 * @param {any} parser
 */
export function consumeBody(parser) {
  parser.CONSUME(Tokens.EndOfLine);
  parser.CONSUME(Tokens.Indent);
  parser.SUBRULE(parser.block);
  parser.CONSUME(Tokens.Dedent);
}
