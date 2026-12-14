// Conector do Evolução Pessoal para o Claude (servidor MCP remoto, "Streamable HTTP" sem estado).
// Login: OAuth 2.1 com PKCE. A pessoa entra com o mesmo e-mail e senha do app (Supabase Auth).
// Os tokens entregues ao Claude são os próprios tokens do Supabase da pessoa, então cada
// consulta passa pelas regras de acesso (RLS) do banco: o Claude só vê os dados dela.
// Clientes registrados e códigos de login (5 min) ficam no KV "MCP".
//   /.well-known/oauth-protected-resource   /.well-known/oauth-authorization-server
//   /oauth/register  /oauth/authorize  /oauth/token   /mcp
//
// Áreas expostas: tarefas, hábitos, lembretes, agenda, datas importantes e finanças.
// A área do casamento (ciclo, humor, intimidade, notas) fica de fora de propósito.

const enc = new TextEncoder()
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const aleatorio = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)))
const agora = () => Math.floor(Date.now() / 1000)

const J = (obj, status, extra) =>
  new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }, extra || {}),
  })
const escH = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

// ── Supabase ──
async function supaAuth(env, grant, body) {
  const r = await fetch(env.SUPABASE_URL + '/auth/v1/token?grant_type=' + grant, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return r.ok ? r.json() : null
}

async function usuarioDoToken(env, tok) {
  if (!tok) return null
  const r = await fetch(env.SUPABASE_URL + '/auth/v1/user', { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + tok } })
  if (!r.ok) return null
  const u = await r.json()
  return { id: u.id, email: u.email, tok }
}

// REST com o token da própria pessoa (RLS aplica)
function db(env, user) {
  const base = env.SUPABASE_URL + '/rest/v1/'
  async function req(method, path, body, prefer) {
    const h = { apikey: env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + user.tok, 'Content-Type': 'application/json' }
    if (prefer) h.Prefer = prefer
    const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
    if (!r.ok) throw new Error('Banco ' + method + ' ' + path.split('?')[0] + ': ' + r.status + ' ' + (await r.text()).slice(0, 200))
    const t = await r.text()
    return t ? JSON.parse(t) : null
  }
  return {
    get: (path) => req('GET', path),
    insert: (table, row) => req('POST', table, row, 'return=representation'),
    patch: (path, body) => req('PATCH', path, body, 'return=representation'),
    del: (path) => req('DELETE', path, undefined, 'return=representation'),
  }
}

// ── OAuth ──
function metadados(base) {
  return {
    issuer: base,
    authorization_endpoint: base + '/oauth/authorize',
    token_endpoint: base + '/oauth/token',
    registration_endpoint: base + '/oauth/register',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['evolucao'],
  }
}

async function registrar(env, request) {
  const b = await request.json().catch(() => ({}))
  const uris = (b.redirect_uris || []).filter((u) => /^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)/.test(u))
  if (!uris.length) return J({ error: 'invalid_redirect_uri' }, 400)
  const client_id = 'c_' + aleatorio(18)
  await env.MCP.put('client:' + client_id, JSON.stringify({ r: uris, n: String(b.client_name || '').slice(0, 60) }))
  return J(
    {
      client_id,
      client_id_issued_at: agora(),
      redirect_uris: uris,
      client_name: b.client_name || 'Claude',
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
    201,
  )
}

function paginaLogin(p, erro) {
  const ocultos = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'scope', 'resource']
    .map((k) => '<input type="hidden" name="' + k + '" value="' + escH(p[k] || '') + '">')
    .join('')
  return new Response(
    '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="only light"><title>Evolução Pessoal · Conectar ao Claude</title>' +
      '<style>:root{color-scheme:only light}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f8fafc;color:#1e293b;display:flex;min-height:100vh;align-items:center;justify-content:center}' +
      '.c{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;max-width:380px;width:92%;box-shadow:0 8px 30px rgba(15,23,42,.06)}' +
      'h1{font-size:1.3rem;margin:0 0 6px}p{color:#475569;margin:0 0 18px;line-height:1.5}label{display:block;font-weight:600;margin:12px 0 6px;font-size:.9rem}' +
      'input[type=email],input[type=password]{width:100%;box-sizing:border-box;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font-size:1rem;background:#fff;color:#1e293b}' +
      'button{margin-top:18px;width:100%;padding:13px;border:0;border-radius:10px;background:#4f46e5;color:#fff;font-weight:700;font-size:1rem;cursor:pointer}' +
      '.e{background:#fee2e2;color:#991b1b;border-radius:10px;padding:10px 12px;margin-bottom:8px}.b{width:42px;height:42px;border-radius:10px;background:#eef2ff;color:#4f46e5;font-weight:800;display:flex;align-items:center;justify-content:center;margin-bottom:12px;font-size:1.2rem}</style></head>' +
      '<body><form class="c" method="post" action="/oauth/authorize"><div class="b">↗</div><h1>Conectar o Claude ao Evolução Pessoal</h1>' +
      '<p>Entre com o mesmo e-mail e senha do app. O Claude vai poder ver e registrar tarefas, hábitos, lembretes, agenda e finanças. A área do casamento não é compartilhada.</p>' +
      (erro ? '<div class="e">' + escH(erro) + '</div>' : '') +
      ocultos +
      '<label>E-mail</label><input type="email" name="email" required autocomplete="username" value="' + escH(p.email || '') + '">' +
      '<label>Senha</label><input type="password" name="senha" required autocomplete="current-password">' +
      '<button type="submit">Entrar e conectar</button>' +
      '<p style="margin:14px 0 0;font-size:.85rem;text-align:center"><a href="/login" target="_blank" style="color:#4f46e5">Esqueci minha senha</a> (abre o app; depois volte aqui)</p></form></body></html>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' } },
  )
}

