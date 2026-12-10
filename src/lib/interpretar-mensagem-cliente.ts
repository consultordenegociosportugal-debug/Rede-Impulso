import Anthropic from "@anthropic-ai/sdk";

// Triagem por IA da mensagem livre do cliente (migração 0106) — item
// do roadmap da pesquisa de mercado ("a infraestrutura de webhook
// bidirecional já está posicionada pra evoluir de 'repassar a
// mensagem' para 'interpretar e agir'"). Decisão de escopo deliberada:
// só CLASSIFICA e resume pro corretor decidir mais rápido — nunca
// reagenda nem cancela nada sozinha. Camada 100% opcional, mesmo
// padrão do resto do app (Resend/WhatsApp/Google Calendar): sem
// ANTHROPIC_API_KEY, iaConfigurada() devolve false e ninguém chama a
// API, nenhuma rota quebra.
export function iaConfigurada(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

let cliente: Anthropic | null = null;
function getAnthropic(): Anthropic | null {
  if (!iaConfigurada()) return null;
  if (!cliente) cliente = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return cliente;
}

export type IntencaoCliente = {
  intencao: "remarcar" | "cancelar" | "confirmar" | "duvida" | "outro";
  resumo: string;
};

const INTENCOES_VALIDAS: IntencaoCliente["intencao"][] = [
  "remarcar",
  "cancelar",
  "confirmar",
  "duvida",
  "outro",
];

/**
 * Classifica a intenção de uma mensagem livre do cliente — só pra dar
 * ao corretor um resumo rápido antes mesmo de ele abrir o WhatsApp.
 * Null em qualquer falha (sem chave, erro de rede, resposta fora do
 * formato esperado): quem chama trata isso exatamente como hoje, sem
 * resumo nenhum.
 */
export async function interpretarMensagemCliente(texto: string): Promise<IntencaoCliente | null> {
  const anthropic = getAnthropic();
  if (!anthropic) return null;

  try {
    const resposta = await anthropic.messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 150,
      system:
        'Você classifica mensagens de clientes de uma plataforma de agendamento de visitas imobiliárias (corretor x cliente). Responda SOMENTE com um JSON válido, sem nenhum texto antes ou depois, no formato exato: {"intencao": "remarcar" | "cancelar" | "confirmar" | "duvida" | "outro", "resumo": "frase curta em português, até 15 palavras, resumindo o que o cliente quer"}. "remarcar" é quando o cliente quer mudar dia/horário; "cancelar" é quando quer desistir da visita; "confirmar" é quando só está confirmando que vai; "duvida" é pergunta sobre o imóvel/processo; "outro" cobre o resto.',
      messages: [{ role: "user", content: texto.slice(0, 1000) }],
    });

    const bloco = resposta.content.find((b) => b.type === "text");
    if (!bloco || bloco.type !== "text") return null;

    const json = JSON.parse(bloco.text) as Partial<IntencaoCliente>;
    if (!json.intencao || !json.resumo || !INTENCOES_VALIDAS.includes(json.intencao as never)) {
      return null;
    }
    return { intencao: json.intencao as IntencaoCliente["intencao"], resumo: json.resumo.slice(0, 200) };
  } catch (erro) {
    console.error("[interpretar-mensagem-cliente] falha na triagem por IA:", erro);
    return null;
  }
}
