import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, CalendarDays, Check, ChevronDown, ChevronUp, Heart } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import { useHabits } from '../lib/useHabits'
import { consistency, isExpectedOn, isFlexible, weekCount, weekday } from '../lib/habits'
import { BLOCKS, periodAt } from '../lib/periodStyle'
import { daysLate, effectiveDueDate, localDateStr, todayStr } from '../lib/date'
import { MOODS, nextOccurrence } from '../lib/marriage'
import Evolution from './Dashboard'

function reminderToday(r, today) {
  const at = new Date(r.remind_at)
  const day = localDateStr(at)
  if (r.recurrence === 'daily' || day === today) return true
  if (r.recurrence === 'weekly') return weekday(day) === weekday(today)
  if (r.recurrence === 'monthly') return day.slice(8) === today.slice(8)
  return false
}

function Ring({ done, total }) {
  const c = 2 * Math.PI * 29
  return (
    <div className="relative w-17 h-17 shrink-0" role="img" aria-label={`${done} de ${total} hábitos cumpridos`}>
      <svg viewBox="0 0 68 68" className="w-full h-full -rotate-90" aria-hidden="true">
        <circle cx="34" cy="34" r="29" fill="none" strokeWidth="8" className="stroke-slate-100" />
        {done > 0 && (
          <circle
            cx="34"
            cy="34"
            r="29"
            fill="none"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${(done / total) * c} ${c}`}
            className="stroke-brand-600"
          />
        )}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-bold text-slate-900">
        {done}/{total}
      </span>
    </div>
  )
}

function CheckDot({ done }) {
  return (
    <span
      className={`w-11 h-11 rounded-full shrink-0 flex items-center justify-center ${
        done ? 'bg-feito text-white' : 'border-2 border-slate-900'
      }`}
    >
      {done && <Check size={22} strokeWidth={3} aria-hidden="true" />}
    </span>
  )
}

function HabitRow({ habit, marked, today, onToggle }) {
  const done = !!marked?.[today]
  const avoid = habit.habit_type === 'avoid'
  const { done: count, total } = consistency(habit, marked, today)
  const progress = isFlexible(habit)
    ? `${weekCount(marked, today)} de ${habit.times_per_week} na semana`
    : total
    ? `${count} de ${total} ${total === 1 ? 'dia' : 'dias'}`
    : 'começando hoje'

  return (
    <li>
      <button
        onClick={() => onToggle(habit, today)}
        aria-pressed={done}
        className="w-full bg-white rounded-2xl p-2.5 pl-3.5 flex items-center justify-between gap-3 text-left"
      >
        <span className="min-w-0">
          <span className="block font-semibold text-slate-900">{avoid ? `Evitar ${habit.name.toLowerCase()}` : habit.name}</span>
          <span className="block text-sm text-slate-500">
            {done && avoid ? 'Resisti hoje' : [habit.goal, progress].filter(Boolean).join(', ')}
          </span>
        </span>
        <CheckDot done={done} />
      </button>
    </li>
  )
}

function CoupleCard() {
  const [dates, setDates] = useState([])
  const [mood, setMood] = useState(undefined)
  const { user } = useAuth()
  const today = todayStr()

  async function load() {
    const [d, m] = await Promise.all([
      supabase.from('important_dates').select('*'),
      supabase.from('wife_moods').select('*').eq('mood_date', today),
    ])
    setDates(d.data ?? [])
    setMood(m.data?.[0]?.mood ?? null)
  }
  useEffect(() => {
    load()
  }, [])

  async function save(value) {
    const { error } = await supabase
      .from('wife_moods')
      .upsert({ user_id: user.id, mood_date: today, mood: value }, { onConflict: 'user_id,mood_date' })
    if (!error) setMood(value)
  }

  const next = dates.map((d) => ({ ...d, ...nextOccurrence(d) })).filter((d) => d.daysUntil >= 0).sort((a, b) => a.daysUntil - b.daysUntil)[0]

  return (
    <section className="bg-casal rounded-3xl p-3 space-y-3">
      <div className="flex items-center gap-2 px-1.5 pt-0.5">
        <Heart size={20} />
        <h2 className="font-display font-bold text-xl">Vocês dois</h2>
        <Link to="/casamento" className="ml-auto text-sm font-semibold underline underline-offset-2 py-1">
          abrir
        </Link>
      </div>
      {next && (
        <p className="px-1.5 text-slate-900">
          <span className="font-semibold">{next.title}</span>{' '}
          {next.daysUntil === 0 ? 'é hoje' : next.daysUntil === 1 ? 'é amanhã' : `em ${next.daysUntil} dias`}
        </p>
      )}
      <div className="bg-white rounded-2xl p-3 space-y-2">
        <p className="font-semibold text-slate-900">Como ela está hoje?</p>
        <div className="grid grid-cols-5 gap-1.5">
          {MOODS.map((m) => (
            <button
              key={m.value}
              onClick={() => save(m.value)}
              aria-pressed={mood === m.value}
              className={`min-h-11 px-0.5 text-[13px] leading-tight font-semibold ${
                mood === m.value ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-900 hover:bg-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}

export default function Today() {
  const { focus, doneByHabit, loading, error, toggle } = useHabits()
  const [reminders, setReminders] = useState([])
  const [tasks, setTasks] = useState([])
  const [events, setEvents] = useState([])
  const [showEvolution, setShowEvolution] = useState(false)
  const today = todayStr()
  const nowPeriod = periodAt(new Date())

  async function loadDay() {
    const [r, t, e] = await Promise.all([
      supabase.from('reminders').select('*').eq('active', true),
      supabase.from('tasks').select('*').lte('due_date', today).order('due_date', { ascending: true }),
      supabase.from('calendar_events').select('*').lte('start_date', today),
    ])
    setReminders((r.data ?? []).filter((x) => reminderToday(x, today)))
    setTasks((t.data ?? []).filter((x) => effectiveDueDate(x) === today))
    setEvents((e.data ?? []).filter((x) => (x.end_date || x.start_date) >= today))
  }
  useEffect(() => {
    loadDay()
  }, [])

  async function toggleTask(task) {
    await supabase.from('tasks').update({ done: !task.done }).eq('id', task.id)
    loadDay()
  }

  const expected = focus.filter((h) => isExpectedOn(h, today))
  const done = expected.filter((h) => doneByHabit[h.id]?.[today]).length

  const blocks = BLOCKS.map((b) => ({
    ...b,
    habits: expected.filter((h) => (h.period ?? null) === b.value),
    reminders: reminders.filter((r) => periodAt(new Date(r.remind_at)) === b.value),
    tasks: b.value === null ? tasks : [],
    events: b.value === null ? events : [],
  })).filter((b) => b.habits.length + b.reminders.length + b.tasks.length + b.events.length > 0)

  function blockStatus(b) {
    const pending =
      b.habits.filter((h) => !doneByHabit[h.id]?.[today]).length + b.tasks.filter((t) => !t.done).length
    if (b.value === nowPeriod) return pending ? `agora, ${pending} em aberto` : 'agora, tudo feito'
    if (!b.habits.length && !b.tasks.length) return ''
    return pending ? `${pending} em aberto` : 'tudo feito'
  }

  return (
    <div className="h-full overflow-y-auto safe-scroll py-5 space-y-3.5">
      <div className="flex items-center justify-between gap-3 px-1">
        <div>
          <p className="text-slate-500 first-letter:uppercase">
            {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-slate-900">Seu dia</h1>
        </div>
        {expected.length > 0 && <Ring done={done} total={expected.length} />}
      </div>

      {error && (
        <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {loading ? (
        <p className="px-1 text-slate-500">Carregando...</p>
      ) : (
        <>
          {blocks.length === 0 && (
            <p className="rounded-3xl bg-slate-50 p-5 text-slate-600">
              Nada para hoje. <Link to="/habitos" className="font-semibold text-brand-700 underline">Escolha um hábito</Link> para
              começar.
            </p>
          )}
          {blocks.map((b) => {
            const Icon = b.icon
            return (
              <section key={b.label} className={`${b.bg} rounded-3xl p-3 space-y-2`}>
                <div className="flex items-center gap-2 px-1.5 pt-0.5 pb-1">
                  <Icon size={22} />
                  <h2 className="font-display font-bold text-xl">{b.label}</h2>
                  <span className="ml-auto text-sm font-semibold">{blockStatus(b)}</span>
                </div>
                <ul className="space-y-2">
                  {b.habits.map((h) => (
                    <HabitRow
                      key={h.id}
                      habit={h}
                      marked={doneByHabit[h.id]}
                      today={today}
                      onToggle={toggle}
                    />
                  ))}
                  {b.tasks.map((t) => (
                    <li key={t.id}>
                      <button
                        onClick={() => toggleTask(t)}
                        aria-pressed={t.done}
                        className="w-full bg-white rounded-2xl p-2.5 pl-3.5 flex items-center justify-between gap-3 text-left"
                      >
                        <span className="min-w-0">
                          <span className={`block font-semibold ${t.done ? 'line-through text-slate-500' : 'text-slate-900'}`}>{t.title}</span>
                          <span className="block text-sm text-slate-500">
                            Tarefa{daysLate(t) > 0 ? `, de ${daysLate(t)} ${daysLate(t) === 1 ? 'dia' : 'dias'} atrás` : ''}
                          </span>
                        </span>
                        <CheckDot done={t.done} />
                      </button>
                    </li>
                  ))}
                  {b.events.map((e) => (
                    <li key={e.id} className="bg-white/60 rounded-2xl px-3.5 py-3 flex items-center gap-3">
                      <CalendarDays size={20} className="shrink-0" />
                      <span className="font-semibold min-w-0">{e.title}</span>
                    </li>
                  ))}
                  {b.reminders.map((r) => (
                    <li key={r.id} className="bg-white/60 rounded-2xl px-3.5 py-3 flex items-center gap-3">
                      <Bell size={20} className="shrink-0" />
                      <span className="font-semibold min-w-0">{r.title}</span>
                      <span className="ml-auto text-sm">
                        {new Date(r.remind_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}

          <CoupleCard />

          <button
            onClick={() => setShowEvolution((v) => !v)}
            aria-expanded={showEvolution}
            className="w-full min-h-12 rounded-2xl bg-slate-100 px-4 flex items-center justify-between font-semibold text-slate-900"
          >
            Minha evolução
            {showEvolution ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
          </button>
          {showEvolution && <Evolution />}
        </>
      )}
    </div>
  )
}