async function validarCliente(env, p) {
  const c = p.client_id && (await env.MCP.get('client:' + p.client_id, 'json'))
  if (!c) return 'Aplicativo não reconhecido. Remova e adicione o conector de novo no Claude.'
  if (!c.r.includes(p.redirect_uri)) return 'Endereço de retorno inválido.'
  if (!p.code_challenge || (p.code_challenge_method || 'S256') !== 'S256') return 'Pedido de login inválido (PKCE).'
  return null
}

async function autorizar(env, request) {
  const url = new URL(request.url)
  if (request.method === 'GET') {
    const p = Object.fromEntries(url.searchParams)
    const erro = await validarCliente(env, p)
    if (erro) return new Response(erro, { status: 400 })
    return paginaLogin(p)
  }
  const f = Object.fromEntries(await request.formData())
  const erro = await validarCliente(env, f)
  if (erro) return new Response(erro, { status: 400 })
  const s = await supaAuth(env, 'password', { email: f.email, password: f.senha })
  if (!s) return paginaLogin(f, 'E-mail ou senha incorretos.')
  const code = aleatorio(32)
  await env.MCP.put(
    'code:' + code,
    JSON.stringify({ at: s.access_token, rt: s.refresh_token, ex: s.expires_in, cc: f.code_challenge, ru: f.redirect_uri, ci: f.client_id }),
    { expirationTtl: 300 },
  )
  const volta = new URL(f.redirect_uri)
  volta.searchParams.set('code', code)
  if (f.state) volta.searchParams.set('state', f.state)
  return Response.redirect(volta.toString(), 302)
}

const resposta = (at, rt, ex) => ({ access_token: at, refresh_token: rt, token_type: 'Bearer', expires_in: ex || 3600, scope: 'evolucao' })

async function token(env, request) {
  const tipo = request.headers.get('Content-Type') || ''
  const f = tipo.includes('json') ? await request.json() : Object.fromEntries(await request.formData())
  if (f.grant_type === 'authorization_code') {
    const chave = 'code:' + (f.code || '')
    const k = f.code && (await env.MCP.get(chave, 'json'))
    if (!k) return J({ error: 'invalid_grant' }, 400)
    await env.MCP.delete(chave) // uso único
    if (k.ru !== f.redirect_uri || (f.client_id && f.client_id !== k.ci)) return J({ error: 'invalid_grant' }, 400)
    const ver = b64u(await crypto.subtle.digest('SHA-256', enc.encode(f.code_verifier || '')))
    if (ver !== k.cc) return J({ error: 'invalid_grant', error_description: 'PKCE' }, 400)
    return J(resposta(k.at, k.rt, k.ex))
  }
  if (f.grant_type === 'refresh_token') {
    const s = f.refresh_token && (await supaAuth(env, 'refresh_token', { refresh_token: f.refresh_token }))
    if (!s) return J({ error: 'invalid_grant' }, 400)
    return J(resposta(s.access_token, s.refresh_token, s.expires_in))
  }
  return J({ error: 'unsupported_grant_type' }, 400)
}

// ── Datas (fuso de Brasília, sem horário de verão) ──
const TZ_MS = 3 * 3600000
const hoje = () => new Date(Date.now() - TZ_MS).toISOString().slice(0, 10)
const addDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const diaSemana = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay() // 0 = domingo, igual ao app
const diasEntre = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000)
const dBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '')
const hBR = (ts) => {
  const d = new Date(Date.parse(ts) - TZ_MS).toISOString()
  return dBR(d.slice(0, 10)) + ' ' + d.slice(11, 16)
}
const brl = (v) => 'R$ ' + (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const semAc = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const ehData = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '')
const inicioSemana = (iso) => addDias(iso, -diaSemana(iso))
// Eventos que ainda não terminaram (eventos de um dia só têm end_date vazio)
const futuros = (h) => 'or=(end_date.gte.' + h + ',and(end_date.is.null,start_date.gte.' + h + '))'

function programadoEm(h, iso) {
  if (h.times_per_week) return true
  if (!h.days_of_week || !h.days_of_week.length) return true
  return h.days_of_week.includes(diaSemana(iso))
}
const agendaHabito = (h) =>
  h.times_per_week ? h.times_per_week + 'x/semana' : !h.days_of_week || !h.days_of_week.length ? 'todo dia' : h.days_of_week.map((d) => SEMANA[d]).join(' ')

// Escolhe 1 registro pelo id ou por parte do nome
function escolher(lista, busca, campo, rotulo) {
  const exato = lista.find((x) => x.id === busca)
  if (exato) return { item: exato }
  const b = semAc(busca)
  if (!b) return { erro: 'Informe ' + rotulo + '.' }
  const igual = lista.filter((x) => semAc(x[campo]) === b)
  if (igual.length === 1) return { item: igual[0] }
  const achados = lista.filter((x) => semAc(x[campo]).includes(b))
  if (achados.length === 1) return { item: achados[0] }
  if (!achados.length) return { erro: 'Não encontrei ' + rotulo + ' "' + busca + '".' }
  return { erro: 'Mais de um resultado para "' + busca + '": ' + achados.slice(0, 8).map((x) => x[campo]).join('; ') + '. Diga qual.' }
}

