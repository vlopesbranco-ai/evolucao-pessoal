import { Coffee, Moon, Sun, Sunrise } from 'lucide-react'
import { PERIODS } from './habits'

// Cada bloco do dia tem a sua cor, a mesma em Hoje e em Hábitos.
const LOOK = {
  manha: { bg: 'bg-manha', icon: Sunrise },
  tarde: { bg: 'bg-tarde', icon: Sun },
  noite: { bg: 'bg-noite', icon: Moon },
}

export const BLOCKS = [
  ...PERIODS.map((p) => ({ ...p, ...LOOK[p.value] })),
  { value: null, label: 'Qualquer hora', bg: 'bg-livre', icon: Coffee },
]

export const blockOf = (habit) => BLOCKS.find((b) => b.value === (habit.period ?? null))

export function periodAt(date) {
  const h = date.getHours()
  return h < 12 ? 'manha' : h < 18 ? 'tarde' : 'noite'
}
