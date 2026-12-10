-- ============================================================
-- Rede Impulso — triagem por IA da mensagem livre do cliente
--
-- Item P2 do roadmap da pesquisa de mercado: a infraestrutura de
-- webhook bidirecional já captura a mensagem de texto livre do
-- cliente e repassa ao corretor, mas hoje só repassa — não interpreta
-- nada. Esta migração só guarda o resultado da triagem (ver
-- src/lib/interpretar-mensagem-cliente.ts); a leitura da mensagem em
-- si não muda de comportamento nenhum sem isso configurado
-- (ANTHROPIC_API_KEY ausente = nulo nas duas colunas, igual hoje).
--
-- Decisão de escopo deliberada: a IA só CLASSIFICA e resume pro
-- corretor decidir mais rápido — ela NUNCA reagenda nem cancela nada
-- sozinha. Agir automaticamente em cima da interpretação de uma
-- mensagem livre (ex.: remarcar sem confirmação humana) é um passo
-- arriscado demais pra dar de uma vez só.
alter table mensagens_cliente add column intencao_detectada text;
alter table mensagens_cliente add column resumo_ia text;

comment on column mensagens_cliente.intencao_detectada is 'Classificação da IA (remarcar/cancelar/confirmar/duvida/outro) — null se a triagem não rodou ou não estava configurada. Só triagem, nunca aciona nada sozinha.';
comment on column mensagens_cliente.resumo_ia is 'Resumo de uma frase gerado pela IA pra exibir no painel do corretor junto da mensagem original.';