// Próxima ocorrência de uma data importante (anual se recorrente)
function proximaData(d, h) {
  if (!d.recurring) return d.date
  let ano = Number(h.slice(0, 4))
  let iso = ano + d.date.slice(4)
  if (iso < h) iso = ano + 1 + d.date.slice(4)
  return iso
}

// ── Ferramentas ──
const LEITURA = { readOnlyHint: true }
const ESCRITA = { readOnlyHint: false, destructiveHint: false }

const FERRAMENTAS = [
  {
    name: 'resumo_do_dia',
    title: 'Resumo do dia',
    description:
      'Resumo do dia no Evolução Pessoal: tarefas atrasadas e de hoje, hábitos programados para hoje (feitos e pendentes), lembretes de hoje, eventos da agenda e datas importantes dos próximos dias. Use quando perguntarem o que fazer hoje, as pendências ou como está o dia.',
    inputSchema: { type: 'object', properties: { dias: { type: 'integer', description: 'Quantos dias à frente mostrar na agenda (padrão 7)', minimum: 1, maximum: 60 } } },
    annotations: LEITURA,
  },
  {
    name: 'listar_tarefas',
    title: 'Listar tarefas',
    description: 'Lista as tarefas pendentes (com data e dias de atraso) e, se pedido, as concluídas recentemente.',
    inputSchema: { type: 'object', properties: { incluir_concluidas: { type: 'boolean', description: 'Mostrar também as concluídas nos últimos 14 dias' } } },
    annotations: LEITURA,
  },
  {
    name: 'criar_tarefa',
    title: 'Criar tarefa',
    description: 'Cria uma tarefa. Sem data, ela vale para hoje. Tarefas não concluídas passam para o dia seguinte sozinhas. Confirme com a pessoa antes de criar.',
    inputSchema: {
      type: 'object',
      properties: { titulo: { type: 'string' }, data: { type: 'string', description: 'AAAA-MM-DD (padrão: hoje)' }, nota: { type: 'string' } },
      required: ['titulo'],
    },
    annotations: ESCRITA,
  },
  {
    name: 'concluir_tarefa',
    title: 'Concluir tarefa',
    description: 'Marca uma tarefa pendente como concluída, pelo id ou por parte do título.',
    inputSchema: { type: 'object', properties: { tarefa: { type: 'string', description: 'Id ou parte do título' } }, required: ['tarefa'] },
    annotations: ESCRITA,
  },
  {
    name: 'habitos',
    title: 'Hábitos e progresso',
    description:
      'Lista os hábitos ativos com a programação, o que foi marcado nos últimos dias, a sequência atual e o progresso da semana. Hábitos do tipo "evitar" são marcados quando a pessoa fez o que queria evitar.',
    inputSchema: { type: 'object', properties: { dias: { type: 'integer', description: 'Quantos dias de histórico (padrão 7)', minimum: 1, maximum: 30 } } },
    annotations: LEITURA,
  },
  {
    name: 'marcar_habito',
    title: 'Marcar hábito',
    description:
      'Marca (ou desmarca) um hábito em um dia, pelo nome. Em hábitos de construir, marcar significa que fez. Em hábitos de "evitar", marcar significa que cedeu (fez o que queria evitar), então confirme com a pessoa antes. Confirme antes de gravar.',
    inputSchema: {
      type: 'object',
      properties: {
        habito: { type: 'string', description: 'Nome ou parte do nome do hábito' },
        data: { type: 'string', description: 'AAAA-MM-DD (padrão: hoje)' },
        desmarcar: { type: 'boolean', description: 'true para remover a marcação' },
      },
      required: ['habito'],
    },
    annotations: ESCRITA,
  },
  {
    name: 'agenda',
    title: 'Agenda e datas importantes',
    description: 'Eventos da agenda (férias, viagens, encontros, festas, aniversários, filha) e datas importantes nos próximos dias.',
    inputSchema: { type: 'object', properties: { dias: { type: 'integer', description: 'Quantos dias à frente (padrão 30)', minimum: 1, maximum: 366 } } },
    annotations: LEITURA,
  },
  {
    name: 'criar_evento',
    title: 'Criar evento na agenda',
    description: 'Cria um evento na agenda do app. Confirme com a pessoa antes de criar.',
    inputSchema: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        inicio: { type: 'string', description: 'AAAA-MM-DD' },
        fim: { type: 'string', description: 'AAAA-MM-DD (opcional; padrão: igual ao início)' },
        categoria: { type: 'string', enum: ['ferias', 'viagem', 'encontro', 'festa', 'aniversario', 'filha', 'outro'] },
        nota: { type: 'string' },
      },
      required: ['titulo', 'inicio'],
    },
    annotations: ESCRITA,
  },
  {
    name: 'lembretes',
    title: 'Lembretes',
    description: 'Lista os lembretes ativos com horário e repetição (os lembretes chegam como notificação no celular).',
    inputSchema: { type: 'object', properties: {} },
    annotations: LEITURA,
  },
  {
    name: 'criar_lembrete',
    title: 'Criar lembrete',
    description: 'Cria um lembrete com notificação no celular. Confirme com a pessoa antes de criar.',
    inputSchema: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        data: { type: 'string', description: 'AAAA-MM-DD' },
        hora: { type: 'string', description: 'HH:MM, horário de Brasília' },
        repetir: { type: 'string', enum: ['none', 'daily', 'weekly', 'monthly'], description: 'Padrão: none' },
      },
      required: ['titulo', 'data', 'hora'],
    },
    annotations: ESCRITA,
  },
  {
    name: 'resumo_financeiro',
    title: 'Resumo financeiro do mês',
    description: 'Receitas, despesas e saldo do mês, despesas por categoria comparadas ao orçamento, maiores lançamentos e progresso das metas financeiras.',
    inputSchema: { type: 'object', properties: { mes: { type: 'string', description: 'AAAA-MM (padrão: mês atual)' } } },
    annotations: LEITURA,
  },
  {
    name: 'lancar_transacao',
    title: 'Lançar receita ou despesa',
    description: 'Registra uma receita ou despesa pessoal. Confirme valor, categoria e data com a pessoa antes de gravar.',
    inputSchema: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['despesa', 'receita'] },
        valor: { type: 'number', description: 'Valor em reais, positivo' },
        categoria: { type: 'string', description: 'Ex.: Alimentação, Moradia, Transporte, Saúde, Lazer, Salário' },
        descricao: { type: 'string' },
        conta: { type: 'string', description: 'Conta ou cartão (opcional)' },
        data: { type: 'string', description: 'AAAA-MM-DD (padrão: hoje)' },
      },
      required: ['tipo', 'valor', 'categoria'],
    },
    annotations: ESCRITA,
  },
  {
    name: 'definir_orcamento',
    title: 'Definir orçamento',
    description: 'Define (ou altera) o limite de gasto de uma categoria em um mês. Confirme com a pessoa antes de gravar.',
    inputSchema: {
      type: 'object',
      properties: { categoria: { type: 'string' }, valor: { type: 'number' }, mes: { type: 'string', description: 'AAAA-MM (padrão: mês atual)' } },
      required: ['categoria', 'valor'],
    },
    annotations: ESCRITA,
  },
  {
    name: 'atualizar_meta',
    title: 'Criar ou atualizar meta financeira',
    description: 'Cria uma meta financeira ou atualiza o valor já guardado de uma meta existente (pelo nome). Confirme com a pessoa antes de gravar.',
    inputSchema: {
      type: 'object',
      properties: {
        meta: { type: 'string', description: 'Nome da meta' },
        valor_atual: { type: 'number', description: 'Quanto já está guardado' },
        valor_alvo: { type: 'number', description: 'Valor da meta (obrigatório ao criar)' },
        data_alvo: { type: 'string', description: 'AAAA-MM-DD (opcional)' },
      },
      required: ['meta'],
    },
    annotations: ESCRITA,
  },
]

