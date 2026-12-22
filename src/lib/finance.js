// Cópia de src/lib/finance.js do app Finanças da Casa. Mude lá e copie para cá.
// Motor das finanças: só contas e regras, sem tela nem banco.
// É usado pela página Finanças, pelo cartão em Hoje e pelo conector do Claude.

export const EXPENSE_CATEGORIES = [
  'Moradia', 'Contas da casa', 'Mercado', 'Educação', 'Transporte', 'Saúde', 'Academia e esporte',
  'Assinaturas', 'Restaurante e lanche', 'Lazer', 'Compras', 'Presentes', 'Impostos e taxas', 'Dívidas', 'Outros',
]
export const INCOME_CATEGORIES = ['Salário', 'Comissão', 'Renda extra', 'Outras entradas']
const ESSENTIAL = new Set(['Moradia', 'Contas da casa', 'Mercado', 'Educação', 'Transporte', 'Saúde', 'Impostos e taxas', 'Dívidas'])

// Acima disto ao mês, quitar a dívida vale mais que guardar além da reserva inicial.
export const EXPENSIVE_RATE = 2
// Regra prática de mercado, não lei: parcelas acima disto da renda apertam o mês.
export const DEBT_LIMIT = 0.3
export const RESERVE_MONTHS = 6

const num = (v) => Number(v) || 0
const cents = (v) => Math.round(v * 100) / 100
const sum = (list, f = (x) => x) => cents(list.reduce((s, x) => s + num(f(x)), 0))
const pad = (n) => String(n).padStart(2, '0')

