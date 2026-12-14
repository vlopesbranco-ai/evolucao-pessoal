import { useEffect, useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayStr, localDateStr } from '../lib/date'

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

function isFlexible(habit) {
  return !!habit.times_per_week
}

function isScheduledToday(habit) {
  if (isFlexible(habit)) return true
  if (!habit.days_of_week || habit.days_of_week.length === 0) return true
  return habit.days_of_week.includes(new Date().getDay())
}

// Marcador de conclusão do dia: começa vermelho e vai passando por amarelo
// até verde conforme os hábitos programados pra hoje vão sendo marcados.
function pctBucket(done, total) {
  if (!total) return null
  const pct = (done / total) * 100
  if (pct < 50) return { dot: 'bg-red-500', badge: 'bg-red-50 text-red-600 border-red-200' }
  if (pct < 80) return { dot: 'bg-amber-500', badge: 'bg-amber-50 text-amber-600 border-amber-200' }
  return { dot: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-600 border-emerald-200' }
}

function isScheduledOn(habit, date) {
  if (isFlexible(habit)) return true
  if (!habit.days_of_week || habit.days_of_week.length === 0) return true
  return habit.days_of_week.includes(date.getDay())
}

function startOfWeek(date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - d.getDay())
  return d
}

function emptyForm() {
  return { name: '', category: '', habit_type: 'build', scheduleMode: 'daily', days_of_week: [], times_per_week: 3 }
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
  }
}