const linhaTarefa = (t, h) => {
  const atraso = t.due_date && t.due_date < h ? diasEntre(t.due_date, h) : 0
  return '- ' + t.title + (t.due_date ? ' · ' + dBR(t.due_date) : '') + (atraso ? ' (' + atraso + (atraso === 1 ? ' dia' : ' dias') + ' de atraso)' : '') + (t.note ? ' — ' + t.note : '') + ' [id ' + t.id + ']'
}

async function carregarHabitos(sb, desde) {
  const [habitos, logs] = await Promise.all([
    sb.get('habits?select=id,name,category,habit_type,days_of_week,times_per_week&archived=eq.false&order=created_at'),
    sb.get('habit_logs?select=habit_id,log_date&log_date=gte.' + desde + '&order=log_date'),
  ])
  const porHabito = {}
  for (const l of logs) (porHabito[l.habit_id] ||= new Set()).add(l.log_date)
  return { habitos, porHabito }
}

function sequencia(h, feitos, ate) {
  // Dias programados seguidos com marcação (para "evitar": seguidos sem marcação)
  let n = 0
  let d = ate
  // Se hoje ainda não foi marcado, começa de ontem
  const marcado = (iso) => feitos.has(iso)
  const bom = (iso) => (h.habit_type === 'avoid' ? !marcado(iso) : marcado(iso))
  if (!bom(d)) d = addDias(d, -1)
  for (let i = 0; i < 61 && n < 60; i++) {
    if (programadoEm(h, d) && !h.times_per_week) {
      if (!bom(d)) break
      n++
    }
    d = addDias(d, -1)
  }
  return n
}

