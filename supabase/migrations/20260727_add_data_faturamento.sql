-- ============================================================
-- Cadastro de clientes: nova "Data de faturamento".
-- Rode este script no SQL Editor do Supabase (uma vez).
-- ============================================================

-- Coluna de data de faturamento no cadastro de clientes.
alter table public.clients
  add column if not exists data_faturamento date;

-- ------------------------------------------------------------
-- Correcao do erro clients_plano_id_fkey no Funil / cadastro:
-- permite lead/cliente sem plano (plano_id nulo) e remove
-- qualquer DEFAULT que aponte para um plano inexistente.
-- ------------------------------------------------------------
alter table public.clients alter column plano_id drop not null;
alter table public.clients alter column plano_id drop default;

-- ------------------------------------------------------------
-- (OPCIONAL) Canal de comunicacao "Visita".
-- Rode APENAS se, ao registrar uma comunicacao do tipo "Visita",
-- aparecer erro de "check constraint" em interacoes.canal.
-- Ajuste o nome da constraint conforme o seu banco, se necessario.
-- ------------------------------------------------------------
-- alter table public.interacoes drop constraint if exists interacoes_canal_check;
-- alter table public.interacoes
--   add constraint interacoes_canal_check
--   check (canal in ('whatsapp', 'email', 'visita', 'ligacao', 'sms'));
