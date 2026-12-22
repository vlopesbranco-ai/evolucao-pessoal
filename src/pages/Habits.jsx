import { useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { todayStr } from '../lib/date'
import { FOCUS_LIMIT, PERIODS, WEEKS_BACK, addDays, isExpectedOn, isFlexible, isPaused, weekDays, weekProgress, weekday } from '../lib/habits'
import { useHabits } from '../lib/useHabits'
import { BLOCKS, blockOf } from '../lib/periodStyle'

const WEEKDAYS = [
  { value: 0, label: 'D' },
  { value: 1, label: 'S' },
  { value: 2, label: 'T' },
  { value: 3, label: 'Q' },
  { value: 4, label: 'Q' },
  { value: 5, label: 'S' },
  { value: 6, label: 'S' },
]

const SUGGESTED_CATEGORIES = ['Saúde', 'Alimentação', 'Trabalho', 'Casamento', 'Filha', 'Financeiro', 'Estudo', 'Pessoal']

function emptyForm() {
  return { name: '', category: '', habit_type: 'build', scheduleMode: 'daily', days_of_week: [], times_per_week: 3, period: '', goal: '' }
}

function habitToForm(habit) {
  const scheduleMode = habit.times_per_week ? 'weekly' : habit.days_of_week?.length ? 'days' : 'daily'
  return {
    name: habit.name,
    category: habit.category ?? '',
    habit_type: habit.habit_type ?? 'build',
    scheduleMode,
    days_of_week: habit.days_of_week ?? [],
    times_per_week: habit.times_per_week ?? 3,
    period: habit.period ?? '',
    goal: habit.goal ?? '',
  }
}

function formToPayload(form) {
  return {
    name: form.name.trim(),
    category: form.category.trim() || null,
    habit_type: form.habit_type,
    days_of_week: form.scheduleMode === 'days' && form.days_of_week.length ? form.days_of_week : null,
    times_per_week: form.scheduleMode === 'weekly' ? form.times_per_week : null,
    period: form.period || null,
    goal: form.habit_type === 'build' ? form.goal.trim() || null : null,
  }
}

function CategoryPicker({ value, onChange }) {
  const isCustom = value && !SUGGESTED_CATEGORIES.includes(value)
  return (
    <div className="flex gap-2">
      <select
        value={isCustom ? '__custom__' : value || ''}
        onChange={(e) => onChange(e.target.value === '__custom__' ? ' ' : e.target.value)}
        className="flex-1 border border-slate-300 px-3 py-2 text-sm bg-white"
      >
        <option value="">Sem categoria</option>
        {SUGGESTED_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
        <option value="__custom__">Outra...</option>
      </select>
      {isCustom && (
        <input
          value={value.trim()}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Nome da categoria"
          className="flex-1 border border-slate-300 px-3 py-2 text-sm"
          autoFocus
        />
      )}
    </div>
  )
}

function SchedulePicker({ f, setF }) {
  return (
    <div className="space-y-2">
      <select
        value={f.scheduleMode}
        onChange={(e) => setF({ ...f, scheduleMode: e.target.value })}
        className="w-full border border-slate-300 px-3 py-2 text-sm bg-white"
      >
        <option value="daily">Todo dia</option>
        <option value="days">Dias específicos</option>
        <option value="weekly">X vezes por semana (sem dia fixo)</option>
      </select>
      {f.scheduleMode === 'days' && (
        <div className="flex gap-1">
          {WEEKDAYS.map((d) => (
            <button
              type="button"
              key={d.value}
              onClick={() =>
                setF({
                  ...f,
                  days_of_week: f.days_of_week.includes(d.value)
                    ? f.days_of_week.filter((x) => x !== d.value)
                    : [...f.days_of_week, d.value].sort(),
                })
              }
              className={`w-8 h-8 text-xs border ${
                f.days_of_week.includes(d.value)
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'border-slate-300 text-slate-500 hover:border-slate-400'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
      )}
      {f.scheduleMode === 'weekly' && (
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <button
            type="button"
            onClick={() => setF({ ...f, times_per_week: Math.max(1, f.times_per_week - 1) })}
            className="w-8 h-8 border border-slate-300 hover:border-slate-400"
          >
            −
          </button>
          <span className="w-20 text-center">{f.times_per_week}x/semana</span>
          <button
            type="button"
            onClick={() => setF({ ...f, times_per_week: Math.min(7, f.times_per_week + 1) })}
            className="w-8 h-8 border border-slate-300 hover:border-slate-400"
          >
            +
          </button>
        </div>
      )}
    </div>
  )
}

function HabitTypeToggle({ value, onChange }) {
  return (
    <div className="flex gap-1 text-xs">
      <button
        type="button"
        onClick={() => onChange('build')}
        className={`flex-1 px-3 py-1.5 border ${
          value === 'build' ? 'bg-emerald-500 text-white border-emerald-500' : 'border-slate-300 text-slate-500'
        }`}
      >
        Fazer
      </button>
      <button
        type="button"
        onClick={() => onChange('avoid')}
        className={`flex-1 px-3 py-1.5 border ${
          value === 'avoid' ? 'bg-red-500 text-white border-red-500' : 'border-slate-300 text-slate-500'
        }`}
      >
        Evitar
      </button>
    </div>
  )
}

function PeriodPicker({ value, onChange }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full border border-slate-300 px-3 py-2 text-sm bg-white"
      aria-label="Bloco do dia"
    >
      <option value="">Qualquer hora</option>
      {PERIODS.map((p) => (
        <option key={p.value} value={p.value}>
          {p.label}
        </option>
      ))}
    </select>
  )
}

function HabitFields({ f, setF, autoFocus }) {
  return (
    <>
      <input
        value={f.name}
        onChange={(e) => setF({ ...f, name: e.target.value })}
        placeholder="Nome (ex: Leitura, Academia)"
        className="w-full border border-slate-300 px-3 py-2 text-sm"
        autoFocus={autoFocus}
      />
      <HabitTypeToggle value={f.habit_type} onChange={(v) => setF({ ...f, habit_type: v })} />
      {f.habit_type === 'build' && (
        <input
          value={f.goal}
          onChange={(e) => setF({ ...f, goal: e.target.value })}
          placeholder="Meta (ex: 5 minutos, 2 páginas)"
          className="w-full border border-slate-300 px-3 py-2 text-sm"
        />
      )}
      <PeriodPicker value={f.period} onChange={(p) => setF({ ...f, period: p })} />
      <SchedulePicker f={f} setF={setF} />
      <CategoryPicker value={f.category} onChange={(c) => setF({ ...f, category: c })} />
    </>
  )
}

function dayLabel(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric' })
}

const shortDate = (iso) => iso.slice(8) + '/' + iso.slice(5, 7)

// Um quadradinho por dia: cheio = marcado, contorno = hoje em aberto,
// claro = sem marcação, bem claro = dia que não era esperado.
function dayCellClass(done, expected, iso, today) {
  if (done) return 'bg-slate-900 text-white'
  if (iso === today) return 'border-2 border-slate-900/70'
  return expected ? 'bg-white/70' : 'bg-white/30'
}

export default function Habits() {
  const { user, focus, paused, focusFull, doneByHabit, loading, error, write, toggle } = useHabits()
  const [showAddForm, setShowAddForm] = useState(false)
  const [form, setForm] = useState(emptyForm())
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState(emptyForm())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [showPaused, setShowPaused] = useState(false)
  const today = todayStr()
  const [weeksBack, setWeeksBack] = useState(0)
  const week = weekDays(addDays(today, -7 * weeksBack))

  async function addHabit(e) {
    e.preventDefault()
    if (!form.name.trim()) return
    const ok = await write(
      supabase.from('habits').insert({
        user_id: user.id,
        ...formToPayload(form),
        started_on: today,
        paused_on: focusFull ? today : null,
      })
    )
    if (!ok) return
    if (focusFull) setShowPaused(true)
    setForm(emptyForm())
    setShowAddForm(false)
  }

  function startEdit(habit) {
    setConfirmDelete(false)
    setEditingId(habit.id)
    setEditForm(habitToForm(habit))
  }

  async function saveEdit(habitId) {
    if (!editForm.name.trim()) return
    if (await write(supabase.from('habits').update(formToPayload(editForm)).eq('id', habitId))) setEditingId(null)
  }

  async function pause(habit) {
    if (await write(supabase.from('habits').update({ paused_on: today }).eq('id', habit.id))) setEditingId(null)
  }

  // Retomar zera a cobrança: a contagem recomeça hoje, o histórico fica.
  function resume(habit) {
    return write(supabase.from('habits').update({ paused_on: null, started_on: today }).eq('id', habit.id))
  }

  // Exclui o hábito de vez; as marcações dele somem junto (ON DELETE CASCADE)
  async function remove(habitId) {
    if (await write(supabase.from('habits').delete().eq('id', habitId))) {
      setEditingId(null)
      setConfirmDelete(false)
    }
  }

  function daysLabel(habit) {
    if (isFlexible(habit)) return `${habit.times_per_week} vezes por semana`
    if (!habit.days_of_week || habit.days_of_week.length % 7 === 0) return 'todo dia'
    return habit.days_of_week.map((d) => ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][d]).join(', ')
  }

  function score(habit) {
    const { done, total } = weekProgress(habit, doneByHabit[habit.id], week[0])
    return total ? `${done} de ${total}` : ''
  }

  function renderEditor(habit) {
    return (
      <li key={habit.id} className="bg-slate-50 rounded-3xl p-4 space-y-3">
        <HabitFields f={editForm} setF={setEditForm} />
        {confirmDelete ? (
          <div className="rounded-2xl bg-red-50 p-3 space-y-2">
            <p className="text-sm text-red-700">
              Excluir "{habit.name}"? Todo o histórico de marcações dele também será apagado. Não dá para desfazer.
              Pausar guarda o histórico.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDelete(false)} className="min-h-11 px-3 text-sm text-slate-600">
                Não
              </button>
              <button onClick={() => remove(habit.id)} className="min-h-11 bg-red-700 text-white px-4 text-sm font-semibold">
                Sim, excluir
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <button onClick={() => setConfirmDelete(true)} className="min-h-11 px-1 text-sm text-red-700">
              Excluir
            </button>
            {!isPaused(habit) && (
              <button onClick={() => pause(habit)} className="min-h-11 px-3 text-sm text-slate-700">
                Pausar
              </button>
            )}
            <button onClick={() => setEditingId(null)} className="ml-auto min-h-11 px-3 text-sm text-slate-600">
              Cancelar
            </button>
            <button onClick={() => saveEdit(habit.id)} className="min-h-11 bg-brand-600 text-white px-4 text-sm font-semibold hover:bg-brand-700">
              Salvar
            </button>
          </div>
        )}
      </li>
    )
  }

  function renderCard(habit) {
    if (editingId === habit.id) return renderEditor(habit)
    const block = blockOf(habit)
    const marked = doneByHabit[habit.id]

    return (
      <li key={habit.id} className={`${block.bg} rounded-3xl p-4 space-y-3`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display font-bold text-xl leading-tight text-slate-900">
              {habit.habit_type === 'avoid' ? `Evitar ${habit.name.toLowerCase()}` : habit.name}
            </h2>
            <p className="text-sm text-slate-700">
              {block.label}, {daysLabel(habit)}
            </p>
            {habit.goal && <p className="text-sm text-slate-700">Meta: {habit.goal}</p>}
          </div>
          <div className="shrink-0 text-right">
            <p className="font-bold text-slate-900">{score(habit)}</p>
            <button onClick={() => startEdit(habit)} className="py-1 text-sm underline underline-offset-2 text-slate-700">
              editar
            </button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {week.map((iso) => {
            const expected = isExpectedOn(habit, iso)
            const done = !!marked?.[iso]
            return (
              <button
                key={iso}
                disabled={iso > today}
                onClick={() => toggle(habit, iso)}
                aria-label={`${habit.name}, ${dayLabel(iso)}`}
                aria-pressed={done}
                className={`flex flex-col items-center gap-1 py-1 text-[13px] font-semibold text-slate-700 ${iso > today ? 'opacity-50' : ''}`}
              >
                <span
                  className={`w-full h-9 rounded-lg flex items-center justify-center ${dayCellClass(done, expected, iso, today)}`}
                >
                  {done && <Check size={16} strokeWidth={3} aria-hidden="true" />}
                </span>
                <span className={iso === today ? 'underline underline-offset-4 decoration-2 text-slate-900' : ''}>{WEEKDAYS[weekday(iso)].label}</span>
              </button>
            )
          })}
        </div>
      </li>
    )
  }

  const ordered = BLOCKS.flatMap((b) => focus.filter((h) => blockOf(h) === b))

  return (
    <div className="h-full overflow-y-auto safe-scroll py-5 space-y-3.5">
      <div className="flex items-center justify-between px-1">
        <div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-slate-900">Hábitos</h1>
          <p className="text-slate-500">
            {focus.length} de {FOCUS_LIMIT} em foco
          </p>
        </div>
        <button
          onClick={() => setShowAddForm((v) => !v)}
          aria-label={showAddForm ? 'Fechar' : 'Novo hábito'}
          className={`w-13 h-13 rounded-full flex items-center justify-center ${
            showAddForm ? 'bg-slate-100 text-slate-900' : 'bg-brand-600 text-white hover:bg-brand-700'
          }`}
        >
          {showAddForm ? <X size={24} /> : <Plus size={24} />}
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {focus.length > FOCUS_LIMIT && (
        <p className="rounded-2xl bg-slate-100 px-4 py-3 text-sm text-slate-900">
          Você tem {focus.length} hábitos ativos. Escolha até {FOCUS_LIMIT} e pause os outros em "editar". O histórico fica guardado.
        </p>
      )}

      {showAddForm && (
        <form onSubmit={addHabit} className="space-y-3 bg-slate-50 rounded-3xl p-4">
          <HabitFields f={form} setF={setForm} autoFocus />
          {focusFull && <p className="text-sm text-slate-600">O foco já está completo, então este hábito entra em Pausados.</p>}
          <button className="w-full min-h-12 bg-brand-600 text-white font-semibold hover:bg-brand-700">Adicionar</button>
        </form>
      )}

      {loading ? (
        <p className="px-1 text-slate-500">Carregando...</p>
      ) : (
        <>
          {focus.length === 0 && !error && (
            <p className="rounded-3xl bg-slate-50 p-5 text-slate-600">Nenhum hábito em foco. Toque em "+" ou retome um dos pausados.</p>
          )}
          {focus.length > 0 && (
            <div className="flex items-center justify-between rounded-2xl bg-slate-100">
              <button
                onClick={() => setWeeksBack(weeksBack + 1)}
                disabled={weeksBack >= WEEKS_BACK}
                aria-label="Semana anterior"
                className="w-12 h-12 flex items-center justify-center disabled:text-slate-300"
              >
                <ChevronLeft size={22} />
              </button>
              <p className="font-semibold text-slate-900" aria-live="polite">
                {weeksBack === 0 ? 'Esta semana' : weeksBack === 1 ? 'Semana passada' : `${shortDate(week[0])} a ${shortDate(week[6])}`}
              </p>
              <button
                onClick={() => setWeeksBack(weeksBack - 1)}
                disabled={weeksBack === 0}
                aria-label="Próxima semana"
                className="w-12 h-12 flex items-center justify-center disabled:text-slate-300"
              >
                <ChevronRight size={22} />
              </button>
            </div>
          )}
          <ul className="space-y-3.5">{ordered.map(renderCard)}</ul>
          {focus.length > 0 && (
            <p className="px-1 text-sm text-slate-500">Toque em qualquer dia que passou para marcar ou desmarcar.</p>
          )}

          {paused.length > 0 && (
            <div className="space-y-2">
              <button
                onClick={() => setShowPaused((v) => !v)}
                aria-expanded={showPaused}
                className="w-full min-h-12 rounded-2xl bg-slate-100 px-4 flex items-center justify-between font-semibold text-slate-900"
              >
                <span>Pausados ({paused.length})</span>
                <span className="text-sm font-medium">{showPaused ? 'ocultar' : 'mostrar'}</span>
              </button>
              {showPaused && (
                <>
                  {focusFull && <p className="px-1 text-sm text-slate-600">Para retomar um destes, pause antes um dos que estão em foco.</p>}
                  <ul className="space-y-2">
                    {paused.map((habit) =>
                      editingId === habit.id ? (
                        renderEditor(habit)
                      ) : (
                        <li key={habit.id} className="flex items-center justify-between gap-3 bg-slate-50 rounded-2xl px-4 py-1">
                          <span className="text-slate-900 min-w-0">{habit.name}</span>
                          <span className="flex items-center gap-1 shrink-0 text-sm">
                            <button onClick={() => startEdit(habit)} className="min-h-11 px-2 text-slate-600">
                              editar
                            </button>
                            <button
                              onClick={() => resume(habit)}
                              disabled={focusFull}
                              className="min-h-11 px-2 font-semibold text-brand-700 disabled:text-slate-400"
                            >
                              Retomar
                            </button>
                          </span>
                        </li>
                      )
                    )}
                  </ul>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