async function usarFerramenta(env, nome, a, user) {
  const sb = db(env, user)
  const h = hoje()

  if (nome === 'resumo_do_dia') {
    const dias = Math.min(60, Math.max(1, Number(a.dias) || 7))
    const ate = addDias(h, dias)
    const [tarefas, { habitos, porHabito }, lembretes, eventos, datas] = await Promise.all([
      sb.get('tasks?select=id,title,due_date,note&done=eq.false&order=due_date.asc.nullsfirst'),
      carregarHabitos(sb, inicioSemana(h)),
      sb.get('reminders?select=title,remind_at,recurrence&active=eq.true&order=remind_at'),
      sb.get('calendar_events?select=title,category,start_date,end_date&' + futuros(h) + '&start_date=lte.' + ate + '&order=start_date'),
      sb.get('important_dates?select=title,date,recurring,note'),
    ])
    const deHoje = tarefas.filter((t) => !t.due_date || t.due_date <= h)
    const prox = tarefas.filter((t) => t.due_date && t.due_date > h && t.due_date <= ate)
    const hHoje = habitos.filter((x) => programadoEm(x, h))
    const linhaH = (x) => {
      const feitos = porHabito[x.id] || new Set()
      const marcadoHoje = feitos.has(h)
      const semana = [...feitos].filter((d) => d >= inicioSemana(h)).length
      if (x.habit_type === 'avoid') return '- ' + (marcadoHoje ? '✗ cedeu hoje' : '✓ evitando') + ' · ' + x.name + ' (evitar)'
      return '- ' + (marcadoHoje ? '✓ feito' : '○ pendente') + ' · ' + x.name + (x.times_per_week ? ' (' + semana + '/' + x.times_per_week + ' na semana)' : '')
    }
    const feitosHoje = hHoje.filter((x) => x.habit_type !== 'avoid' && (porHabito[x.id] || new Set()).has(h)).length
    const totalBuild = hHoje.filter((x) => x.habit_type !== 'avoid').length
    const lemHoje = lembretes.filter((l) => {
      const dia = new Date(Date.parse(l.remind_at) - TZ_MS).toISOString().slice(0, 10)
      return l.recurrence === 'daily' || dia === h || (l.recurrence === 'weekly' && diaSemana(dia) === diaSemana(h) && dia <= h) || (l.recurrence === 'monthly' && dia.slice(8) === h.slice(8) && dia <= h)
    })
    const proxDatas = datas.map((d) => ({ ...d, prox: proximaData(d, h) })).filter((d) => d.prox >= h && d.prox <= addDias(h, Math.max(dias, 30))).sort((x, y) => (x.prox < y.prox ? -1 : 1))
    const bloco = (t, l) => '\n## ' + t + '\n' + (l.length ? l.join('\n') : '- nada')
    return (
      '# Resumo de ' + SEMANA[diaSemana(h)] + ', ' + dBR(h) +
      bloco('Tarefas para hoje e atrasadas (' + deHoje.length + ')', deHoje.map((t) => linhaTarefa(t, h))) +
      bloco('Hábitos de hoje (' + feitosHoje + '/' + totalBuild + ' feitos)', hHoje.map(linhaH)) +
      bloco('Lembretes de hoje', lemHoje.map((l) => '- ' + l.title + ' · ' + hBR(l.remind_at).slice(11) + (l.recurrence !== 'none' ? ' (' + { daily: 'diário', weekly: 'semanal', monthly: 'mensal' }[l.recurrence] + ')' : ''))) +
      bloco('Tarefas dos próximos ' + dias + ' dias', prox.map((t) => linhaTarefa(t, h))) +
      bloco('Agenda dos próximos ' + dias + ' dias', eventos.map((e) => '- ' + dBR(e.start_date) + (e.end_date && e.end_date !== e.start_date ? ' a ' + dBR(e.end_date) : '') + ' · ' + e.title + ' (' + e.category + ')')) +
      (proxDatas.length ? bloco('Datas importantes', proxDatas.map((d) => '- ' + dBR(d.prox) + ' · ' + d.title + (d.note ? ' — ' + d.note : ''))) : '')
    )
  }

  if (nome === 'listar_tarefas') {
    const pend = await sb.get('tasks?select=id,title,due_date,note&done=eq.false&order=due_date.asc.nullsfirst')
    let txt = '## Pendentes (' + pend.length + ')\n' + (pend.length ? pend.map((t) => linhaTarefa(t, h)).join('\n') : '- nenhuma')
    if (a.incluir_concluidas) {
      const feitas = await sb.get('tasks?select=id,title,due_date&done=eq.true&due_date=gte.' + addDias(h, -14) + '&order=due_date.desc')
      txt += '\n\n## Concluídas nos últimos 14 dias (' + feitas.length + ')\n' + (feitas.length ? feitas.map((t) => '- ' + t.title + ' · ' + dBR(t.due_date)).join('\n') : '- nenhuma')
    }
    return txt
  }

  if (nome === 'criar_tarefa') {
    if (!a.titulo) return 'Informe o título.'
    if (a.data && !ehData(a.data)) return 'Data inválida. Use AAAA-MM-DD.'
    const [t] = await sb.insert('tasks', { user_id: user.id, title: String(a.titulo).slice(0, 200), due_date: a.data || h, note: a.nota || null, done: false })
    return 'Tarefa criada: ' + t.title + ' para ' + dBR(t.due_date) + '.'
  }

  if (nome === 'concluir_tarefa') {
    const pend = await sb.get('tasks?select=id,title&done=eq.false')
    const { item, erro } = escolher(pend, String(a.tarefa || ''), 'title', 'a tarefa pendente')
    if (erro) return erro
    await sb.patch('tasks?id=eq.' + item.id, { done: true })
    return 'Concluída: ' + item.title + '.'
  }

  if (nome === 'habitos') {
    const dias = Math.min(30, Math.max(1, Number(a.dias) || 7))
    const desde = addDias(h, -Math.max(dias, 60))
    const { habitos, porHabito } = await carregarHabitos(sb, desde)
    if (!habitos.length) return 'Nenhum hábito ativo.'
    const datas = Array.from({ length: dias }, (_, i) => addDias(h, -(dias - 1 - i)))
    return (
      'Histórico de ' + dBR(datas[0]) + ' a ' + dBR(h) + ' (✓ marcado, · não marcado, espaço = não programado)\n\n' +
      habitos
        .map((x) => {
          const f = porHabito[x.id] || new Set()
          const tira = datas.map((d) => (programadoEm(x, d) ? (f.has(d) ? '✓' : '·') : ' ')).join('')
          const semana = [...f].filter((d) => d >= inicioSemana(h)).length
          const extra = x.times_per_week
            ? ' · semana: ' + semana + '/' + x.times_per_week
            : ' · sequência: ' + (() => {
                const n = sequencia(x, f, h)
                return (n >= 60 ? '60+' : n) + (n === 1 ? ' dia' : ' dias') + (x.habit_type === 'avoid' ? ' sem ceder' : '')
              })()
          return '- ' + x.name + (x.habit_type === 'avoid' ? ' (evitar)' : '') + (x.category ? ' [' + x.category + ']' : '') + ' · ' + agendaHabito(x) + '\n  ' + tira + extra
        })
        .join('\n')
    )
  }

  if (nome === 'marcar_habito') {
    const data = a.data || h
    if (!ehData(data)) return 'Data inválida. Use AAAA-MM-DD.'
    if (data > h) return 'Não dá para marcar um dia que ainda não chegou.'
    const habitos = await sb.get('habits?select=id,name,habit_type,days_of_week,times_per_week&archived=eq.false')
    const { item, erro } = escolher(habitos, String(a.habito || ''), 'name', 'o hábito')
    if (erro) return erro
    if (!programadoEm(item, data)) return '"' + item.name + '" não está programado para ' + SEMANA[diaSemana(data)] + ' (' + agendaHabito(item) + ').'
    const ja = await sb.get('habit_logs?select=id&habit_id=eq.' + item.id + '&log_date=eq.' + data)
    if (a.desmarcar) {
      if (!ja.length) return '"' + item.name + '" já estava desmarcado em ' + dBR(data) + '.'
      await sb.del('habit_logs?habit_id=eq.' + item.id + '&log_date=eq.' + data)
      return 'Desmarcado: ' + item.name + ' em ' + dBR(data) + '.'
    }
    if (ja.length) return '"' + item.name + '" já estava marcado em ' + dBR(data) + '.'
    await sb.insert('habit_logs', { habit_id: item.id, user_id: user.id, log_date: data, completed: true })
    return (item.habit_type === 'avoid' ? 'Registrado que cedeu em "' : 'Marcado como feito: "') + item.name + '" em ' + dBR(data) + '.'
  }

  if (nome === 'agenda') {
    const dias = Math.min(366, Math.max(1, Number(a.dias) || 30))
    const ate = addDias(h, dias)
    const [eventos, datas] = await Promise.all([
      sb.get('calendar_events?select=title,category,start_date,end_date,note&' + futuros(h) + '&start_date=lte.' + ate + '&order=start_date'),
      sb.get('important_dates?select=title,date,recurring,note'),
    ])
    const dl = datas.map((d) => ({ ...d, prox: proximaData(d, h) })).filter((d) => d.prox >= h && d.prox <= ate).sort((x, y) => (x.prox < y.prox ? -1 : 1))
    return (
      '## Agenda até ' + dBR(ate) + ' (' + eventos.length + ')\n' +
      (eventos.length ? eventos.map((e) => '- ' + dBR(e.start_date) + (e.end_date && e.end_date !== e.start_date ? ' a ' + dBR(e.end_date) : '') + ' · ' + e.title + ' (' + e.category + ')' + (e.note ? ' — ' + e.note : '')).join('\n') : '- nada') +
      '\n\n## Datas importantes (' + dl.length + ')\n' +
      (dl.length ? dl.map((d) => '- ' + dBR(d.prox) + ' · ' + d.title + (d.recurring ? ' (todo ano)' : '') + (d.note ? ' — ' + d.note : '')).join('\n') : '- nenhuma')
    )
  }

  if (nome === 'criar_evento') {
    if (!a.titulo || !ehData(a.inicio)) return 'Informe o título e a data de início (AAAA-MM-DD).'
    const fim = a.fim || a.inicio
    if (!ehData(fim) || fim < a.inicio) return 'Data de fim inválida.'
    const [e] = await sb.insert('calendar_events', { user_id: user.id, title: String(a.titulo).slice(0, 200), category: a.categoria || 'outro', start_date: a.inicio, end_date: fim, note: a.nota || null })
    return 'Evento criado: ' + e.title + ' · ' + dBR(e.start_date) + (e.end_date !== e.start_date ? ' a ' + dBR(e.end_date) : '') + ' (' + e.category + ').'
  }

  if (nome === 'lembretes') {
    const l = await sb.get('reminders?select=title,remind_at,recurrence,last_sent_at&active=eq.true&order=remind_at')
    const REP = { none: 'uma vez', daily: 'todo dia', weekly: 'toda semana', monthly: 'todo mês' }
    return '## Lembretes ativos (' + l.length + ')\n' + (l.length ? l.map((x) => '- ' + x.title + ' · ' + (x.recurrence === 'daily' ? hBR(x.remind_at).slice(11) : hBR(x.remind_at)) + ' · ' + REP[x.recurrence]).join('\n') : '- nenhum')
  }

  if (nome === 'criar_lembrete') {
    if (!a.titulo || !ehData(a.data) || !/^\d{2}:\d{2}$/.test(a.hora || '')) return 'Informe título, data (AAAA-MM-DD) e hora (HH:MM).'
    const quando = new Date(a.data + 'T' + a.hora + ':00-03:00').toISOString()
    const [r] = await sb.insert('reminders', { user_id: user.id, title: String(a.titulo).slice(0, 200), remind_at: quando, recurrence: a.repetir || 'none', tz: 'America/Sao_Paulo', active: true })
    return 'Lembrete criado: ' + r.title + ' · ' + hBR(r.remind_at) + (r.recurrence !== 'none' ? ' (repete: ' + r.recurrence + ')' : '') + '.'
  }

  if (nome === 'resumo_financeiro') {
    const mes = /^\d{4}-\d{2}$/.test(a.mes || '') ? a.mes : h.slice(0, 7)
    const ini = mes + '-01'
    const [ano, m] = mes.split('-').map(Number)
    const fim = new Date(Date.UTC(ano, m, 1)).toISOString().slice(0, 10)
    const [tx, orc, metas] = await Promise.all([
      sb.get('transactions?select=type,amount,category,description,account,occurred_at&occurred_at=gte.' + ini + '&occurred_at=lt.' + fim + '&order=occurred_at'),
      sb.get('budgets?select=category,amount&month=eq.' + ini),
      sb.get('financial_goals?select=name,target_amount,current_amount,target_date&order=created_at'),
    ])
    const soma = (l) => l.reduce((s, t) => s + Number(t.amount), 0)
    const rec = tx.filter((t) => t.type === 'income'), desp = tx.filter((t) => t.type === 'expense')
    const cats = {}
    for (const t of desp) cats[t.category || 'Sem categoria'] = (cats[t.category || 'Sem categoria'] || 0) + Number(t.amount)
    for (const o of orc) if (!(o.category in cats)) cats[o.category] = 0
    const lim = Object.fromEntries(orc.map((o) => [o.category, Number(o.amount)]))
    const linhasCat = Object.entries(cats)
      .sort((x, y) => y[1] - x[1])
      .map(([c, v]) => '- ' + c + ': ' + brl(v) + (lim[c] != null ? ' de ' + brl(lim[c]) + (v > lim[c] ? ' ⚠ estourou ' + brl(v - lim[c]) : ' (' + Math.round((v / lim[c]) * 100) + '%)') : ''))
    const maiores = [...desp].sort((x, y) => y.amount - x.amount).slice(0, 5)
    const vazio = !tx.length && !orc.length && !metas.length
    return (
      '# Finanças de ' + mes.split('-').reverse().join('/') +
      (vazio ? '\nAinda não há lançamentos, orçamentos nem metas. Use lancar_transacao, definir_orcamento e atualizar_meta para começar.' : '') +
      '\nReceitas: ' + brl(soma(rec)) + ' · Despesas: ' + brl(soma(desp)) + ' · Saldo: ' + brl(soma(rec) - soma(desp)) +
      '\n\n## Despesas por categoria\n' + (linhasCat.length ? linhasCat.join('\n') : '- nenhuma') +
      '\n\n## Maiores despesas\n' + (maiores.length ? maiores.map((t) => '- ' + dBR(t.occurred_at) + ' · ' + brl(t.amount) + ' · ' + (t.description || t.category) + (t.account ? ' (' + t.account + ')' : '')).join('\n') : '- nenhuma') +
      '\n\n## Metas\n' + (metas.length ? metas.map((g) => '- ' + g.name + ': ' + brl(g.current_amount) + ' de ' + brl(g.target_amount) + ' (' + Math.round((Number(g.current_amount) / Number(g.target_amount || 1)) * 100) + '%)' + (g.target_date ? ' · até ' + dBR(g.target_date) : '')).join('\n') : '- nenhuma')
    )
  }

  if (nome === 'lancar_transacao') {
    const valor = Number(a.valor)
    if (!(valor > 0)) return 'Informe um valor positivo.'
    if (!['despesa', 'receita'].includes(a.tipo)) return 'Tipo deve ser despesa ou receita.'
    const data = a.data || h
    if (!ehData(data)) return 'Data inválida. Use AAAA-MM-DD.'
    const [t] = await sb.insert('transactions', {
      user_id: user.id,
      type: a.tipo === 'receita' ? 'income' : 'expense',
      amount: Math.round(valor * 100) / 100,
      category: String(a.categoria || '').slice(0, 60) || 'Outros',
      description: a.descricao || null,
      account: a.conta || null,
      occurred_at: data,
    })
    return (t.type === 'income' ? 'Receita' : 'Despesa') + ' lançada: ' + brl(t.amount) + ' · ' + t.category + (t.description ? ' · ' + t.description : '') + ' em ' + dBR(t.occurred_at) + '.'
  }

  if (nome === 'definir_orcamento') {
    const valor = Number(a.valor)
    if (!a.categoria || !(valor >= 0)) return 'Informe a categoria e o valor.'
    const mes = (/^\d{4}-\d{2}$/.test(a.mes || '') ? a.mes : h.slice(0, 7)) + '-01'
    const ja = await sb.get('budgets?select=id,category&month=eq.' + mes)
    const igual = ja.find((b) => semAc(b.category) === semAc(a.categoria))
    if (igual) await sb.patch('budgets?id=eq.' + igual.id, { amount: valor })
    else await sb.insert('budgets', { user_id: user.id, category: a.categoria, month: mes, amount: valor })
    return 'Orçamento de ' + (igual ? igual.category : a.categoria) + ' em ' + mes.slice(0, 7).split('-').reverse().join('/') + ': ' + brl(valor) + '.'
  }

  if (nome === 'atualizar_meta') {
    if (!a.meta) return 'Informe o nome da meta.'
    if (a.data_alvo && !ehData(a.data_alvo)) return 'Data inválida. Use AAAA-MM-DD.'
    const metas = await sb.get('financial_goals?select=id,name,target_amount,current_amount')
    const b = semAc(a.meta)
    const achadas = metas.filter((g) => semAc(g.name) === b).length ? metas.filter((g) => semAc(g.name) === b) : metas.filter((g) => semAc(g.name).includes(b))
    if (achadas.length > 1) return 'Mais de uma meta com "' + a.meta + '": ' + achadas.map((g) => g.name).join('; ') + '. Diga qual.'
    if (achadas.length === 1) {
      const g = achadas[0]
      const mud = {}
      if (a.valor_atual != null) mud.current_amount = Number(a.valor_atual)
      if (a.valor_alvo != null) mud.target_amount = Number(a.valor_alvo)
      if (a.data_alvo) mud.target_date = a.data_alvo
      if (!Object.keys(mud).length) return 'Diga o que mudar na meta "' + g.name + '" (valor atual, valor alvo ou data).'
      const [n] = await sb.patch('financial_goals?id=eq.' + g.id, mud)
      return 'Meta atualizada: ' + n.name + ' · ' + brl(n.current_amount) + ' de ' + brl(n.target_amount) + '.'
    }
    if (!(Number(a.valor_alvo) > 0)) return 'Para criar a meta "' + a.meta + '", informe o valor alvo.'
    const [n] = await sb.insert('financial_goals', { user_id: user.id, name: String(a.meta).slice(0, 100), target_amount: Number(a.valor_alvo), current_amount: Number(a.valor_atual) || 0, target_date: a.data_alvo || null })
    return 'Meta criada: ' + n.name + ' · ' + brl(n.current_amount) + ' de ' + brl(n.target_amount) + (n.target_date ? ' até ' + dBR(n.target_date) : '') + '.'
  }

  throw new Error('Ferramenta desconhecida: ' + nome)
}

