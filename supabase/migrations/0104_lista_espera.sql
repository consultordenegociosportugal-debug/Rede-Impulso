-- ============================================================
-- Rede Impulso — lista de espera por data
--
-- Item do roadmap da pesquisa de mercado: lista de espera é recurso
-- pago até em Acuity/Square, e cobrado da própria Calendly pela
-- comunidade há anos sem resposta — o Rede Impulso não tinha nenhuma
-- versão disso. Granularidade é por DIA, não por horário exato: as
-- telas de agendamento só mostram botões pros horários JÁ livres, não
-- tem como escolher um horário ocupado pra "esperar" por ele
-- especificamente — então "nenhum horário livre nesse dia" é o gatilho
-- certo pra oferecer a lista de espera.
--
-- Notificação é só por e-mail nesta v1: um aviso de "abriu uma vaga"
-- por WhatsApp exigiria um template novo, submetido e aprovado pela
-- Meta antes de poder disparar de verdade (mesmo processo das outras
-- notificações) — não dá pra reaproveitar nenhum template aprovado
-- hoje, já que o conteúdo é diferente. Evoluir pra WhatsApp depois que
-- o template for aprovado é só trocar a function de aviso.
create table lista_espera (
  id uuid primary key default gen_random_uuid(),
  corretor_id uuid not null references profiles (id) on delete cascade,
  data date not null,
  nome text not null,
  email text,
  telefone text,
  comprador_id uuid references profiles (id) on delete set null,
  criado_em timestamptz not null default now(),
  notificado_em timestamptz
);

comment on table lista_espera is 'Quem quis agendar com um corretor numa data sem horário livre e pediu pra ser avisado se abrir vaga. Granularidade por dia, não por horário exato (ver comentário acima).';

-- Mesmo e-mail/telefone pode entrar na lista de dias diferentes, mas
-- não duas vezes pro mesmo corretor+dia — evita entrada duplicada por
-- duplo clique ou reenvio do formulário.
create unique index lista_espera_unica_por_dia
  on lista_espera (corretor_id, data, coalesce(comprador_id::text, lower(coalesce(email, '')) || '|' || coalesce(telefone, '')));

create index lista_espera_pendente_idx
  on lista_espera (corretor_id, data)
  where notificado_em is null;

alter table lista_espera enable row level security;

-- Sem policy de select/update/delete para authenticated: não existe
-- hoje nenhuma tela que precise listar isso (nem pro corretor, nem pro
-- cliente) — só escrita (entrar na lista) e leitura pelo admin, se um
-- dia precisar depurar. Toda leitura operacional (achar quem notificar
-- numa data) é feita pela service role dentro de /api/visitas/cancelar.
-- A entrada pública (sem login) nunca passa por aqui com o papel
-- `authenticated` — vai pela service role em /api/publico/visitas/
-- lista-espera, que ignora RLS, então não precisa (e não deve) de uma
-- policy liberando comprador_id nulo pra authenticated.
create policy "lista_espera: comprador entra na propria"
  on lista_espera for insert
  to authenticated
  with check (comprador_id = auth.uid());

create policy "lista_espera: admin ve tudo"
  on lista_espera for select
  to authenticated
  using (public.is_admin());
