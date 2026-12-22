import { useEffect, useState } from 'react'
import { Wallet } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { todayStr } from '../lib/date'
import { addDays, advice } from '../lib/finance'

const URL_FINANCAS = 'https://financas-da-casa-vb.netlify.app'

// O aviso mais importante do app Finanças da Casa. Sem aviso (ou sem acesso), não aparece.
export default function MoneyToday() {
  const [item, setItem] = useState(null)

  useEffect(() => {
    async function load() {
      const today = todayStr()
      const res = await Promise.all([
        supabase.from('fin_transactions').select('*').gte('occurred_at', addDays(today, -120)).order('occurred_at', { ascending: false }).limit(1000),
        supabase.from('fin_bills').select('*'),
        supabase.from('fin_debts').select('*'),
        supabase.from('fin_budgets').select('*'),
        supabase.from('fin_goals').select('*'),
        supabase.from('fin_settings').select('*').maybeSingle(),
      ])
      if (res.some((r) => r.error)) return
      const [txs, bills, debts, budgets, goals, settings] = res.map((r) => r.data)
      setItem(advice({ txs, bills, debts, budgets, goals, settings }, today).find((a) => a.level === 'urgente' || a.level === 'atencao') ?? null)
    }
    load()
  }, [])

  if (!item) return null
  return (
    <a href={URL_FINANCAS} className={`${item.level === 'urgente' ? 'bg-brand-600 text-white' : 'bg-manha text-slate-900'} rounded-3xl p-4 flex items-start gap-3`}>
      <Wallet size={22} className="shrink-0 mt-0.5" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block font-display font-bold text-lg leading-snug">{item.title}</span>
        <span className="block text-[15px] leading-relaxed">{item.text}</span>
      </span>
    </a>
  )
}
