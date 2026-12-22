import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayStr, localDateStr, effectiveDueDate, daysLate } from '../lib/date'
import { EVENT_CATEGORIES, categoryInfo } from '../lib/eventCategories'
import Reminders from '../components/Reminders'

const WEEKDAY_LABELS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']
const MONTH_LABELS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
]


function fmt(dateStr) {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

export default function CalendarPage() {
  const { user } = useAuth()
  const [monthCursor, setMonthCursor] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [selectedDate, setSelectedDate] = useState(todayStr())
  const [addMode, setAddMode] = useState('task') // 'task' | 'event'

  const [tasks, setTasks] = useState([])
  const [importantDates, setImportantDates] = useState([])
  const [events, setEvents] = useState([])
  const [podcasts, setPodcasts] = useState([])
  const [loading, setLoading] = useState(true)

  const [taskTitle, setTaskTitle] = useState('')
  const [taskNote, setTaskNote] = useState('')

  const [eventTitle, setEventTitle] = useState('')
  const [eventCategory, setEventCategory] = useState('encontro')
  const [eventEnd, setEventEnd] = useState('')
  const [eventNote, setEventNote] = useState('')

  async function load() {
    setLoading(true)
    const [{ data: taskData }, { data: dateData }, { data: eventData }, { data: podcastData }] = await Promise.all([
      supabase.from('tasks').select('*').order('due_date', { ascending: true }),
      supabase.from('important_dates').select('*'),
      supabase.from('calendar_events').select('*').order('start_date', { ascending: false }),
      supabase.from('watchlist_items').select('id, title, release_weekday').eq('category', 'podcast'),
    ])
    setTasks(taskData ?? [])
    setImportantDates(dateData ?? [])
    setEvents(eventData ?? [])
    setPodcasts(podcastData ?? [])
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  async function addTask(e) {
    e.preventDefault()
    if (!taskTitle.trim()) return
    await supabase.from('tasks').insert({
      user_id: user.id,
      title: taskTitle.trim(),
      due_date: selectedDate,
      note: taskNote.trim() || null,
    })
    setTaskTitle('')
    setTaskNote('')
    load()
  }

  async function toggleTask(task) {
    await supabase.from('tasks').update({ done: !task.done }).eq('id', task.id)
    load()
  }

  async function removeTask(id) {
    await supabase.from('tasks').delete().eq('id', id)
    load()
  }

  async function addEvent(e) {
    e.preventDefault()
    if (!eventTitle.trim()) return
    await supabase.from('calendar_events').insert({
      user_id: user.id,
      title: eventTitle.trim(),
      category: eventCategory,
      start_date: selectedDate,
      end_date: eventEnd || null,
      note: eventNote.trim() || null,
    })
    setEventTitle('')
    setEventEnd('')
    setEventNote('')
    setEventCategory('encontro')
    load()
  }

  async function removeEvent(id) {
    await supabase.from('calendar_events').delete().eq('id', id)
    load()
  }

  function importantDatesOn(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number)
    return importantDates.filter((imp) => {
      const [iy, im, id_] = imp.date.split('-').map(Number)
      if (imp.recurring) return im === m && id_ === d
      return iy === y && im === m && id_ === d
    })
  }

  function tasksOn(dateStr) {
    return tasks.filter((t) => effectiveDueDate(t) === dateStr)
  }

  function eventsOn(dateStr) {
    return events.filter((ev) => {
      const end = ev.end_date || ev.start_date
      return dateStr >= ev.start_date && dateStr <= end
    })
  }

  function podcastsOn(dateStr) {
    const weekday = new Date(dateStr + 'T00:00:00').getDay()
    return podcasts.filter((p) => p.release_weekday === weekday)
  }

  const grid = useMemo(() => {
    const firstOfMonth = monthCursor
    const gridStart = new Date(firstOfMonth)
    gridStart.setDate(gridStart.getDate() - gridStart.getDay())
    const cells = []
    const cursor = new Date(gridStart)
    for (let i = 0; i < 42; i++) {
      cells.push(new Date(cursor))
      cursor.setDate(cursor.getDate() + 1)
    }
    return cells
  }, [monthCursor])

  const upcomingTasks = useMemo(
    () =>
      tasks
        .filter((t) => !t.done)
        .sort((a, b) => (effectiveDueDate(a) || '9999').localeCompare(effectiveDueDate(b) || '9999'))
        .slice(0, 8),
    [tasks]
  )

  const selectedTasks = tasksOn(selectedDate)
  const selectedImportant = importantDatesOn(selectedDate)
  const selectedEvents = eventsOn(selectedDate)
  const selectedPodcasts = podcastsOn(selectedDate)

  return (
    <div className="h-full overflow-y-auto safe-scroll py-5 space-y-6">
      <div>
        <h1 className="font-display text-4xl font-extrabold tracking-tight text-slate-900">Calendário</h1>
        <p className="text-sm text-slate-500">Tarefas, eventos, datas importantes e intimidade, tudo num lugar só.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-slate-50 rounded-3xl p-4">
          <div className="flex items-center justify-between mb-3">
            <button
              onClick={() => setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1))}
              className="text-slate-500 hover:text-slate-800 px-2"
            >
              ‹
            </button>
            <p className="text-sm font-medium text-slate-800">
              {MONTH_LABELS[monthCursor.getMonth()]} {monthCursor.getFullYear()}
            </p>
            <button
              onClick={() => setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1))}
              className="text-slate-500 hover:text-slate-800 px-2"
            >
              ›
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[13px] text-slate-500 mb-1">
            {WEEKDAY_LABELS.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {grid.map((date) => {
              const dateStr = localDateStr(date)
              const inMonth = date.getMonth() === monthCursor.getMonth()
              const isToday = dateStr === todayStr()
              const isSelected = dateStr === selectedDate
              const dayTasks = tasksOn(dateStr)
              const dayImportant = importantDatesOn(dateStr)
              const dayEvents = eventsOn(dateStr)
              const dayPodcasts = podcastsOn(dateStr)
              const eventCategoriesToday = [...new Set(dayEvents.map((e) => e.category))]

              return (
                <button
                  key={dateStr}
                  onClick={() => setSelectedDate(dateStr)}
                  className={`aspect-square text-[13px] flex flex-col items-center justify-center gap-0.5 border ${
                    isSelected
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : isToday
                      ? 'border-brand-600 text-brand-600'
                      : inMonth
                      ? 'border-transparent text-slate-700 hover:bg-slate-50'
                      : 'border-transparent text-slate-300'
                  }`}
                >
                  <span>{date.getDate()}</span>
                  <span className="flex gap-0.5 flex-wrap justify-center max-w-[24px]">
                    {dayTasks.length > 0 && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-white' : dayTasks.some((t) => daysLate(t) > 0) ? 'bg-red-500' : 'bg-sky-500'
                        }`}
                      />
                    )}
                    {eventCategoriesToday.map((cat) => (
                      <span
                        key={cat}
                        className={`w-1.5 h-1.5 rounded-full ${isSelected ?'bg-white': categoryInfo(cat).dot}`}
                      />
                    ))}
                    {dayImportant.length > 0 && (
                      <span className={`w-1.5 h-1.5 rounded-full ${isSelected ?'bg-white':'bg-rose-500'}`} />
                    )}
                    {dayPodcasts.length > 0 && (
                      <span className={`w-1.5 h-1.5 rounded-full ${isSelected ?'bg-white':'bg-teal-500'}`} />
                    )}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap gap-3 mt-4 text-[13px] text-slate-500">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-500"/> Tarefa</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500"/> Tarefa atrasada</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500"/> Data importante</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-teal-500"/> Podcast</span>
            {EVENT_CATEGORIES.map((c) => (
              <span key={c.value} className="flex items-center gap-1">
                <span className={`w-2 h-2 rounded-full ${c.dot}`} /> {c.label}
              </span>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-slate-50 rounded-3xl p-4 space-y-3">
            <p className="text-sm font-medium text-slate-800">{fmt(selectedDate)}</p>

            {selectedImportant.length > 0 && (
              <ul className="space-y-1">
                {selectedImportant.map((imp) => (
                  <li key={imp.id} className="text-[13px] text-rose-600 bg-rose-50 px-2 py-1">
                    <span className="inline-block w-2 h-2 rounded-full bg-rose-500 mr-1.5 align-middle" />
                    {imp.title}
                  </li>
                ))}
              </ul>
            )}

            {selectedPodcasts.length > 0 && (
              <ul className="space-y-1">
                {selectedPodcasts.map((p) => (
                  <li key={p.id}>
                    <Link
                      to="/conteudo"
                      className="block text-[13px] text-teal-700 bg-teal-50 px-2 py-1 hover:bg-teal-100"
                    >
                      <span className="inline-block w-2 h-2 rounded-full bg-teal-500 mr-1.5 align-middle" />
                      {p.title} lança hoje
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {selectedEvents.length > 0 && (
              <ul className="space-y-1">
                {selectedEvents.map((ev) => {
                  const info = categoryInfo(ev.category)
                  return (
                    <li key={ev.id} className={`flex items-start justify-between gap-2 text-[13px] px-2 py-1.5 ${info.bg}`}>
                      <div className={info.text}>
                        <span>
                          <span className={`inline-block w-2 h-2 rounded-full ${info.dot} mr-1.5 align-middle`} />
                          {ev.title}
                        </span>
                        {ev.end_date && ev.end_date !== ev.start_date && (
                          <span className="block opacity-70">
                            {fmt(ev.start_date)} a {fmt(ev.end_date)}
                          </span>
                        )}
                        {ev.note && <span className="block opacity-70">{ev.note}</span>}
                      </div>
                      <button onClick={() => removeEvent(ev.id)} className="text-slate-500 hover:text-red-700">
                        ×
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}

            {selectedTasks.length > 0 && (
              <ul className="space-y-1">
                {selectedTasks.map((t) => {
                  const late = daysLate(t)
                  return (
                    <li
                      key={t.id}
                      className={`flex items-start justify-between gap-2 text-[13px] px-2 py-1.5 ${
                        late > 0 ? 'bg-red-50' : 'bg-sky-50'
                      }`}
                    >
                      <label className="flex items-start gap-2 flex-1">
                        <input type="checkbox" checked={t.done} onChange={() => toggleTask(t)} className="mt-0.5" />
                        <span className={t.done ? 'line-through text-slate-500' : late > 0 ? 'text-red-700' : 'text-sky-700'}>
                          {t.title}
                          {late > 0 && (
                            <span className="ml-1.5 inline-block px-1.5 py-0.5 bg-red-100 text-red-700 rounded-md text-[12px] font-medium align-middle">
                              atrasada {late}d
                            </span>
                          )}
                          {t.note && <span className="block text-slate-500">{t.note}</span>}
                        </span>
                      </label>
                      <button onClick={() => removeTask(t.id)} className="text-slate-500 hover:text-red-700">
                        ×
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}

            <div className="flex gap-1 text-[13px] pt-2 border-t border-slate-100">
              <button
                onClick={() => setAddMode('task')}
                className={`flex-1 py-1.5 border ${
                  addMode === 'task' ? 'bg-sky-500 text-white border-sky-500' : 'border-slate-300 text-slate-500'
                }`}
              >
                + Tarefa
              </button>
              <button
                onClick={() => setAddMode('event')}
                className={`flex-1 py-1.5 border ${
                  addMode === 'event' ? 'bg-violet-500 text-white border-violet-500' : 'border-slate-300 text-slate-500'
                }`}
              >
                + Evento
              </button>
            </div>

            {addMode === 'task' ? (
              <form onSubmit={addTask} className="space-y-2">
                <input
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Nova tarefa nesse dia"
                  className="w-full border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={taskNote}
                  onChange={(e) => setTaskNote(e.target.value)}
                  placeholder="Nota (opcional)"
                  className="w-full border border-slate-300 px-3 py-2 text-sm"
                />
                <button className="w-full bg-brand-600 text-white py-2 text-sm font-medium hover:bg-brand-700">
                  Adicionar tarefa
                </button>
              </form>
            ) : (
              <form onSubmit={addEvent} className="space-y-2">
                <input
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  placeholder="Nome do evento"
                  className="w-full border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="flex flex-wrap gap-1">
                  {EVENT_CATEGORIES.map((c) => (
                    <button
                      type="button"
                      key={c.value}
                      onClick={() => setEventCategory(c.value)}
                      className={`px-2.5 py-1 text-[13px] border ${
                        eventCategory === c.value
                          ? 'bg-brand-600 text-white border-brand-600'
                          : 'border-slate-300 text-slate-500'
                      }`}
                    >
                      <span className={`inline-block w-2 h-2 rounded-full ${c.dot} mr-1 align-middle`} />
                      {c.label}
                    </button>
                  ))}
                </div>
                <div>
                  <label className="text-[13px] text-slate-500">Termina em (opcional, pra férias/viagens)</label>
                  <input
                    type="date"
                    value={eventEnd}
                    onChange={(e) => setEventEnd(e.target.value)}
                    min={selectedDate}
                    className="w-full border border-slate-300 px-3 py-2 text-sm mt-1"
                  />
                </div>
                <textarea
                  value={eventNote}
                  onChange={(e) => setEventNote(e.target.value)}
                  placeholder="Anotação (opcional)"
                  rows={2}
                  className="w-full border border-slate-300 px-3 py-2 text-sm"
                />
                <button className="w-full bg-brand-600 text-white py-2 text-sm font-medium hover:bg-brand-700">
                  Adicionar evento
                </button>
              </form>
            )}
          </div>

          <div className="bg-slate-50 rounded-3xl p-4">
            <p className="font-display text-lg font-bold text-slate-900 mb-2">Próximas tarefas</p>
            {loading ? (
              <p className="text-[13px] text-slate-500">Carregando...</p>
            ) : upcomingTasks.length === 0 ? (
              <p className="text-[13px] text-slate-500">Nenhuma tarefa pendente.</p>
            ) : (
              <ul className="space-y-1">
                {upcomingTasks.map((t) => {
                  const late = daysLate(t)
                  return (
                    <li key={t.id} className="flex items-center justify-between text-[13px] text-slate-600">
                      <span>{t.title}</span>
                      <span className={late > 0 ? 'text-red-500 font-medium' : 'text-slate-500'}>
                        {late > 0 ? `atrasada ${late}d` : t.due_date ? fmt(t.due_date) : 'sem data'}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <Reminders />
        </div>
      </div>
    </div>
  )
}
