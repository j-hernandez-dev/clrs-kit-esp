import { ASTFactory } from "../utils/ASTFactory.js";
import { CSTAdapter } from "../utils/CSTAdapter.js";
import { LocationHelper } from "../utils/LocationHelper.js";
import { NodeTypes } from "../core/NodeTypes.js";
import { DeclarationVisitor } from "./DeclarationVisitor.js";
import { ExpressionVisitor } from "./ExpressionVisitor.js";
import { StatementVisitor } from "./StatementVisitor.js";

/** Convierte el CST completo de un programa en su AST. */
export class ASTBuilder {

    constructor() {
        const expressions = new ExpressionVisitor();
        const declarations = new DeclarationVisitor(expressions, null);

        this.statementVisitor = new StatementVisitor(expressions, declarations);
        // El cuerpo de una función contiene instrucciones, y éstas, funciones.
        declarations.statementVisitor = this.statementVisitor;
    }

    /** @param {any} cst */
    build(cst) {
        return ASTFactory.program(
            CSTAdapter.get(cst, "statement").map(statement => this.statementVisitor.visitStatement(statement)),
            LocationHelper.from(cst),
            CSTAdapter.get(cst, "includeStatement").map(include => this.visitInclude(include)),
            CSTAdapter.get(cst, "structureDeclaration").map(structure => this.visitStructure(structure))
        );
    }

    /** @param {any} ctx */
    visitStructure(ctx) {
        const name = CSTAdapter.token(ctx, "Identifier");

        return ASTFactory.structureDeclaration(
            ASTFactory.identifier(name.image, LocationHelper.fromTokens(name)),
            CSTAdapter.get(ctx, "structureField").map(field => {
                const [fieldName, typeName] = CSTAdapter.get(field, "Identifier");

                return ASTFactory.structureField(
                    ASTFactory.fieldName(fieldName.image, LocationHelper.fromTokens(fieldName)),
                    ASTFactory.identifier(typeName.image, LocationHelper.fromTokens(typeName)),
                    LocationHelper.from(field)
                );
            }),
            LocationHelper.from(ctx)
        );
    }

    /**
     * `incluir "ruta"`: conserva la ruta sin comillas, como cualquier literal
     * de cadena; su forma se valida en el análisis semántico.
     *
     * @param {any} ctx
     */
    visitInclude(ctx) {
        const token = CSTAdapter.token(ctx, "StringLiteral");

        return ASTFactory.include(
            ASTFactory.literal(
                NodeTypes.STRING_LITERAL,
                token.image.substring(1, token.image.length - 1),
                LocationHelper.fromTokens(token)
            ),
            LocationHelper.from(ctx)
        );
    }
}
