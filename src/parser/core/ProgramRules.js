import * as Tokens from "../../lexer/tokens/Index.js";
import { startsStructure } from "../declarations/StructureDeclaration.js";

/**
 * programa  ::= { inclusion } { estructura | instruccion }
 * inclusion ::= "incluir" cadena FIN_DE_LINEA
 *
 * Las inclusiones forman la cabecera del archivo: fuera de ella «incluir» no
 * inicia ninguna regla y el parser lo informa como error de sintaxis. Una
 * estructura sólo se declara aquí, y no dentro de un bloque.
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
      parser.OR({
        // Lo que no empieza una estructura es una instrucción, y ella explica sus errores.
        MAX_LOOKAHEAD: 1,
        DEF: [
          { GATE: () => startsStructure(parser), ALT: () => parser.SUBRULE(parser.structureDeclaration) },
          { ALT: () => parser.SUBRULE(parser.statement) }
        ]
      });
    });
  });

}
