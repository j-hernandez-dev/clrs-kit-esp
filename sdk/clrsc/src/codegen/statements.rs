//! Las instrucciones y sus bloques.

use bytecode::{Constant, Instruction, Label, Operand, Register};
use catalogo::ENTRY_FUNCTION;

use super::builder::Home;
use super::expressions::{Row, comparison_jump};
use super::{Failure, Generated, Generator};
use crate::ast::{
    BinaryOperator, Block, Expression, ExpressionKind, For, Function, Statement, StatementKind,
};
use crate::semantics::binder::declarations::literal_step;
use crate::semantics::symbols::SymbolId;

/// Cuántos valores escribe `escribir` desde sus registros. Con más, los reúne en un arreglo.
const MAXIMUM_WRITTEN: usize = 64;

impl<'a> Generator<'a> {
    /// Genera un bloque: primero lo que declara, porque sus funciones se ven en todo él, y después sus instrucciones.
    pub(super) fn block(&mut self, statements: &[&'a Statement]) -> Generated<()> {
        let level = self.level();

        self.declare_variables(statements);
        for statement in statements {
            if let StatementKind::Function(function) = &statement.kind {
                self.declare_function(function)?;
            }
        }
        for statement in statements {
            self.statement(statement)?;
        }
        self.release(level);
        Ok(())
    }

    fn inner_block(&mut self, block: &'a Block) -> Generated<()> {
        let statements: Vec<_> = block.statements.iter().collect();

        self.block(&statements)
    }

    /// Busca sitio para las variables de un bloque: las que asigna y no eran de otro que lo contiene.
    fn declare_variables(&mut self, statements: &[&'a Statement]) {
        for statement in statements {
            let place = match &statement.kind {
                StatementKind::Assignment { target, .. }
                    if matches!(target.kind, ExpressionKind::Variable(_)) =>
                {
                    target.location
                }
                StatementKind::Function(function) if !self.is_direct(function) => {
                    function.name.location
                }
                _ => continue,
            };
            let symbol = self.symbol_at(place);

            if self.home(symbol).is_none() {
                self.declare(symbol);
            }
        }
    }

    /// Si una función se puede llamar directamente, sin guardarla en ningún sitio.
    fn is_direct(&self, function: &Function) -> bool {
        self.direct_function(self.symbol_at(function.name.location))
            .is_some()
    }

    fn declare_function(&mut self, function: &'a Function) -> Generated<()> {
        let symbol = self.symbol_at(function.name.location);
        let id = self.functions[&symbol];

        self.function(id, function)?;
        if self.is_direct(function) {
            return Ok(());
        }

        // Es una variable más, que empieza teniendo la función.
        let level = self.level();
        let source = if self.closures.contains(&id) {
            let target = self.temporary();

            self.emit(Instruction::NewClosure {
                target,
                function: id,
            });
            Operand::register(target)
        } else {
            self.constant_operand(Constant::Function(id))
        };

        self.write_variable(symbol, source);
        self.release(level);
        Ok(())
    }

    fn statement(&mut self, statement: &'a Statement) -> Generated<()> {
        let level = self.level();

        self.at(statement.location);
        match &statement.kind {
            StatementKind::Assignment { target, value } => self.assignment(target, value)?,
            StatementKind::If {
                branches,
                otherwise,
            } => self.selection(branches, otherwise.as_ref())?,
            StatementKind::While { condition, body } => self.while_loop(condition, body)?,
            StatementKind::For(cycle) => self.for_loop(cycle)?,
            StatementKind::Return(value) => {
                let value = self.operand(value, None)?;

                self.emit(Instruction::Return { value });
            }
            StatementKind::Read(places) => {
                for place in places {
                    self.read_into(place)?;
                }
            }
            StatementKind::Write(values) => self.write(values)?,
            StatementKind::Call(call) => {
                self.operand(call, None)?;
            }
            StatementKind::Function(function) => self.call_entry(function)?,
        }
        self.release(level);
        Ok(())
    }

    /// `Principal` se llama sola donde se declara.
    fn call_entry(&mut self, function: &Function) -> Generated<()> {
        if function.structure.is_none() && function.name.text == ENTRY_FUNCTION {
            let target = self.temporary();

            self.call(&function.name, &[], target, Some(target))?;
        }
        Ok(())
    }

    // ---- Variables y posiciones

    fn assignment(&mut self, target: &Expression, value: &Expression) -> Generated<()> {
        match &target.kind {
            ExpressionKind::Variable(_) => {
                let symbol = self.symbol_at(target.location);

                self.assign(symbol, value)
            }
            ExpressionKind::Index { .. } => {
                self.write_position(target, |generator| generator.operand(value, None))
            }
            _ => Err(Box::new(Failure::NotYet("la memoria"))),
        }
    }

    /// Guarda el valor de una expresión en una variable, calculándolo ya en su registro si se puede.
    fn assign(&mut self, symbol: SymbolId, value: &Expression) -> Generated<()> {
        if let Some(target) = self.register_of(symbol) {
            return self.into(value, target, false);
        }

        let source = self.operand(value, None)?;

        self.write_variable(symbol, source);
        Ok(())
    }

    /// El registro de una variable, si está en uno y no en una caja.
    fn register_of(&mut self, symbol: SymbolId) -> Option<Register> {
        match self.home(symbol) {
            Some(Home::Near(register)) if !self.captures.is_shared(symbol) => Some(register),
            _ => None,
        }
    }

    /// Guarda en `nombre[índice]`: primero se busca el arreglo, después los índices y al final el valor.
    fn write_position(
        &mut self,
        place: &Expression,
        value: impl FnOnce(&mut Self) -> Generated<Operand>,
    ) -> Generated<()> {
        let ExpressionKind::Index { name, indexes } = &place.kind else {
            return Err(Box::new(Failure::NotYet("la memoria")));
        };
        let label = self.text(&name.text);
        let array = self.name(name.location, None)?;

        if let [index] = indexes.as_slice() {
            let index = self.operand(index, None)?;
            let value = value(self)?;

            self.emit(Instruction::WriteItem {
                array,
                index,
                value,
                name: label,
            });
        } else {
            let Row { first, count } = self.indexes(name, indexes, None)?;
            let value = value(self)?;

            self.emit(Instruction::WriteCell {
                array,
                first,
                count,
                value,
                name: label,
            });
        }
        Ok(())
    }

    fn read_into(&mut self, place: &Expression) -> Generated<()> {
        let level = self.level();
        let read = |generator: &mut Self| {
            let target = generator.temporary();

            generator.emit(Instruction::Read { target });
            Ok(Operand::register(target))
        };

        if let ExpressionKind::Variable(_) = &place.kind {
            let symbol = self.symbol_at(place.location);
            let source = read(self)?;

            self.write_variable(symbol, source);
        } else {
            self.write_position(place, read)?;
        }
        self.release(level);
        Ok(())
    }

    fn write(&mut self, values: &[Expression]) -> Generated<()> {
        if values.len() > MAXIMUM_WRITTEN {
            let array = self.temporary();

            self.array(values, array, Some(array))?;
            self.emit(Instruction::WriteItems { array });
        } else {
            let Row { first, count } = self.row(values, None)?;

            self.emit(Instruction::Write { first, count });
        }
        Ok(())
    }

    // ---- Selecciones y ciclos

    fn selection(
        &mut self,
        branches: &'a [(Expression, Block)],
        otherwise: Option<&'a Block>,
    ) -> Generated<()> {
        let end = self.label();

        for (index, (condition, body)) in branches.iter().enumerate() {
            let is_last = index + 1 == branches.len() && otherwise.is_none();
            let next = if is_last { end } else { self.label() };

            self.at(condition.location);
            self.jump_if(condition, false, next)?;
            self.inner_block(body)?;
            if !is_last {
                self.emit(Instruction::Jump { to: end });
                self.place_label(next);
            }
        }
        if let Some(body) = otherwise {
            self.inner_block(body)?;
        }
        self.place_label(end);
        Ok(())
    }

    /// La condición va al final, y se entra saltando a ella: así cada vuelta tiene un salto menos.
    fn while_loop(&mut self, condition: &Expression, body: &'a Block) -> Generated<()> {
        let start = self.label();
        let check = self.label();

        self.at(condition.location);
        self.emit(Instruction::Jump { to: check });
        self.place_label(start);
        self.inner_block(body)?;
        self.place_label(check);
        self.at(condition.location);
        self.jump_if(condition, true, start)
    }

    fn for_loop(&mut self, cycle: &'a For) -> Generated<()> {
        let symbol = self.symbol_at(cycle.variable.location);
        // Si el nombre ya existía, el ciclo usa esa variable.
        let is_own = self.home(symbol).is_none();

        if is_own {
            self.declare(symbol);
        }

        // El uno de un paso que no se escribe, o uno escrito como número, ya se sabe que es válido.
        let step = match &cycle.step {
            None => Some(1.0),
            Some(step) => match literal_step(step) {
                Some(Ok(number)) => Some(number),
                _ => None,
            },
        };

        self.at(cycle.start.location);
        self.assign(symbol, &cycle.start)?;

        match (
            step,
            self.register_of(symbol),
            self.simple_operand(&cycle.limit),
        ) {
            (Some(step), Some(variable), Some(limit)) => {
                self.short_loop(cycle, variable, step, limit)
            }
            _ => self.long_loop(cycle, symbol, step, is_own),
        }
    }

    /// Un límite que está siempre en el mismo sitio: una constante o una variable de la función.
    fn simple_operand(&mut self, limit: &Expression) -> Option<Operand> {
        match &limit.without_groups().kind {
            ExpressionKind::Number { value, .. } => {
                Some(self.constant_operand(Constant::Number(*value)))
            }
            ExpressionKind::Variable(_) => {
                let symbol = self.symbol_at(limit.without_groups().location);

                self.register_of(symbol).map(Operand::register)
            }
            _ => None,
        }
    }

    /// Avanzar, comparar y repetir son una sola instrucción.
    fn short_loop(
        &mut self,
        cycle: &'a For,
        variable: Register,
        step: f64,
        limit: Operand,
    ) -> Generated<()> {
        let body = self.label();
        let end = self.label();
        let step = self.constant_operand(Constant::Number(step));

        self.at(cycle.limit.location);
        self.emit(limit_jump(
            cycle,
            Operand::register(variable),
            limit,
            false,
            end,
        ));
        self.place_label(body);
        self.inner_block(&cycle.body)?;
        self.at(cycle.limit.location);
        self.emit(if cycle.is_descending {
            Instruction::LoopDown {
                variable,
                step,
                limit,
                to: body,
            }
        } else {
            Instruction::LoopUp {
                variable,
                step,
                limit,
                to: body,
            }
        });
        self.place_label(end);
        Ok(())
    }

    /// El límite y el paso se calculan en cada vuelta.
    fn long_loop(
        &mut self,
        cycle: &'a For,
        symbol: SymbolId,
        step: Option<f64>,
        is_own: bool,
    ) -> Generated<()> {
        let body = self.label();
        let check = self.label();

        self.at(cycle.limit.location);
        self.emit(Instruction::Jump { to: check });
        self.place_label(body);
        self.inner_block(&cycle.body)?;
        self.advance(cycle, symbol, step, is_own)?;

        self.place_label(check);
        self.at(cycle.limit.location);
        let level = self.level();
        let variable = self.read_variable(symbol, None);
        let limit = self.operand(&cycle.limit, None)?;

        self.emit(limit_jump(cycle, variable, limit, true, body));
        self.release(level);
        Ok(())
    }

    fn advance(
        &mut self,
        cycle: &'a For,
        symbol: SymbolId,
        step: Option<f64>,
        is_own: bool,
    ) -> Generated<()> {
        let level = self.level();
        let place = cycle
            .step
            .as_ref()
            .map_or(cycle.limit.location, |step| step.location);

        // Cada vuelta tiene su propia variable: una función creada en ella conserva la suya.
        if is_own && self.captures.is_shared(symbol) {
            self.renew(symbol);
        }

        self.at(place);
        let own = self.register_of(symbol);
        let variable = match own {
            Some(register) => register,
            None => {
                let source = self.read_variable(symbol, None);
                let target = self.temporary();

                self.copy(target, source);
                target
            }
        };
        let step = match (step, &cycle.step) {
            (None, Some(step)) => {
                let step = self.operand(step, None)?;

                self.emit(Instruction::CheckStep { step });
                step
            }
            (step, _) => self.constant_operand(Constant::Number(step.unwrap_or(1.0))),
        };

        self.emit(if cycle.is_descending {
            Instruction::StepDown { variable, step }
        } else {
            Instruction::StepUp { variable, step }
        });
        if own.is_none() {
            self.write_variable(symbol, Operand::register(variable));
        }
        self.release(level);
        Ok(())
    }
}

/// El salto si la variable de un ciclo todavía no pasa del límite, o si ya pasó.
fn limit_jump(
    cycle: &For,
    variable: Operand,
    limit: Operand,
    when: bool,
    to: Label,
) -> Instruction {
    let operator = if cycle.is_descending {
        BinaryOperator::GreaterOrEqual
    } else {
        BinaryOperator::LessOrEqual
    };

    comparison_jump(operator, variable, limit, when, to)
}
