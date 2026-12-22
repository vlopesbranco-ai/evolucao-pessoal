import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayStr } from './date'
import { FOCUS_LIMIT, WEEKS_BACK, addDays, groupLogs, isPaused } from './habits'

// Hábitos e respostas recentes, com as gravações usadas em Hoje e em Hábitos.
export function useHabits() {
  const { user } = useAuth()
  const [habits, setHabits] = useState([])
  const [doneByHabit, setDoneByHabit] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [h, l] = await Promise.all([
      supabase.from('habits').select('*').eq('archived', false).order('created_at', { ascending: true }),
      supabase.from('habit_logs').select('habit_id, log_date').gte('log_date', addDays(todayStr(), -7 * (WEEKS_BACK + 1))),
    ])
    if (h.error || l.error) {
      setError('Não consegui carregar os hábitos. Confira a conexão e abra a tela de novo.')
    } else {
      setHabits(h.data)
      setDoneByHabit(groupLogs(l.data))
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
    // Recarrega na virada do dia
    let timeoutId
    function scheduleReload() {
      const now = new Date()
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5)
      timeoutId = setTimeout(() => {
        load()
        scheduleReload()
      }, next - now)
    }
    scheduleReload()
    return () => clearTimeout(timeoutId)
  }, [load])

  // Grava, avisa se falhar e recarrega. Devolve true quando deu certo.
  const write = useCallback(
    async (query) => {
      const { error: failed } = await query
      setError(failed ? 'Não foi salvo. Tente de novo.' : '')
      await load()
      return !failed
    },
    [load]
  )

  // Um toque marca, outro desfaz.
  const toggle = useCallback(
    (habit, date) =>
      write(
        doneByHabit[habit.id]?.[date]
          ? supabase.from('habit_logs').delete().eq('habit_id', habit.id).eq('log_date', date)
          : supabase
              .from('habit_logs')
              .upsert({ habit_id: habit.id, user_id: user.id, log_date: date }, { onConflict: 'habit_id,log_date' })
      ),
    [write, doneByHabit, user]
  )

  const focus = useMemo(() => habits.filter((h) => !isPaused(h)), [habits])
  const paused = useMemo(() => habits.filter(isPaused), [habits])

  return { user, focus, paused, focusFull: focus.length >= FOCUS_LIMIT, doneByHabit, loading, error, write, toggle }
}
