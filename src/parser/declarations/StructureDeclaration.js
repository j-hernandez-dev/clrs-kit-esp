import * as Tokens from "../../lexer/tokens/Index.js";

/**
 * estructura ::= identificador FIN_DE_LINEA SANGRIA campo { campo } FIN_DE_SANGRIA
 * campo      ::= identificador ":" identificador FIN_DE_LINEA
 *
 * No lleva palabra reservada: un nombre solo en su línea no empieza ninguna
 * instrucción.
 *
 * @param {any} parser
 */
export function registerStructureDeclarationRules(parser) {

  parser.RULE("structureDeclaration", () => {
    parser.CONSUME(Tokens.Identifier);
    parser.CONSUME(Tokens.EndOfLine);
    parser.CONSUME(Tokens.Indent);
    parser.AT_LEAST_ONE(() => {
      parser.SUBRULE(parser.structureField);
    });
    parser.CONSUME(Tokens.Dedent);
  });

  parser.RULE("structureField", () => {
    parser.CONSUME(Tokens.Identifier);
    parser.CONSUME(Tokens.Colon);
    parser.CONSUME2(Tokens.Identifier);
    parser.CONSUME(Tokens.EndOfLine);
  });

}

/** Un nombre solo en su línea, con algo debajo. Lo que haya ahí debe comunicar sus propios errores. */
export function startsStructure(parser) {
  return [Tokens.Identifier, Tokens.EndOfLine, Tokens.Indent]
    .every((type, offset) => parser.LA(offset + 1).tokenType === type);
}
