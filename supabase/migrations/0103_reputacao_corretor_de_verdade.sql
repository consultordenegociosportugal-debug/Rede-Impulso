-- ============================================================
-- Rede Impulso — liga estrelas e total_negocios a dados reais
--
-- A migração 0073 travou corretor_perfis.estrelas e .total_negocios
-- contra autosserviço (forjar a própria nota/contagem), mas documentou
-- explicitamente que "nenhum código da aplicação nunca escreve nessas
-- duas colunas" — ficavam travadas em 0 pra sempre. Isso significa que
-- todo selo de confiança no perfil público (/perfil-corretor,
-- /para-corretores, /buscar-profissionais) sempre mostrou "0 negócios"
-- e nenhuma estrela, pra todo corretor, mesmo quem já tem histórico
-- real de visitas e boas notas no NPS. A própria migração 0054 (NPS)
-- já dizia a intenção: "a nota alimenta as métricas de qualidade de
-- corretor" — só nunca foi implementado.
--
-- Esta migração fecha esse buraco:
--   * estrelas = média das notas de NPS (0 a 10) das visitas desse
--     corretor, convertida pra escala de 0 a 5 (nota / 2) — é a escala
--     que a UI já espera (renderStars faz Math.round(estrelas) de 0 a
--     5, ver perfil-corretor/page.tsx e para-corretores/page.tsx).
--   * total_negocios = quantas visitas desse corretor já têm
--     status = 'realizada'. Decisão de escopo: não existe hoje nenhum
--     sinal de "negócio fechado" por visita (o produto é agendamento,
--     não fechamento de venda) — "visita realizada" é o fato mais
--     próximo e honesto que o schema atual sabe contar. O rótulo na UI
--     muda de "Negócios no total" pra "Visitas realizadas" junto com
--     esta migração, pra não prometer um número que o dado não mede.
-- ============================================================

create or replace function public.recalcular_reputacao_corretor(p_corretor_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update corretor_perfis
  set
    estrelas = coalesce(
      (
        select round(avg(nr.nota)::numeric / 2, 1)
        from nps_respostas nr
        join visitas v on v.id = nr.visita_id
        where v.corretor_id = p_corretor_id
      ),
      0
    ),
    total_negocios = (
      select count(*)::integer
      from visitas
      where corretor_id = p_corretor_id and status = 'realizada'
    )
  where profile_id = p_corretor_id;
end;
$$;

comment on function public.recalcular_reputacao_corretor(uuid) is
  'Recalcula estrelas (média do NPS em escala 0-5) e total_negocios (visitas realizadas) de um corretor a partir dos dados reais. Chamada pelas triggers abaixo, nunca direto pelo cliente.';

-- Dispara a cada resposta de NPS nova — uma por visita (unique em
-- nps_respostas), então é sempre uma nota adicionada, nunca editada.
create or replace function public.trg_nps_atualiza_reputacao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_corretor_id uuid;
begin
  select corretor_id into v_corretor_id from visitas where id = new.visita_id;
  if v_corretor_id is not null then
    perform public.recalcular_reputacao_corretor(v_corretor_id);
  end if;
  return new;
end;
$$;

create trigger trg_nps_respostas_atualiza_reputacao
  after insert on nps_respostas
  for each row execute function public.trg_nps_atualiza_reputacao();

-- Dispara quando uma visita passa a ser 'realizada' (marcada manualmente
-- pelo corretor em visita-acoes.tsx) — só quando o status de fato muda,
-- mesmo padrão de guarda já usado em registrar_evento_visita (0069).
create or replace function public.trg_visita_atualiza_reputacao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if TG_OP = 'UPDATE' and old.status is distinct from new.status and new.status = 'realizada' then
    perform public.recalcular_reputacao_corretor(new.corretor_id);
  end if;
  return new;
end;
$$;

create trigger trg_visitas_atualiza_reputacao
  after update on visitas
  for each row execute function public.trg_visita_atualiza_reputacao();

-- Backfill: calcula de uma vez pra todo corretor que já tem histórico
-- real, em vez de só passar a valer dali pra frente.
do $$
declare
  r record;
begin
  for r in select profile_id from corretor_perfis loop
    perform public.recalcular_reputacao_corretor(r.profile_id);
  end loop;
end $$;