function formToPayload(form) {
  return {
    name: form.name.trim(),
    category: form.category.trim() || null,
    habit_type: form.habit_type,
    days_of_week: form.scheduleMode === 'days' && form.days_of_week.length ? form.days_of_week : null,
    times_per_week: form.scheduleMode === 'weekly' ? form.times_per_week : null,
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

export default function Habits() {
  const { user } = useAuth()
  const [habits, setHabits] = useState([])
  const [logsByDate, setLogsByDate] = useState({})
  const [selectedDate, setSelectedDate] = useState(todayStr())
  const [streaks, setStreaks] = useState({})
  const [weeklyProgress, setWeeklyProgress] = useState({})
  const [showAddForm, setShowAddForm] = useState(false)
  const [form, setForm] = useState(emptyForm())
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState(emptyForm())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [loading, setLoading] = useState(true)
  const [categoryFilter, setCategoryFilter] = useState('Todas')

  async function load() {
    setLoading(true)
    const { data: habitsData } = await supabase
      .from('habits')
      .select('*')
      .eq('archived', false)
      .order('created_at', { ascending: true })

    const { data: logsData } = await supabase
      .from('habit_logs')
      .select('habit_id, log_date')
      .order('log_date', { ascending: false })

    setHabits(habitsData ?? [])

    const byDate = {}
    for (const log of logsData ?? []) {
      if (!byDate[log.log_date]) byDate[log.log_date] = new Set()
      byDate[log.log_date].add(log.habit_id)
    }
    setLogsByDate(byDate)

    const byHabit = {}
    for (const log of logsData ?? []) {
      if (!byHabit[log.habit_id]) byHabit[log.habit_id] = new Set()
      byHabit[log.habit_id].add(log.log_date)
    }

    const weekStart = localDateStr(startOfWeek(new Date()))
    const weekEnd = localDateStr(new Date(startOfWeek(new Date()).getTime() + 6 * 86400000))

    const streakMap = {}
    const weeklyMap = {}
    for (const habit of habitsData ?? []) {
      const dates = byHabit[habit.id] ?? new Set()

      if (isFlexible(habit)) {
        let count = 0
        for (const d of dates) {
          if (d >= weekStart && d <= weekEnd) count++
        }
        weeklyMap[habit.id] = count
        continue
      }

      let streak = 0
      let cursor = new Date()
      if (!dates.has(todayStr()) && isScheduledToday(habit)) cursor.setDate(cursor.getDate() - 1)
      for (let i = 0; i < 400; i++) {
        const dateStr = localDateStr(cursor)
        if (isScheduledOn(habit, cursor)) {
          if (dates.has(dateStr)) {
            streak++
          } else {
            break
          }
        }
        cursor.setDate(cursor.getDate() - 1)
      }
      streakMap[habit.id] = streak
    }
    setStreaks(streakMap)
    setWeeklyProgress(weeklyMap)
    setLoading(false)
  }

  useEffect(() => {
    load()
    function msUntilNextMidnight() {
      const now = new Date()
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5)
      return next - now
    }
    let timeoutId
    function scheduleReload() {
      timeoutId = setTimeout(() => {
        load()
        scheduleReload()
      }, msUntilNextMidnight())
    }
    scheduleReload()
    return () => clearTimeout(timeoutId)
  }, [])

  async function addHabit(e) {
    e.preventDefault()
    if (!form.name.trim()) return
    await supabase.from('habits').insert({ user_id: user.id, ...formToPayload(form) })
    setForm(emptyForm())
    setShowAddForm(false)
    load()
  }

  function startEdit(habit) {
    setConfirmDelete(false)
    setEditingId(habit.id)
    setEditForm(habitToForm(habit))
  }

  async function saveEdit(habitId) {
    if (!editForm.name.trim()) return
    await supabase.from('habits').update(formToPayload(editForm)).eq('id', habitId)
    setEditingId(null)
    load()
  }

  async function toggleForDate(habit, dateStr) {
    const doneSet = logsByDate[dateStr] ?? new Set()
    const done = doneSet.has(habit.id)
    if (done) {
      await supabase.from('habit_logs').delete().eq('habit_id', habit.id).eq('log_date', dateStr)
    } else {
      await supabase.from('habit_logs').insert({ habit_id: habit.id, user_id: user.id, log_date: dateStr })
    }
    load()
  }

  // Exclui o hábito de vez; as marcações dele somem junto (ON DELETE CASCADE)
  async function remove(habitId) {
    await supabase.from('habits').delete().eq('id', habitId)
    setEditingId(null)
    setConfirmDelete(false)
    load()
  }

  function daysLabel(habit) {
    if (isFlexible(habit)) return `${habit.times_per_week}x/semana`
    if (!habit.days_of_week || habit.days_of_week.length === 0) return 'todo dia'
    return habit.days_of_week.map((d) => WEEKDAYS[d].label).join(' ')
  }

  const categories = useMemo(() => {
    const set = new Set(habits.map((h) => h.category?.trim()).filter(Boolean))
    return ['Todas', ...Array.from(set).sort(), 'Sem categoria']
  }, [habits])

  const filteredHabits = useMemo(() => {
    if (categoryFilter === 'Todas') return habits
    if (categoryFilter === 'Sem categoria') return habits.filter((h) => !h.category)
    return habits.filter((h) => h.category === categoryFilter)
  }, [habits, categoryFilter])

  const grouped = useMemo(() => {
    const groups = {}
    for (const habit of filteredHabits) {
      const key = habit.category?.trim() || 'Sem categoria'
      if (!groups[key]) groups[key] = []
      groups[key].push(habit)
    }
    return Object.entries(groups).sort(([a], [b]) => {
      if (a === 'Sem categoria') return 1
      if (b === 'Sem categoria') return -1
      return a.localeCompare(b)
    })
  }, [filteredHabits])

  const todayProgress = useMemo(() => {
    const doneSet = logsByDate[todayStr()] ?? new Set()
    const scheduled = habits.filter((h) => isScheduledToday(h))
    const done = scheduled.filter((h) => doneSet.has(h.id)).length
    return { done, total: scheduled.length }
  }, [habits, logsByDate])

  const recentDays = useMemo(() => {
    const days = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      days.push(d)
    }
    return days
  }, [])
  const todayBucket = pctBucket(todayProgress.done, todayProgress.total)

  function renderHabitRow(habit) {
    const doneSet = logsByDate[selectedDate] ?? new Set()
    const done = doneSet.has(habit.id)
    const isToday = selectedDate === todayStr()
    const scheduledToday = isScheduledOn(habit, new Date(selectedDate + 'T00:00:00'))
    const isEditing = editingId === habit.id

    if (isEditing) {
      return (
        <li key={habit.id} className="bg-white border border-slate-300 p-3 space-y-3">
          <input
            value={editForm.name}
            onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
            className="w-full border border-slate-300 px-3 py-2 text-sm"
          />
          <CategoryPicker value={editForm.category} onChange={(c) => setEditForm({ ...editForm, category: c })} />
          <HabitTypeToggle value={editForm.habit_type} onChange={(v) => setEditForm({ ...editForm, habit_type: v })} />
          <SchedulePicker f={editForm} setF={setEditForm} />
          {confirmDelete ? (
            <div className="border border-red-200 bg-red-50 p-3 space-y-2">
              <p className="text-xs text-red-700">
                Excluir "{habit.name}"? Todo o histórico de marcações dele também será apagado. Não dá para desfazer.
              </p>
              <div className="flex justify-end gap-2">
                <button onClick={() => setConfirmDelete(false)} className="text-xs text-slate-500 px-3 py-2 hover:text-slate-800">
                  Não
                </button>
                <button onClick={() => remove(habit.id)} className="bg-red-600 text-white px-4 py-2 text-xs font-medium hover:bg-red-700">
                  Sim, excluir
                </button>
              </div>
            </div>
          ) : (
          <div className="flex items-center gap-2">
            <button onClick={() => setConfirmDelete(true)} className="text-xs text-red-600 px-1 py-2 hover:text-red-800 mr-auto">
              Excluir hábito
            </button>
            <button onClick={() => setEditingId(null)} className="text-xs text-slate-500 px-3 py-2 hover:text-slate-800">
              Cancelar
            </button>
            <button
              onClick={() => saveEdit(habit.id)}
              className="bg-brand-600 text-white px-4 py-2 text-xs font-medium hover:bg-brand-700"
            >
              Salvar
            </button>
          </div>
          )}
        </li>
      )
    }

    return (
      <li
        key={habit.id}
        className={`flex items-center justify-between bg-white border border-slate-200 px-4 py-3 ${
          !scheduledToday ? 'opacity-50' : ''
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => scheduledToday && toggleForDate(habit, selectedDate)}
            disabled={!scheduledToday}
            className={`w-6 h-6 border flex items-center justify-center text-xs shrink-0 ${
              done
                ? habit.habit_type === 'avoid'
                  ? 'bg-red-500 border-red-500 text-white'
                  : 'bg-emerald-500 border-emerald-500 text-white'
                : 'border-slate-300 text-transparent hover:border-slate-400'
            } ${!scheduledToday ? 'cursor-not-allowed' : ''}`}
          >
            ✓
          </button>
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-800 truncate">
              {habit.habit_type === 'avoid' && (
                <span className="inline-block border border-red-600 text-red-600 text-[9px] font-semibold px-1 py-0.5 uppercase tracking-wide mr-1.5 align-middle">
                  Evitar
                </span>
              )}
              {habit.name}
            </p>
            <p className="text-xs text-slate-400">
              {daysLabel(habit)}
              {!scheduledToday ? (isToday ? ' · não é hoje' : ' · não programado nesse dia') : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {isFlexible(habit) ? (
            <span className="text-xs text-slate-500">
              {weeklyProgress[habit.id] ?? 0}/{habit.times_per_week}
            </span>
          ) : (
            <span className="text-xs text-slate-500">seq. {streaks[habit.id] ?? 0}d</span>
          )}
          <button onClick={() => startEdit(habit)} className="text-xs text-slate-400 hover:text-slate-800">
            editar
          </button>
        </div>
      </li>
    )
  }

  return (
    <div className="h-full overflow-y-auto safe-scroll py-5 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Hábitos</h1>
          <p className="text-sm text-slate-500">Pra construir e pra evitar, no mesmo lugar.</p>
        </div>
        <button
          onClick={() => setShowAddForm((v) => !v)}
          className={`flex items-center gap-1 px-3 py-2 text-sm font-medium ${
            showAddForm ? 'bg-slate-100 text-slate-600' : 'bg-brand-600 text-white hover:bg-brand-700'
          }`}
        >
          {showAddForm ? <X size={16} /> : <Plus size={16} />}
          {showAddForm ? 'Fechar' : 'Novo'}
        </button>
      </div>

      {todayBucket && (
        <div className={`flex items-center gap-2 border px-3 py-2 text-xs font-medium ${todayBucket.badge}`}>
          <span className={`w-2 h-2 ${todayBucket.dot}`} />
          {todayProgress.done}/{todayProgress.total} hábitos de hoje concluídos
        </div>
      )}

      <div className="space-y-2">
        <div className="flex gap-1.5 overflow-x-auto safe-scroll-x pb-1">
          {recentDays.map((d) => {
            const ds = localDateStr(d)
            const isSel = ds === selectedDate
            const isToday = ds === todayStr()
            return (
              <button
                key={ds}
                onClick={() => setSelectedDate(ds)}
                className={`flex flex-col items-center justify-center shrink-0 w-11 py-1.5 border text-xs ${
                  isSel
                    ? 'bg-brand-600 border-brand-600 text-white'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-400'
                }`}
              >
                <span className="text-[9px] uppercase tracking-wide opacity-80">{WEEKDAYS[d.getDay()].label}</span>
                <span className="text-sm font-bold">{d.getDate()}</span>
                {isToday && <span className={`text-[8px] ${isSel ? 'text-white/80' : 'text-brand-600'}`}>hoje</span>}
              </button>
            )
          })}
        </div>

        {selectedDate !== todayStr() && (
          <div className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-700">
            <span>
              Marcando hábitos de{' '}
              {new Date(selectedDate + 'T00:00:00').toLocaleDateString('pt-BR', {
                weekday: 'long',
                day: '2-digit',
                month: 'long',
              })}
            </span>
            <button onClick={() => setSelectedDate(todayStr())} className="font-semibold underline shrink-0">
              voltar pra hoje
            </button>
          </div>
        )}
      </div>

      {showAddForm && (
        <form onSubmit={addHabit} className="space-y-3 bg-white border border-slate-200 p-3">
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Nome (ex: Meditar 10min, Academia)"
            className="w-full border border-slate-300 px-3 py-2 text-sm"
            autoFocus
          />
          <CategoryPicker value={form.category} onChange={(c) => setForm({ ...form, category: c })} />
          <HabitTypeToggle value={form.habit_type} onChange={(v) => setForm({ ...form, habit_type: v })} />
          <SchedulePicker f={form} setF={setForm} />
          <button className="w-full bg-brand-600 text-white px-4 py-2 text-sm font-medium hover:bg-brand-700">
            Adicionar
          </button>
        </form>
      )}

      {categories.length > 2 && (
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      )}

      {loading ? (
        <p className="text-sm text-slate-400">Carregando...</p>
      ) : habits.length === 0 ? (
        <p className="text-sm text-slate-400">Nenhum hábito ainda. Toque em "Novo" acima.</p>
      ) : (
        <div className="space-y-5">
          {grouped.map(([category, items]) => (
            <div key={category} className="space-y-2">
              {categoryFilter === 'Todas' && (
                <p className="text-xs font-medium text-slate-400 uppercase tracking-wide">{category}</p>
              )}
              <ul className="space-y-2">{items.map(renderHabitRow)}</ul>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