// ── MCP (JSON-RPC) ──
async function rpc(env, msg, user) {
  const id = msg && msg.id
  const ok = (result) => ({ jsonrpc: '2.0', id, result })
  switch (msg && msg.method) {
    case 'initialize':
      return ok({
        protocolVersion: (msg.params && msg.params.protocolVersion) || '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'Evolução Pessoal', version: '1.0.0' },
        instructions:
          'App pessoal de Vinicius: tarefas, hábitos, lembretes, agenda, datas importantes e finanças pessoais. Responda em português. Para "o que tenho hoje" ou "como está meu dia", use resumo_do_dia. Confirme com a pessoa antes de usar qualquer ferramenta que grava dados.',
      })
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({ tools: FERRAMENTAS })
    case 'tools/call': {
      try {
        const texto = await usarFerramenta(env, msg.params.name, msg.params.arguments || {}, user)
        return ok({ content: [{ type: 'text', text: texto }] })
      } catch (e) {
        return ok({ content: [{ type: 'text', text: 'Erro: ' + String((e && e.message) || e).slice(0, 300) }], isError: true })
      }
    }
    default:
      if (id === undefined) return null // notificação
      return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Método não suportado: ' + (msg && msg.method) } }
  }
}

async function mcp(env, request, base) {
  const desafio = { 'WWW-Authenticate': 'Bearer resource_metadata="' + base + '/.well-known/oauth-protected-resource"' }
  const tok = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  const user = await usuarioDoToken(env, tok)
  if (!user) return J({ error: 'invalid_token' }, 401, desafio)
  if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: { Allow: 'POST' } })
  const corpo = await request.json().catch(() => null)
  if (!corpo) return J({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }, 400)
  if (Array.isArray(corpo)) {
    const r = (await Promise.all(corpo.map((m) => rpc(env, m, user)))).filter(Boolean)
    return r.length ? J(r) : new Response(null, { status: 202 })
  }
  const r = await rpc(env, corpo, user)
  return r ? J(r) : new Response(null, { status: 202 })
}

export async function atender(env, request) {
  const url = new URL(request.url)
  const base = url.origin
  const p = url.pathname
  if (request.method === 'OPTIONS')
    return new Response(null, {
      status: 204,
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' },
    })
  if (p.startsWith('/.well-known/oauth-protected-resource')) return J({ resource: base + '/mcp', authorization_servers: [base], scopes_supported: ['evolucao'], resource_name: 'Evolução Pessoal' })
  if (p.startsWith('/.well-known/oauth-authorization-server') || p.startsWith('/.well-known/openid-configuration')) return J(metadados(base))
  if (p === '/oauth/register' && request.method === 'POST') return registrar(env, request)
  if (p === '/oauth/authorize') return autorizar(env, request)
  if (p === '/oauth/token' && request.method === 'POST') return token(env, request)
  if (p === '/mcp') return mcp(env, request, base)
  return null
}

// Exportado para os testes locais
export const _teste = { usarFerramenta, FERRAMENTAS, programadoEm, sequencia, proximaData }