export const brl = (v) => num(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const plainText = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// ---- datas (sempre AAAA-MM-DD, contas em UTC para não depender do fuso)
const toUTC = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))
export const addDays = (iso, n) => new Date(toUTC(iso) + n * 86400000).toISOString().slice(0, 10)
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 86400000)
export const monthOf = (iso) => iso.slice(0, 7) + '-01'
export const lastDay = (month) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()
export function addMonths(month, n) {
  const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1 + n, 1))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`
}
export const dayIn = (month, day) => month.slice(0, 8) + pad(Math.min(day, lastDay(month)))
export const fmtDay = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
export function monthLabel(month) {
  const s = new Date(toUTC(month)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  return s[0].toUpperCase() + s.slice(1)
}

// ---- contas (recurring_bills): cada mês é calculado, só o pagamento é gravado
const isCard = (bill) => bill?.kind === 'card'

function cardTxs(txs, bill) {
  return txs.filter((t) => t.card_bill_id === bill.id)
}

// Compras que caem na fatura do mês: do fechamento anterior até este.
export function cardCycle(bill, month) {
  const closing = bill.closing_day || Math.max(1, bill.due_day - 7)
  const sameMonth = closing < bill.due_day
  const end = dayIn(sameMonth ? month : addMonths(month, -1), closing)
  const start = addDays(dayIn(addMonths(monthOf(end), -1), closing), 1)
  return { start, end }
}

function cardPurchases(bill, month, txs) {
  const { start, end } = cardCycle(bill, month)
  return sum(cardTxs(txs, bill).filter((t) => t.occurred_at >= start && t.occurred_at <= end), (t) => t.amount)
}

export function occurrence(bill, month, data) {
  if (bill.archived || month < bill.start_month || (bill.end_month && month > bill.end_month)) return null
  if (bill.frequency === 'yearly' && month.slice(5, 7) !== bill.start_month.slice(5, 7)) return null
  const payment = data.txs.find((t) => t.bill_id === bill.id && t.bill_month === month) ?? null
  if (!payment && bill.amount == null && !isCard(bill)) return null
  if (!payment && bill.debt_id) {
    const debt = data.debts.find((d) => d.id === bill.debt_id)
    if (!debt || debtBalance(debt, data) <= 0) return null
  }
  const purchases = isCard(bill) ? cardPurchases(bill, month, data.txs) : 0
  const amount = payment ? num(payment.amount) : Math.max(num(bill.amount), purchases)
  // Cartão ainda sem média e sem compras fica só na lista do que falta completar.
  if (!payment && amount <= 0 && bill.amount == null) return null
  return { bill, month, due: dayIn(month, bill.due_day), amount, payment, purchases, type: bill.type }
}

export function monthBills(month, data) {
  return data.bills.map((b) => occurrence(b, month, data)).filter(Boolean).sort((a, b) => a.due.localeCompare(b.due))
}

// Em aberto entre dois dias, incluindo o que venceu e não foi pago.
export function openBills(from, to, data) {
  const list = []
  for (let m = monthOf(from); m <= to; m = addMonths(m, 1)) {
    list.push(...monthBills(m, data).filter((o) => !o.payment && o.amount > 0 && o.due >= from && o.due <= to))
  }
  return list
}

export function overdue(today, data) {
  return openBills(addMonths(monthOf(today), -3), addDays(today, -1), data)
}

// ---- dívidas: o saldo informado anda com os juros e os pagamentos feitos depois
export function debtBalance(debt, data) {
  const bill = data.bills.find((b) => b.debt_id === debt.id)
  let balance = num(debt.balance)
  if (!bill) return balance
  const paid = data.txs
    .filter((t) => t.bill_id === bill.id && t.created_at > debt.balance_set_at)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
  for (const t of paid) balance = Math.max(0, balance * (1 + num(debt.monthly_rate) / 100) - num(t.amount))
  return cents(balance)
}

export function openDebts(data) {
  return data.debts.map((d) => ({ ...d, now: debtBalance(d, data) })).filter((d) => d.now > 0)
}

// Paga o mínimo de todas e joga o extra (e as parcelas que vão sobrando) na de maior juro.
export function payoffPlan(debts, extra = 0) {
  const left = debts.map((d) => ({ name: d.name, rate: num(d.monthly_rate) / 100, pay: num(d.monthly_payment), b: num(d.now), end: null }))
    .sort((a, b) => b.rate - a.rate || a.b - b.b)
  const total = sum(left, (d) => d.pay) + num(extra)
  let interest = 0
  let months = 0
  while (left.some((d) => d.b > 0.005) && months < 600) {
    months++
    let cash = total
    for (const d of left) {
      if (d.b <= 0.005) continue
      const i = d.b * d.rate
      interest += i
      d.b += i
    }
    for (const d of left) {
      const p = Math.min(d.pay, d.b, cash)
      d.b -= p
      cash -= p
    }
    for (const d of left) {
      const p = Math.min(cash, d.b)
      d.b -= p
      cash -= p
      if (d.b <= 0.005 && d.end === null) d.end = months
    }
  }
  if (left.some((d) => d.b > 0.005)) return null
  return { months, interest: cents(interest), order: left.map(({ name, end }) => ({ name, end })) }
}

// ---- saldo e previsão
export function balanceToday(data, today) {
  const s = data.settings
  if (!s?.balance_set_at) return null
  const moves = data.txs.filter(
    (t) => !t.card_bill_id && t.occurred_at <= today &&
      (t.occurred_at > s.balance_date || (t.occurred_at === s.balance_date && t.created_at > s.balance_set_at))
  )
  return cents(num(s.balance) + sum(moves, (t) => (t.type === 'income' ? t.amount : -t.amount)))
}

// Gasto médio por dia fora das contas fixas e do cartão, nos últimos 30 dias.
export function dailySpending(data, today) {
  const from = addDays(today, -29)
  const list = data.txs.filter((t) => t.type === 'expense' && !t.bill_id && !t.card_bill_id && t.occurred_at >= from && t.occurred_at <= today)
  if (!list.length) return 0
  const first = list.reduce((m, t) => (t.occurred_at < m ? t.occurred_at : m), today)
  return cents(sum(list, (t) => t.amount) / Math.max(7, daysBetween(first, today) + 1))
}

export function forecast(data, today, days = 45) {
  let balance = balanceToday(data, today)
  if (balance === null) return null
  const daily = dailySpending(data, today)
  const byDay = {}
  // Atrasadas saem hoje; entradas atrasadas não são contadas como certas.
  for (const o of overdue(today, data)) if (o.type === 'expense') (byDay[today] ??= []).push(o)
  for (const o of openBills(today, addDays(today, days), data)) (byDay[o.due] ??= []).push(o)
  const points = []
  for (let i = 0; i <= days; i++) {
    const date = addDays(today, i)
    if (i > 0) balance -= daily
    for (const o of byDay[date] ?? []) balance += o.type === 'income' ? o.amount : -o.amount
    points.push({ date, balance: cents(balance), items: byDay[date] ?? [] })
  }
  const min = points.reduce((a, b) => (b.balance < a.balance ? b : a))
  return { points, min, daily, end: points[points.length - 1] }
}

// ---- mês
export function monthSummary(month, data) {
  const inMonth = data.txs.filter((t) => monthOf(t.occurred_at) === month)
  const income = sum(inMonth.filter((t) => t.type === 'income'), (t) => t.amount)
  const spent = sum(inMonth.filter((t) => t.type === 'expense' && !t.card_bill_id), (t) => t.amount)
  const open = monthBills(month, data).filter((o) => !o.payment)
  const toReceive = sum(open.filter((o) => o.type === 'income'), (o) => o.amount)
  const toPay = sum(open.filter((o) => o.type === 'expense'), (o) => o.amount)
  return { income, spent, toReceive, toPay, left: cents(income + toReceive - spent - toPay), byCategory: byCategory(month, data) }
}

// Por categoria, a compra no cartão conta no dia da compra. Da fatura paga só
// entra o que não foi detalhado, para nada ser contado duas vezes.
export function byCategory(month, data) {
  const out = {}
  const add = (c, v) => { if (v > 0) out[c] = cents((out[c] ?? 0) + v) }
  for (const t of data.txs) {
    if (t.type !== 'expense' || monthOf(t.occurred_at) !== month) continue
    const bill = t.bill_id && data.bills.find((b) => b.id === t.bill_id)
    if (isCard(bill)) add('Cartão sem detalhe', num(t.amount) - cardPurchases(bill, t.bill_month, data.txs))
    else add(t.category || 'Outros', num(t.amount))
  }
  return out
}

// O limite vale do mês em que foi definido em diante, até ser trocado.
export function budgetsFor(month, data) {
  const out = {}
  for (const b of [...data.budgets].sort((x, y) => x.month.localeCompare(y.month))) {
    if (b.month <= month) out[b.category] = num(b.amount)
  }
  for (const k of Object.keys(out)) if (!out[k]) delete out[k]
  return out
}

// Peso fixo de cada mês, com as anuais divididas por 12.
export function commitments(data, today) {
  const month = monthOf(today)
  const active = data.bills.filter((b) => !b.archived && b.amount != null && (!b.end_month || b.end_month >= month) &&
    (!b.debt_id || data.debts.some((d) => d.id === b.debt_id && debtBalance(d, data) > 0)))
  const monthly = (b) => num(b.amount) / (b.frequency === 'yearly' ? 12 : 1)
  const income = sum(active.filter((b) => b.type === 'income'), monthly)
  const expenses = active.filter((b) => b.type === 'expense')
  const installments = sum(expenses.filter((b) => b.debt_id || b.end_month), monthly)
  const perCategory = {}
  for (const b of expenses) if (!isCard(b)) perCategory[b.category || 'Outros'] = (perCategory[b.category || 'Outros'] ?? 0) + monthly(b)
  const limits = budgetsFor(month, data)
  let essential = 0
  for (const c of ESSENTIAL) essential += Math.max(perCategory[c] ?? 0, limits[c] ?? 0)
  return { income, fixed: sum(expenses, monthly), installments, essential: cents(essential) }
}

export const missingBills = (data) => data.bills.filter((b) => !b.archived && b.amount == null)
export const reserveOf = (data) => data.goals.find((g) => g.kind === 'reserve') ?? null

// ---- plano 2027: cada etapa se marca sozinha com o que está registrado
export function plan(data, today) {
  const c = commitments(data, today)
  const debts = openDebts(data)
  const expensive = debts.filter((d) => num(d.monthly_rate) >= EXPENSIVE_RATE)
  const unknown = debts.filter((d) => d.monthly_rate == null)
  const reserve = num(reserveOf(data)?.current_amount)
  const missing = missingBills(data).length
  const limits = Object.keys(budgetsFor(monthOf(today), data)).length
  const late = overdue(today, data).filter((o) => o.type === 'expense').length
  const starter = cents(c.essential / 2)
  const full = cents(c.essential * RESERVE_MONTHS)
  const hasBase = c.essential > 0
  const step = (label, done, tab) => ({ label, done, tab })
  const steps = [
    { title: 'Enxergar tudo', why: 'Sem os números na mesa, qualquer conselho é chute.', items: [
      step('Informar quanto tem na conta hoje', !!data.settings?.balance_set_at, 'guia'),
      step('Cadastrar as entradas da casa', c.income > 0, 'contas'),
      step(missing ? `Completar o valor das contas (faltam ${missing})` : 'Cadastrar as contas do mês', !missing && c.fixed > 0, 'contas'),
      step('Listar as dívidas com o juro de cada uma', data.settings?.no_debts || (data.debts.length > 0 && !unknown.length), 'plano'),
    ] },
    { title: 'Fazer o mês fechar', why: 'O mês precisa sobrar antes de quitar ou guardar.', items: [
      step('Nenhuma conta atrasada', hasBase && !late, 'contas'),
      step('Dar limite a pelo menos 3 categorias', limits >= 3, 'gastos'),
      step('Entradas maiores que as contas fixas', c.income > 0 && c.income > c.fixed, 'contas'),
    ] },
    { title: 'Montar um colchão', why: 'Ele evita que um imprevisto vire rotativo do cartão.', items: [
      step(hasBase ? `Guardar ${brl(starter)}, meio mês do essencial` : 'Guardar meio mês do essencial', hasBase && reserve >= starter, 'plano'),
    ] },
    { title: 'Quitar as dívidas caras', why: `Juro acima de ${EXPENSIVE_RATE}% ao mês custa mais do que uma aplicação conservadora costuma render.`, items: [
      step(expensive.length ? `Quitar ${expensive.map((d) => d.name).join(', ')}` : `Nenhuma dívida acima de ${EXPENSIVE_RATE}% ao mês`,
        !expensive.length && !unknown.length && (data.settings?.no_debts || data.debts.length > 0), 'plano'),
    ] },
    { title: 'Completar a reserva', why: `${RESERVE_MONTHS} meses do essencial, em lugar seguro e de saque rápido.`, items: [
      step(hasBase ? `Chegar a ${brl(full)}` : `Chegar a ${RESERVE_MONTHS} meses do essencial`, hasBase && reserve >= full, 'plano'),
    ] },
    { title: 'Investir e realizar metas', why: 'Com a base pronta, a sobra passa a trabalhar por vocês.', items: [
      step('Criar uma meta com valor e data', data.goals.some((g) => g.kind !== 'reserve' && g.target_date), 'plano'),
    ] },
  ].map((s) => ({ ...s, done: s.items.every((i) => i.done) }))
  const current = steps.findIndex((s) => !s.done)
  return { steps, current: current === -1 ? steps.length - 1 : current, starter, full, reserve, expensive }
}

// ---- o guia: olha tudo e devolve conselhos, do mais urgente ao elogio
const LEVELS = { urgente: 0, atencao: 1, dica: 2, boa: 3 }

export function advice(data, today) {
  const out = []
  const push = (level, id, title, text, tab, action) => out.push({ level, id, title, text, tab, action })
  const month = monthOf(today)
  const day = +today.slice(8, 10)
  const totalDays = lastDay(month)
  const c = commitments(data, today)
  const debts = openDebts(data)
  const p = plan(data, today)

  const late = overdue(today, data).filter((o) => o.type === 'expense')
  if (late.length) {
    push('urgente', 'late', late.length === 1 ? `${late[0].bill.name} está atrasada` : `${late.length} contas atrasadas`,
      `${late.map((o) => o.bill.name).slice(0, 3).join(', ')}: ${brl(sum(late, (o) => o.amount))} ao todo. Pague primeiro a que cobra mais juro ou corta serviço. Se já pagou, marque como paga.`, 'contas', 'Ver contas')
  }

  const f = forecast(data, today)
  if (f && f.min.balance < 0) {
    const cause = [...f.points].filter((x) => x.date <= f.min.date).flatMap((x) => x.items).filter((o) => o.type === 'expense').sort((a, b) => b.amount - a.amount)[0]
    const first = f.points.find((x) => x.balance < 0)
    push('urgente', 'negative', first.date === today ? 'O saldo não cobre o que já venceu' : `O dinheiro acaba em ${fmtDay(first.date)}`,
      `No pior dia, ${fmtDay(f.min.date)}, faltam ${brl(-f.min.balance)}.${cause ? ` O maior peso até lá é ${cause.bill.name}, de ${brl(cause.amount)}.` : ''} Tente mudar a data dela ou segurar compras agora.`, 'guia', 'Ver previsão')
  } else if (f && c.essential && f.min.balance < c.essential * 0.1) {
    push('atencao', 'tight', `Fica apertado em ${fmtDay(f.min.date)}`, `A previsão chega a ${brl(f.min.balance)} nesse dia. Evite compra nova à vista até lá.`, 'guia', 'Ver previsão')
  }

  const soon = openBills(today, addDays(today, 3), data).filter((o) => o.type === 'expense')
  if (soon.length) {
    push('atencao', 'soon', `${brl(sum(soon, (o) => o.amount))} vencem até ${fmtDay(addDays(today, 3))}`,
      soon.map((o) => `${o.bill.name} (${fmtDay(o.due)})`).join(', ') + '.', 'contas', 'Ver contas')
  }

  const unknown = debts.filter((d) => d.monthly_rate == null)
  if (unknown.length) push('atencao', 'rate', 'Falta o juro de uma dívida', `Descubra a taxa ao mês de ${unknown.map((d) => d.name).join(', ')}. Ela aparece no contrato, na fatura ou no app do banco. Sem isso não dá para saber qual quitar primeiro.`, 'plano', 'Informar juro')

  if (p.expensive.length) {
    const d = [...p.expensive].sort((a, b) => num(b.monthly_rate) - num(a.monthly_rate))[0]
    const cost = cents(d.now * num(d.monthly_rate) / 100)
    const trapped = num(d.monthly_payment) <= cost
    push(trapped ? 'urgente' : 'atencao', 'debt', trapped ? `${d.name} só cresce` : `Ataque primeiro: ${d.name}`,
      trapped
        ? `O juro é de cerca de ${brl(cost)} por mês e a parcela, de ${brl(d.monthly_payment)}, não cobre. Peça ao banco um parcelamento com juro menor e compare o custo total antes de aceitar.`
        : `Ela custa cerca de ${brl(cost)} de juro por mês (${num(d.monthly_rate).toLocaleString('pt-BR')}%). É onde cada real extra economiza mais.`, 'plano', 'Ver plano')
  }

  if (c.income && c.installments / c.income > DEBT_LIMIT) {
    push('atencao', 'load', `Parcelas levam ${Math.round((c.installments / c.income) * 100)}% da renda`, `A regra prática é ficar abaixo de ${DEBT_LIMIT * 100}%. Não assuma parcela nova até alguma terminar.`, 'contas', 'Ver contas')
  }
  if (c.income && c.fixed > c.income) {
    push('urgente', 'fixed', 'As contas fixas passam da renda', `São ${brl(c.fixed)} de contas para ${brl(c.income)} de entradas. Cortar cafezinho não resolve: é preciso reduzir uma conta grande, renegociar ou aumentar a entrada.`, 'contas', 'Ver contas')
  }

  const limits = budgetsFor(month, data)
  const spent = byCategory(month, data)
  const reserved = {}
  for (const o of monthBills(month, data)) if (!o.payment && o.type === 'expense' && !isCard(o.bill)) reserved[o.bill.category] = (reserved[o.bill.category] ?? 0) + o.amount
  for (const [cat, limit] of Object.entries(limits)) {
    const used = spent[cat] ?? 0
    const free = limit - used - (reserved[cat] ?? 0)
    if (used > limit) push('atencao', 'over-' + cat, `${cat} passou do limite`, `Foram ${brl(used)} de ${brl(limit)}. Compense em outra categoria ou reveja o limite, se ele era irreal.`, 'gastos', 'Ver gastos')
    else if (day < totalDays && day >= 5 && used / limit > day / totalDays + 0.15) {
      push('atencao', 'pace-' + cat, `${cat} está indo rápido`, `Já usou ${Math.round((used / limit) * 100)}% do limite e o mês está em ${Math.round((day / totalDays) * 100)}%. Para fechar, gaste até ${brl(Math.max(0, free) / (totalDays - day))} por dia.`, 'gastos', 'Ver gastos')
    }
  }

  // Compara o mês passado com a média dos anteriores, só com meses completos.
  const prev = byCategory(addMonths(month, -1), data)
  const older = [2, 3].map((n) => byCategory(addMonths(month, -n), data)).filter((m) => Object.keys(m).length)
  if (older.length) {
    const jump = Object.entries(prev)
      .map(([cat, v]) => ({ cat, v, avg: sum(older, (m) => m[cat] ?? 0) / older.length }))
      .filter((x) => x.avg > 0 && x.v > x.avg * 1.25 && x.v - x.avg > 50)
      .sort((a, b) => b.v - b.avg - (a.v - a.avg))[0]
    if (jump) push('dica', 'jump', `${jump.cat} subiu no mês passado`, `Foram ${brl(jump.v)}, contra média de ${brl(jump.avg)}. Foi pontual ou virou hábito?`, 'gastos', 'Ver gastos')
  }

  const missing = missingBills(data).length
  if (missing) push('dica', 'missing', `${missing} ${missing === 1 ? 'conta sem valor' : 'contas sem valor'}`, 'Complete com o valor e o dia. Enquanto isso, a previsão sai mais otimista do que a realidade.', 'contas', 'Completar')
  if (!data.settings?.balance_set_at) push('dica', 'balance', 'Diga quanto tem na conta', 'Com o saldo de hoje eu consigo prever os próximos 45 dias.', 'guia', null)
  if (!c.income) push('dica', 'income', 'Cadastre as entradas', 'Salário, comissão e o que mais entra na casa. Se vem da empresa, defina um valor fixo por mês e mantenha as contas separadas.', 'contas', 'Cadastrar')

  const last = data.txs.reduce((m, t) => (t.occurred_at <= today && t.occurred_at > m ? t.occurred_at : m), '')
  if (last && daysBetween(last, today) >= 3) push('dica', 'silent', `${daysBetween(last, today)} dias sem lançar nada`, 'Dois minutos agora evitam uma tarde inteira no fim do mês.', 'guia', null)

  const yearly = data.bills
    .filter((b) => b.frequency === 'yearly' && !b.archived && b.type === 'expense' && b.amount != null)
    .map((b) => {
      for (let i = 0; i <= 12; i++) {
        const o = occurrence(b, addMonths(month, i), data)
        if (o && !o.payment && o.due >= today) return { ...o, wait: i }
      }
      return null
    }).filter((o) => o && o.wait >= 1).sort((a, b) => a.wait - b.wait)
  if (yearly.length) {
    const y = yearly[0]
    push('dica', 'yearly', `${y.bill.name} chega em ${monthLabel(y.month).toLowerCase()}`, `Separe ${brl(y.amount / y.wait)} por mês até lá e os ${brl(y.amount)} não pegam vocês de surpresa.`, 'contas', 'Ver contas')
  }

  const s = monthSummary(month, data)
  if (f && f.min.balance > c.essential * 0.25 && s.left > 0 && !late.length) {
    const free = Math.min(s.left, f.min.balance - c.essential * 0.1)
    if (c.essential && p.reserve < p.starter) push('dica', 'next', `Dá para guardar até ${brl(free)}`, `Vai para o colchão: faltam ${brl(p.starter - p.reserve)} para a primeira meta.`, 'plano', 'Ver plano')
    else if (p.expensive.length) push('dica', 'next', `Dá para adiantar até ${brl(free)}`, 'Use em amortização da dívida de maior juro e peça para reduzir o prazo.', 'plano', 'Ver plano')
    else if (c.essential && p.reserve < p.full) push('dica', 'next', `Dá para guardar até ${brl(free)}`, `Reserva em ${brl(p.reserve)} de ${brl(p.full)}.`, 'plano', 'Ver plano')
  }

  const paid = monthBills(month, data).filter((o) => o.payment && o.type === 'expense').length
  if (paid && !late.length) push('boa', 'ontime', 'Contas em dia', `${paid} ${paid === 1 ? 'conta paga' : 'contas pagas'} neste mês e nada atrasado.`, 'contas', null)

  return out.sort((a, b) => LEVELS[a.level] - LEVELS[b.level])
}

// Resposta imediata a um lançamento novo (data já inclui o lançamento).
export function reactionTo(tx, data, today) {
  if (tx.type === 'income') {
    const s = monthSummary(monthOf(tx.occurred_at), data)
    return { level: 'boa', text: `Entrou ${brl(tx.amount)}. A sobra prevista do mês é ${brl(s.left)}.` }
  }
  const month = monthOf(tx.occurred_at)
  const cat = tx.category || 'Outros'
  const used = byCategory(month, data)[cat] ?? 0
  const limit = budgetsFor(month, data)[cat]
  const card = tx.card_bill_id && data.bills.find((b) => b.id === tx.card_bill_id)
  const tail = card ? ` Vai para a fatura ${card.name}.` : ''
  if (limit) {
    const left = cents(limit - used)
    const days = month === monthOf(today) ? lastDay(month) - +today.slice(8, 10) : 0
    if (left < 0) return { level: 'atencao', text: `${cat} passou ${brl(-left)} do limite.${tail}` }
    return { level: left / limit < 0.2 ? 'atencao' : 'boa', text: `Restam ${brl(left)} em ${cat}${days ? `, ${brl(left / days)} por dia` : ''}.${tail}` }
  }
  return { level: 'dica', text: `${cat} soma ${brl(used)} no mês. Que tal dar um limite a ela?${tail}` }
}

// ---- lançamento em uma frase: "mercado 230,50 nubank ontem"
const WORDS = {
  Mercado: 'mercado supermercado super feira acougue padaria hortifruti',
  Transporte: 'gasolina combustivel posto uber taxi onibus passagem estacionamento pedagio oficina mecanico',
  'Restaurante e lanche': 'restaurante lanche almoco janta jantar pizza ifood cafe hamburguer sorvete bar',
  Saúde: 'farmacia remedio medico dentista exame consulta',
  'Contas da casa': 'luz agua gas internet limpeza celular',
  Moradia: 'aluguel condominio',
  Educação: 'escola material curso livro faculdade',
  'Academia e esporte': 'academia padel corrida suplemento patinacao',
  Assinaturas: 'netflix spotify assinatura streaming',
  Lazer: 'cinema viagem passeio show hotel',
  Compras: 'roupa sapato tenis loja shopee amazon',
  Presentes: 'presente',
}
const INCOME_WORDS = /\b(recebi|recebemos|entrou|salario|comissao|vendi|prolabore|pro-labore)\b/

export function parseQuick(text, data, today) {
  const raw = plainText(text)
  // "dia 5" não pode ser lido como valor
  const dayMatch = raw.match(/\bdia (\d{1,2})\b/)
  const rest = raw.replace(/\bdia \d{1,2}\b/, ' ')
  const m = rest.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d])/)
  if (!m) return null
  const amount = num(/^\d{1,3}(\.\d{3})+/.test(m[1]) ? m[1].replace(/\./g, '').replace(',', '.') : m[1].replace(',', '.'))
  if (!(amount > 0)) return null
  let occurred_at = today
  if (/\banteontem\b/.test(raw)) occurred_at = addDays(today, -2)
  else if (/\bontem\b/.test(raw)) occurred_at = addDays(today, -1)
  else if (dayMatch && +dayMatch[1] >= 1) {
    occurred_at = dayIn(monthOf(today), +dayMatch[1])
    if (occurred_at > today) occurred_at = dayIn(addMonths(monthOf(today), -1), +dayMatch[1])
  }
  const type = INCOME_WORDS.test(raw) ? 'income' : 'expense'
  const tokens = rest.split(/[^a-z-]+/)
  const cards = type === 'expense' ? data.bills.filter((b) => isCard(b) && !b.archived) : []
  // Com um cartão só, basta dizer "cartão" ou "crédito".
  const card = cards.find((b) => tokens.includes(plainText(b.name).replace(/^cartao /, '').split(' ')[0])) ??
    (cards.length === 1 && /\b(cartao|credito)\b/.test(rest) ? cards[0] : null)
  let category = type === 'income' ? 'Outras entradas' : 'Outros'
  if (type === 'income') {
    if (/salario|labore/.test(raw)) category = 'Salário'
    else if (/comissao|vendi/.test(raw)) category = 'Comissão'
  } else {
    // Primeiro o que a pessoa já usou para a mesma descrição, depois o dicionário.
    const hit = Object.entries(WORDS).find(([, w]) => tokens.some((t) => t.length > 2 && w.split(' ').includes(t)))
    if (hit) category = hit[0]
  }
  let description = text.replace(new RegExp('(r\\$\\s*)?' + m[1].replace(/[.]/g, '\\.'), 'i'), ' ').replace(/\b(anteontem|ontem|hoje|dia \d{1,2}|reais|gastei|paguei|recebi)\b/gi, ' ')
  if (card) description = description.replace(/\b(no |na )?(cart[aã]o( de cr[eé]dito)?|cr[eé]dito)(?![\wà-ú])/i, ' ').replace(new RegExp('\\b(no |na )?(cart[aã]o )?' + card.name.split(' ')[0] + '\\b', 'i'), ' ')
  description = description.replace(/\s+/g, ' ').trim().replace(/^(no|na|em|de|com)\s+/i, '').replace(/\s+(no|na|em|de|com)$/i, '')
  if (type === 'expense') {
    const before = description && [...data.txs].reverse().find((t) => t.type === 'expense' && !t.bill_id && t.category && plainText(t.description) === plainText(description))
    if (before) category = before.category
  }
  return { type, amount, category, occurred_at, description: description ? description[0].toUpperCase() + description.slice(1) : '', card_bill_id: card?.id ?? null }
}
