// Regras dos hábitos, usadas pelo app e pelo conector (worker/mcp.js).
// Só trabalha com datas 'AAAA-MM-DD', para não depender do fuso de quem chama.

export const FOCUS_LIMIT = 5
export const WEEKS_BACK = 12 // até onde dá para voltar na tela Hábitos

export const PERIODS = [
  { value: 'manha', label: 'Manhã' },
  { value: 'tarde', label: 'Tarde' },
  { value: 'noite', label: 'Noite' },
]

export const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
export const weekday = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay() // 0 = domingo
export const weekStart = (iso) => addDays(iso, -weekday(iso))

export const isFlexible = (habit) => !!habit.times_per_week
export const isPaused = (habit) => !!habit.paused_on

export function isScheduledOn(habit, iso) {
  if (isFlexible(habit)) return true
  if (!habit.days_of_week || habit.days_of_week.length === 0) return true
  return habit.days_of_week.includes(weekday(iso))
}

// Em foco, já iniciado e programado para o dia
export function isExpectedOn(habit, iso) {
  return !isPaused(habit) && (!habit.started_on || iso >= habit.started_on) && isScheduledOn(habit, iso)
}

// Constância: marcados / esperados nos últimos `days` dias. Dia marcado sempre
// conta, mesmo fora da programação. Hoje, sem marcação, ainda está em aberto.
export function consistency(habit, done = {}, today, days = 7) {
  let count = 0
  let expected = 0
  for (let i = 0; i < days; i++) {
    const iso = addDays(today, -i)
    if (done[iso]) count++
    if (done[iso] || (isExpectedOn(habit, iso) && iso !== today)) expected++
  }
  if (isFlexible(habit)) expected = Math.max(count, Math.round((expected * habit.times_per_week) / 7))
  return { done: count, total: expected, pct: expected ? Math.round((count / expected) * 100) : null }
}

// Domingo a sábado da semana do dia informado
export const weekDays = (iso) => Array.from({ length: 7 }, (_, i) => addDays(weekStart(iso), i))

// Marcados na semana do dia informado e quantos a semana pede (inclui os dias por vir)
export function weekProgress(habit, done = {}, iso) {
  const days = weekDays(iso)
  const count = days.filter((d) => done[d]).length
  const target = isFlexible(habit)
    ? Math.max(count, habit.times_per_week)
    : days.filter((d) => done[d] || isExpectedOn(habit, d)).length
  return { done: count, total: target }
}

// Dias programados seguidos marcados. Dia sem marcação quebra, inclusive nos de evitar.
export function streak(habit, done = {}, today, max = 112) {
  if (isFlexible(habit) || isPaused(habit)) return 0
  let n = 0
  for (let i = 0; i < max; i++) {
    const iso = addDays(today, -i)
    if (done[iso]) n++
    else if (habit.started_on && iso < habit.started_on) break
    else if (isScheduledOn(habit, iso) && iso !== today) break
  }
  return n
}

// Marcado = feito, ou "resisti" nos hábitos de evitar.
// [{habit_id, log_date}] -> { [habit_id]: { [log_date]: true } }
export function groupLogs(logs) {
  const map = {}
  for (const l of logs ?? []) (map[l.habit_id] ||= {})[l.log_date] = true
  return map
}
