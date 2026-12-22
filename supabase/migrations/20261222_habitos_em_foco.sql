-- Hábitos em foco: bloco do dia, meta, pausa e recomeço.
-- Só acrescenta colunas; nenhuma marcação existente é alterada.
alter table public.habits
  add column if not exists period text check (period in ('manha', 'tarde', 'noite')),
  add column if not exists goal text,
  add column if not exists paused_on date,
  add column if not exists started_on date;

comment on column public.habits.goal is 'O que basta para marcar como feito, em texto livre (ex.: 5 minutos).';
comment on column public.habits.paused_on is 'Preenchido = pausado desde esse dia. Null = em foco.';
comment on column public.habits.started_on is 'Início (ou recomeço) da contagem. Dias anteriores não são cobrados.';
