import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getResend, resendConfigurado, EMAIL_REMETENTE } from "@/lib/resend";
import { rodapeTransacionalHtml } from "@/lib/email-rodape";
import { enviarLembreteWhatsapp } from "@/lib/whatsapp";
import { escaparHtml } from "@/lib/escapar-html";

// Lembrete de horário — a funcionalidade mais básica de qualquer
// sistema de agendamento de verdade (AppBarber chama de "lembrete de
// horários"). O plano Hobby da Vercel só permite 1 execução de cron
// por dia, então isso roda 1x de manhã e avisa quem tem visita nas
// próximas 24h (lembrete "hoje você tem visita às Xh") em vez do
// lembrete de 2h-antes original — pra ter frequência maior precisaria
// do plano Pro ou de um agendador externo chamando esta rota. Protegido
// por CRON_SECRET, mesmo padrão de /api/assinatura/avisar-renovacao.

function autorizado(request: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo) return false;
  return request.headers.get("authorization") === `Bearer ${segredo}`;
}

const formatoDataHora = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

type VisitaLembrete = {
  id: string;
  data_hora: string;
  comprador: { nome: string; email: string | null; telefone: string | null } | null;
  cliente_avulso: { nome: string; email: string | null; telefone: string | null } | null;
  corretor: { nome: string; email: string | null; telefone: string | null } | null;
};

export async function GET(request: NextRequest) {
  if (!autorizado(request)) {
    return NextResponse.json({ erro: "Não autorizado." }, { status: 401 });
  }

  const supabase = createAdminClient();
  if (!supabase) {
    return NextResponse.json({ erro: "SUPABASE_SERVICE_ROLE_KEY ausente." }, { status: 503 });
  }

  const agora = new Date();
  const limite = new Date(agora.getTime() + 24 * 60 * 60 * 1000);

  const { data } = await supabase
    .from("visitas")
    .select(
      "id, data_hora, comprador:comprador_id(nome, email, telefone), cliente_avulso:cliente_avulso_id(nome, email, telefone), corretor:corretor_id(nome, email, telefone)",
    )
    .eq("status", "confirmada")
    .is("lembrete_enviado_em", null)
    .gte("data_hora", agora.toISOString())
    .lte("data_hora", limite.toISOString());

  const visitas = (data ?? []) as unknown as VisitaLembrete[];

  if (!resendConfigurado()) {
    return NextResponse.json({
      ok: true,
      aviso: "RESEND_API_KEY ausente — lembretes não enviados.",
      pendentes: visitas.length,
    });
  }

  const resend = getResend()!;
  let enviados = 0;
  let falhas = 0;

  for (const visita of visitas) {
    const quando = formatoDataHora.format(new Date(visita.data_hora));
    const hora = quando.split(", ")[1] ?? quando;
    // Cliente avulso (cadastrado pelo corretor, sem login) não tem conta
    // nem telefone obrigatório — só manda o que tiver cadastrado.
    const interessado = visita.comprador ?? visita.cliente_avulso;
    const nomeContraparte = (papel: "interessado" | "responsavel") =>
      papel === "interessado" ? visita.corretor?.nome ?? "o corretor" : interessado?.nome ?? "o cliente";

    // Cliente avulso costuma só ter telefone (e-mail é opcional no
    // cadastro) — exigir e-mail aqui deixava esse contato de fora da
    // lista inteira, inclusive do lembrete por WhatsApp, que não
    // depende de e-mail nenhum.
    const destinatarios = [
      interessado?.email || interessado?.telefone
        ? {
            email: interessado.email,
            telefone: interessado.telefone,
            nome: interessado.nome,
            papel: "interessado" as const,
          }
        : null,
      visita.corretor?.email || visita.corretor?.telefone
        ? {
            email: visita.corretor.email,
            telefone: visita.corretor.telefone,
            nome: visita.corretor.nome,
            papel: "responsavel" as const,
          }
        : null,
    ].filter(Boolean) as {
      email: string | null;
      telefone: string | null;
      nome: string;
      papel: "interessado" | "responsavel";
    }[];

    let falhouAlguma = false;
    // Só o lembrete do CLIENTE carrega os botões de confirmação com
    // sentido — guarda só o id dessa mensagem (não o do corretor, que
    // recebe o mesmo texto só como aviso) pra ser o que o webhook casa
    // com a resposta.
    let idMensagemCliente: string | null = null;

    for (const dest of destinatarios) {
      if (dest.email) {
        try {
          const { error } = await resend.emails.send({
            from: EMAIL_REMETENTE,
            to: dest.email,
            subject: `Lembrete: visita hoje às ${hora}`,
            html: `
              <p>Olá, ${escaparHtml(dest.nome)}.</p>
              <p>${
                dest.papel === "interessado"
                  ? `Sua visita com <strong>${escaparHtml(nomeContraparte("interessado"))}</strong> está confirmada para <strong>${quando}</strong>.`
                  : `Você tem uma visita confirmada com <strong>${escaparHtml(nomeContraparte("responsavel"))}</strong> às <strong>${quando}</strong>.`
              }</p>
              ${rodapeTransacionalHtml()}
            `,
          });
          if (error) falhouAlguma = true;
        } catch {
          falhouAlguma = true;
        }
      }

      if (dest.telefone) {
        const { messageId } = await enviarLembreteWhatsapp({
          telefone: dest.telefone,
          nomeDestinatario: dest.nome,
          nomeContraparte: nomeContraparte(dest.papel),
          horaFormatada: hora,
        });
        if (dest.papel === "interessado") idMensagemCliente = messageId;
      }
    }

    if (falhouAlguma) {
      falhas += 1;
      continue;
    }

    await supabase
      .from("visitas")
      .update({
        lembrete_enviado_em: new Date().toISOString(),
        lembrete_whatsapp_message_id: idMensagemCliente,
      })
      .eq("id", visita.id);
    enviados += 1;
  }

  return NextResponse.json({ ok: true, lembretes_enviados: enviados, com_falha: falhas });
}
