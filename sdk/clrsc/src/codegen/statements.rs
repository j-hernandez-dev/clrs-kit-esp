//! Las instrucciones y sus bloques.

use bytecode::{Constant, Instruction, Label, Operand, OwnersId, PointId, PointKind, Register};
use catalogo::ENTRY_FUNCTION;

use super::builder::Home;
use super::expressions::{Purpose, Row, comparison_jump};
use super::places::holder_of;
use super::{Generated, Generator};
use crate::ast::{
    BinaryOperator, Block, Expression, ExpressionKind, For, Function, Statement, StatementKind,
};
use crate::location::Location;
use crate::semantics::binder::declarations::literal_step;
use crate::semantics::symbols::SymbolId;

/// Cuántos valores escribe `escribir` desde sus registros. Con más, los reúne en un arreglo.
const MAXIMUM_WRITTEN: usize = 64;

impl<'a> Generator<'a> {
    /// Genera el programa principal. Lo que tienen sus variables termina con él.
    pub(super) fn program_block(&mut self, statements: &[&'a Statement]) -> Generated<()> {
        // Su ámbito dura hasta el final.
        let (owners, _) = self.start_block(statements, &[])?;

        self.statements(statements, &[])?;
        // Sus pruebas todavía usan sus variables.
        if let Some(owners) = owners
            && !self.is_test()
        {
            self.emit(Instruction::AbandonOwners { owners });
        }
        Ok(())
    }

    /// Genera un bloque. `received` son los parámetros, si es el de una función, y `closing`, los bloques de código que
    /// terminan con él, de dentro hacia fuera: los que acaban con el `si` donde está.
    pub(super) fn block(
        &mut self,
        statements: &[&'a Statement],
        received: &[SymbolId],
        closing: &[OwnersId],
    ) -> Generated<()> {
        let level = self.level();
        let (owners, has_scope) = self.start_block(statements, received)?;

        if let Some(owners) = owners {
            self.statements(statements, &[&[owners], closing].concat())?;
            self.leave_owners();
        } else {
            self.statements(statements, closing)?;
        }
        if has_scope {
            self.close_scope();
        }
        self.release(level);
        Ok(())
    }

    /// Prepara lo que declara un bloque: sus funciones se ven en todo él. Da las variables que pueden ser dueñas, si hay, y si
    /// se abrió un ámbito para seguirlas.
    fn start_block(
        &mut self,
        statements: &[&'a Statement],
        received: &[SymbolId],
    ) -> Generated<(Option<OwnersId>, bool)> {
        let declared = self.declare_variables(statements);
        let has_scope = self.open_scope(&declared);
        let owners = self.open_owners(received, &declared);

        for statement in statements {
            if let StatementKind::Function(function) = &statement.kind {
                self.declare_function(function, statement.location)?;
            }
        }
        Ok((owners, has_scope))
    }

    fn statements(&mut self, statements: &[&'a Statement], closing: &[OwnersId]) -> Generated<()> {
        let last = statements
            .iter()
            .rposition(|statement| !only_declares(statement));

        for (index, statement) in statements.iter().enumerate() {
            let level = self.level();

            if Some(index) == last {
                self.statement(statement, closing)?;
            } else {
                self.statement(statement, &[])?;
            }
            self.release(level);
        }
        if last.is_none() {
            self.close(closing);
        }
        Ok(())
    }

    fn inner_block(&mut self, block: &'a Block, closing: &[OwnersId]) -> Generated<()> {
        let statements: Vec<_> = block.statements.iter().collect();

        self.block(&statements, &[], closing)
    }

    /// Busca sitio para las variables de un bloque: las que asigna y no eran de otro que lo contiene.
    fn declare_variables(&mut self, statements: &[&'a Statement]) -> Vec<SymbolId> {
        let mut declared = Vec::new();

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
                declared.push(symbol);
            }
        }
        declared
    }

    /// Si una función se puede llamar directamente, sin guardarla en ningún sitio.
    fn is_direct(&self, function: &Function) -> bool {
        self.direct_function(self.symbol_at(function.name.location))
            .is_some()
    }

    fn declare_function(&mut self, function: &'a Function, place: Location) -> Generated<()> {
        let symbol = self.symbol_at(function.name.location);
        let id = self.functions[&symbol];

        self.function(id, function, place)?;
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

    /// `closing`: los bloques de código que terminan justo después.
    fn statement(&mut self, statement: &'a Statement, closing: &[OwnersId]) -> Generated<()> {
        if only_declares(statement) {
            return Ok(());
        }

        self.at(statement.location);
        if !matches!(
            statement.kind,
            StatementKind::If { .. }
                | StatementKind::While { .. }
                | StatementKind::For(_)
                | StatementKind::Function(_)
        ) {
            self.step(statement.location, true);
            self.count(PointKind::Statement, statement.location, None);
        }
        match &statement.kind {
            StatementKind::Assignment { target, value } => {
                let count = self.owners.count_used(target) + self.owners.count_stored(value);

                self.settled(count, |generator| generator.assignment(target, value))?;
            }
            StatementKind::If {
                branches,
                otherwise,
            } => return self.selection(branches, otherwise.as_ref(), closing),
            StatementKind::While { condition, body } => self.while_loop(condition, body)?,
            StatementKind::For(cycle) => self.for_loop(cycle)?,
            StatementKind::Return(value) => {
                let count = self.owners.count_stored(value);
                let value = self.settled(count, |generator| {
                    generator.stored(value, Purpose::Result, None)
                })?;

                self.close_all();
                self.leave();
                self.emit(Instruction::Return { value });
            }
            StatementKind::Read(places) => {
                for place in places {
                    let count = self.owners.count_used(place);

                    self.settled(count, |generator| generator.read_into(place))?;
                }
            }
            StatementKind::Write(values) => {
                let count = values
                    .iter()
                    .map(|value| self.owners.count_used(value))
                    .sum();

                self.settled(count, |generator| generator.write(values))?;
            }
            StatementKind::Call(call) => {
                let count = self.owners.count_stored(call);

                self.settled(count, |generator| {
                    let target = generator.temporary();

                    generator.call(call, target, Some(target))?;
                    if generator.owners.may_own(call) {
                        generator.discard(target);
                    }
                    Ok(())
                })?;
            }
            // Al probar un archivo, sólo se ejecuta si una prueba la llama.
            StatementKind::Function(_) if self.is_test() => {}
            StatementKind::Function(function) => {
                self.step(statement.location, false);
                self.call_entry(function)?;
            }
        }
        self.close(closing);
        Ok(())
    }

    /// Nadie guarda lo que devolvió una llamada.
    fn discard(&mut self, source: Register) {
        self.emit(Instruction::Discard {
            source: Operand::register(source),
        });
    }

    /// `Principal` se llama sola donde se declara.
    fn call_entry(&mut self, function: &Function) -> Generated<()> {
        let target = self.temporary();

        self.call_function(&function.name, &[], target, Some(target))?;
        if self.owners.returns_owner(function) {
            self.discard(target);
        }
        Ok(())
    }

    // ---- Variables y posiciones

    fn assignment(&mut self, target: &Expression, value: &Expression) -> Generated<()> {
        if let ExpressionKind::Variable(_) = target.kind {
            return self.assign(self.symbol_at(target.location), value);
        }

        let purpose = Purpose::Place(holder_of(target));

        self.write_place(target, |generator| generator.stored(value, purpose, None))
    }

    /// Guarda el valor de una expresión en una variable, calculándolo ya en su registro si se puede.
    fn assign(&mut self, symbol: SymbolId, value: &Expression) -> Generated<()> {
        if !self.is_held(symbol)
            && let Some(target) = self.register_of(symbol)
        {
            return self.stored_into(value, Purpose::Variable, target, false);
        }

        let source = self.stored(value, Purpose::Variable, None)?;

        self.store(symbol, source);
        Ok(())
    }

    /// El registro de una variable, si está en uno y no en una caja.
    fn register_of(&mut self, symbol: SymbolId) -> Option<Register> {
        match self.home(symbol) {
            Some(Home::Near(register)) if !self.captures.is_shared(symbol) => Some(register),
            _ => None,
        }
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

            self.store(symbol, source);
        } else {
            self.write_place(place, read)?;
        }
        self.release(level);
        Ok(())
    }

    fn write(&mut self, values: &[Expression]) -> Generated<()> {
        if values.len() > MAXIMUM_WRITTEN {
            let array = self.temporary();

            self.array(values, Purpose::Use, array, Some(array))?;
            self.emit(Instruction::WriteItems { array });
        } else {
            let Row { first, count } = self.row(&Purpose::Use.of(values), None)?;

            self.emit(Instruction::Write { first, count });
        }
        Ok(())
    }

    // ---- Selecciones y ciclos

    /// Salta a una etiqueta si una condición se cumple, o si no se cumple. Lo que den sus llamadas y nadie guarde termina
    /// antes. `point`: el que cuenta lo que da, si se mide.
    fn branch(
        &mut self,
        condition: &Expression,
        when: bool,
        to: Label,
        point: Option<PointId>,
    ) -> Generated<()> {
        let count = self.owners.count_used(condition);

        if count == 0 && point.is_none() {
            return self.jump_if(condition, when, to);
        }

        let level = self.level();
        let condition = self.settled(count, |generator| generator.operand(condition, None))?;

        if let Some(point) = point {
            self.emit(Instruction::CountCondition { condition, point });
        }
        self.emit(if when {
            Instruction::JumpIfTrue { condition, to }
        } else {
            Instruction::JumpIfFalse { condition, to }
        });
        self.release(level);
        Ok(())
    }

    /// `closing`: los bloques de código que terminan con la selección. Cada rama termina los suyos.
    fn selection(
        &mut self,
        branches: &'a [(Expression, Block)],
        otherwise: Option<&'a Block>,
        closing: &[OwnersId],
    ) -> Generated<()> {
        let end = self.label();

        for (index, (condition, body)) in branches.iter().enumerate() {
            let is_last = index + 1 == branches.len() && otherwise.is_none();
            let is_end = is_last && closing.is_empty();
            let next = if is_end { end } else { self.label() };

            self.at(condition.location);
            self.step(condition.location, true);

            let point = self.point(PointKind::Branch, condition.location, None);

            self.branch(condition, false, next, point)?;
            self.inner_block(body, closing)?;
            if !is_end {
                self.emit(Instruction::Jump { to: end });
                self.place_label(next);
            }
            // No se cumplió ninguna.
            if is_last && !is_end {
                self.at(condition.location);
                self.close(closing);
            }
        }
        if let Some(body) = otherwise {
            self.inner_block(body, closing)?;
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
        self.check_stop();
        self.inner_block(body, &[])?;
        self.place_label(check);
        self.at(condition.location);
        self.step(condition.location, true);

        let point = self.point(PointKind::Loop, condition.location, None);

        self.branch(condition, true, start, point)
    }

    fn for_loop(&mut self, cycle: &'a For) -> Generated<()> {
        let symbol = self.symbol_at(cycle.variable.location);
        // Si el nombre ya existía, el ciclo usa esa variable.
        let is_own = self.home(symbol).is_none();

        if is_own {
            self.declare(symbol);
        }

        let has_scope = is_own && self.open_scope(&[symbol]);

        // El uno de un paso que no se escribe, o uno escrito como número, ya se sabe que es válido.
        let step = match &cycle.step {
            None => Some(1.0),
            Some(step) => match literal_step(step) {
                Some(Ok(number)) => Some(number),
                _ => None,
            },
        };

        self.at(cycle.start.location);
        self.step(cycle.start.location, false);
        self.count(PointKind::Statement, cycle.start.location, None);

        let count = self.owners.count_used(&cycle.start);

        self.settled(count, |generator| {
            generator.start_loop(symbol, &cycle.start)
        })?;

        let point = self.point(PointKind::Loop, cycle.limit.location, None);

        match (
            step,
            self.register_of(symbol),
            self.simple_operand(&cycle.limit),
        ) {
            (Some(step), Some(variable), Some(limit)) if point.is_none() && !self.follows => {
                self.short_loop(cycle, variable, step, limit)?;
            }
            _ => self.long_loop(cycle, symbol, step, is_own, point)?,
        }
        if has_scope {
            self.close_scope();
        }
        Ok(())
    }

    /// El primer valor de la variable. Si es un puntero, el ciclo lo mueve, y no puede ser el dueño de un bloque.
    fn start_loop(&mut self, symbol: SymbolId, start: &Expression) -> Generated<()> {
        if !self.owners.may_own(start) {
            return self.assign(symbol, start);
        }

        let level = self.level();
        let source = self.movable(start, None)?;

        self.store(symbol, source);
        self.release(level);
        Ok(())
    }

    /// Un límite que está siempre en el mismo sitio: una constante o una variable de la función.
    fn simple_operand(&mut self, limit: &Expression) -> Option<Operand> {
        match &limit.without_groups().kind {
            ExpressionKind::Number { value, .. } => {
                Some(self.constant_operand(Constant::Number(*value)))
            }
            ExpressionKind::Variable(_) => {
                let symbol = self.symbol_at(limit.without_groups().location);

                // La que puede quedarse sin su bloque se comprueba en cada vuelta.
                self.register_of(symbol)
                    .filter(|_| !self.owners.is_transferred(symbol))
                    .map(Operand::register)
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
        self.check_stop();
        self.inner_block(&cycle.body, &[])?;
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
        point: Option<PointId>,
    ) -> Generated<()> {
        let body = self.label();
        let check = self.label();

        self.at(cycle.limit.location);
        self.emit(Instruction::Jump { to: check });
        self.place_label(body);
        self.check_stop();
        self.inner_block(&cycle.body, &[])?;
        self.advance(cycle, symbol, step, is_own)?;

        self.place_label(check);
        self.at(cycle.limit.location);
        self.step(cycle.limit.location, true);

        let level = self.level();
        let count = self.owners.count_used(&cycle.limit);

        if count == 0 && point.is_none() {
            let variable = self.read_variable(symbol, None);
            let limit = self.operand(&cycle.limit, None)?;

            self.emit(limit_jump(cycle, variable, limit, true, body));
        } else {
            let target = self.temporary();

            self.settled(count, |generator| {
                let variable = generator.read_variable(symbol, None);
                let limit = generator.operand(&cycle.limit, None)?;
                let (left, right) = if cycle.is_descending {
                    (limit, variable)
                } else {
                    (variable, limit)
                };

                generator.emit(Instruction::LessOrEqual {
                    target,
                    left,
                    right,
                });
                Ok(())
            })?;

            let condition = Operand::register(target);

            if let Some(point) = point {
                self.emit(Instruction::CountCondition { condition, point });
            }
            self.emit(Instruction::JumpIfTrue {
                condition,
                to: body,
            });
        }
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
        self.step(place, false);

        let count = cycle
            .step
            .as_ref()
            .map_or(0, |step| self.owners.count_used(step));

        self.settled(count, |generator| generator.take_step(cycle, symbol, step))?;
        self.release(level);
        Ok(())
    }

    fn take_step(&mut self, cycle: &'a For, symbol: SymbolId, step: Option<f64>) -> Generated<()> {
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
        Ok(())
    }
}

/// Si es la declaración de una función, que ya se generó y donde está no hace nada. `Principal` sí: se llama sola.
fn only_declares(statement: &Statement) -> bool {
    matches!(
        &statement.kind,
        StatementKind::Function(function)
            if function.structure.is_some() || function.name.text != ENTRY_FUNCTION
    )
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
