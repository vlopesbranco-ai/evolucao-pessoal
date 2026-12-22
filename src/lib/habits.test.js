import test from 'node:test'
import assert from 'node:assert/strict'
import { consistency, streak, weekDays, weekProgress, isExpectedOn, isScheduledOn } from './habits.js'

const T = '2026-12-22' // terça
const daily = { days_of_week: null }

test('sem registro não vira sequência nos de evitar', () => {
  assert.equal(streak({ ...daily, habit_type: 'avoid' }, {}, T), 0)
})
test('hoje em aberto não quebra a sequência', () => {
  const s = { '2026-12-21': true, '2026-12-20': true, '2026-12-18': true }
  assert.equal(streak(daily, s, T), 2)
})
test('constância ignora hoje em aberto e dias antes do recomeço', () => {
  const h = { ...daily, started_on: '2026-12-20' }
  assert.deepEqual(consistency(h, { '2026-12-20': true, '2026-12-10': true }, T), { done: 1, total: 2, pct: 50 })
  assert.equal(consistency({ ...daily, started_on: T }, {}, T).pct, null)
})
test('constância de hábito flexível usa a meta semanal', () => {
  const s = { [T]: true, '2026-12-20': true, '2026-12-18': true, '2026-12-17': true }
  assert.deepEqual(consistency({ times_per_week: 4 }, s, T), { done: 4, total: 4, pct: 100 })
})
test('semana vai de domingo a sábado e conta os dias por vir', () => {
  assert.deepEqual([weekDays(T)[0], weekDays(T)[6]], ['2026-12-20', '2026-12-26'])
  const suco = { days_of_week: [1, 2, 3, 4, 5], started_on: T }
  assert.deepEqual(weekProgress(suco, { [T]: true }, T), { done: 1, total: 4 })
  assert.deepEqual(weekProgress({ times_per_week: 4 }, { [T]: true, '2026-12-19': true }, T), { done: 1, total: 4 })
})
test('dia marcado conta mesmo antes do recomeço ou fora da programação', () => {
  const suco = { days_of_week: [1, 2, 3, 4, 5], started_on: T }
  assert.deepEqual(weekProgress(suco, { '2026-12-20': true, '2026-12-21': true }, T), { done: 2, total: 6 })
  assert.equal(streak(suco, { [T]: true, '2026-12-21': true }, T), 2)
})
test('pausado não é esperado; dia fora da programação também não', () => {
  assert.equal(isExpectedOn({ ...daily, paused_on: T }, T), false)
  assert.equal(isScheduledOn({ days_of_week: [1, 3] }, T), false)
})
