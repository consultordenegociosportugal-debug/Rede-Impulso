import { createAdminClient } from "@/lib/supabase/admin";
import { getResend, resendConfigurado, EMAIL_REMETENTE } from "@/lib/resend";
import { rodapeTransacionalHtml } from "@/lib/email-rodape";
import { escaparHtml } from "@/lib/escapar-html";
import { diaBrasilia } from "@/lib/data";

const formatoData = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "America/Sao_Paulo" });

// Avisa quem está na lista de espera (migração 0104) de um corretor+dia
// que uma vaga pode ter aberto — disparado depois de QUALQUER
// cancelamento daquele dia, não só do horário exato que a pessoa
// queria (a tela só deixa entrar na lista por dia, não por horário).
// Só por e-mail nesta v1 — ver comentário da migração sobre por que
// WhatsApp exigiria um template novo, aprovado pela Meta, antes de
// poder ser usado de verdade. Best-effort: nunca derruba o
// cancelamento que já aconteceu antes desta function ser chamada.
export async function avisarListaEspera(
  corretorId: string,
  corretorNome: string,
  dataHoraIsoVisitaCancelada: string,
): Promise<void> {
  if (!resendConfigurado()) return;
  const admin = createAdminClient();
  if (!admin) return;

  const dia = diaBrasilia(dataHoraIsoVisitaCancelada);

  const { data: espera } = await admin
    .from("lista_espera")
    .select("id, nome, email")
    .eq("corretor_id", corretorId)
    .eq("data", dia)
    .is("notificado_em", null);

  if (!espera || espera.length === 0) return;

  const resend = getResend()!;
  const dataFormatada = formatoData.format(new Date(`${dia}T12:00:00-03:00`));

  for (const item of espera) {
    if (!item.email) continue;
    try {
      const { error } = await resend.emails.send({
        from: EMAIL_REMETENTE,
        to: item.email,
        subject: `Abriu um horário com ${corretorNome}`,
        html: `
          <p>Olá, ${escaparHtml(item.nome)}.</p>
          <p>Um horário de <strong>${escaparHtml(corretorNome)}</strong> em
          <strong>${dataFormatada}</strong> pode ter ficado livre — quem pedir
          primeiro garante.</p>
          <p><a href="https://www.redeimpulso.com.br/agendar/${corretorId}">Ver horários disponíveis →</a></p>
          ${rodapeTransacionalHtml()}
        `,
      });
      // Só marca como notificado se o e-mail de fato saiu — uma falha
      // passageira tenta de novo no próximo cancelamento desse dia, em
      // vez de desistir pra sempre dessa pessoa.
      if (!error) {
        await admin
          .from("lista_espera")
          .update({ notificado_em: new Date().toISOString() })
          .eq("id", item.id);
      }
    } catch {
      // Best-effort — ver comentário acima.
    }
  }
}
