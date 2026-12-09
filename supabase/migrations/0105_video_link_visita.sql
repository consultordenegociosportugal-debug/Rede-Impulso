-- ============================================================
-- Rede Impulso — link de vídeo nativo (Google Meet) pra visita por vídeo
--
-- Item do roadmap da pesquisa de mercado: a QuintoAndar já oferece
-- visita por vídeo nativa; o Rede Impulso só dizia "combine o link da
-- chamada por fora" (ver comentário de EventoVisita/migração 0094).
-- Em vez de integrar outro provedor do zero, reaproveita a conexão
-- com Google Agenda que o corretor já pode ter (migração 0057-ish) —
-- ao sincronizar uma visita por vídeo com o Google, a própria API do
-- Calendar já sabe criar um link de Google Meet junto com o evento
-- (conferenceDataVersion=1), sem precisar de nenhuma conta/app novo
-- em outro provedor. Só funciona pra corretor com Google conectado —
-- quem não tem continua no "combine por fora" de antes, sem regressão.
alter table visitas add column video_link text;

comment on column visitas.video_link is 'Link de Google Meet gerado ao sincronizar uma visita por vídeo com a Google Agenda do corretor (ver /api/google-calendar/sync). Null até a sincronização acontecer, ou se o corretor nunca conectou o Google.';

-- A migração 0075 travou o grant de update em visitas pra só
-- (status, google_event_id) — video_link é escrito pelo mesmo caminho
-- (sessão do próprio corretor em /api/google-calendar/sync), então
-- precisa entrar na mesma lista liberada.
grant update (video_link) on visitas to authenticated;
