export const MOODS = [
  { value: 1, color: 'bg-red-500', label: 'Muito mal' },
  { value: 2, color: 'bg-orange-500', label: 'Mal' },
  { value: 3, color: 'bg-slate-400', label: 'Neutra' },
  { value: 4, color: 'bg-lime-500', label: 'Bem' },
  { value: 5, color: 'bg-emerald-600', label: 'Ótima' },
]

// Próxima vez de uma data importante (todo ano, se ela se repete)
export function nextOccurrence(d) {
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  const next = new Date(d.date + 'T00:00:00')
  if (d.recurring) {
    next.setFullYear(now.getFullYear())
    if (next < now) next.setFullYear(now.getFullYear() + 1)
  }
  return { next, daysUntil: Math.round((next - now) / 86400000) }
}
