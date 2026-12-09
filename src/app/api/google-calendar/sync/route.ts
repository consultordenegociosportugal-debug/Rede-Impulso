import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  apagarEvento,
  calcularExpiracao,
  criarEvento,
  lerConfig,
  renovarAccessToken,
  tokenExpirado,
} from "@/lib/google-calendar";

// Sincroniza uma visita com o Google Agenda do responsável.
//
// Esta rota é SEMPRE best-effort: quem chama (o botão de
// confirmar/cancelar no painel) já gravou a mudança no Supabase antes
// e ignora o que voltar daqui. Por isso nada aqui devolve erro fatal
// para o fluxo — só um `sincronizado: false` com o motivo.

type VisitaSync = {
  id: string;
  corretor_id: string | null;
  data_hora: string;
  observacoes: string | null;
  google_event_id: string | null;
  modalidade: "presencial" | "video";
  comprador: { nome: string; telefone: string | null; email: string | null } | null;
  cliente_avulso: { nome: string; telefone: string | null; email: string | null } | null;
};

const formatoDataHora = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

export async function POST(request: NextRequest) {
  const config = lerConfig();
  if (!config) {
    return NextResponse.json(
      { erro: "Integração com Google Agenda não configurada." },
      { status: 503 },
    );
  }

  let corpo: { visita_id?: string; acao?: "confirmar" | "cancelar" };
  try {
    corpo = await request.json();
  } catch {
    return NextResponse.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
  }
  const { visita_id: visitaId, acao } = corpo;

  if (!visitaId || (acao !== "confirmar" && acao !== "cancelar")) {
    return NextResponse.json({ erro: "Requisição inválida." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ erro: "Não autenticado." }, { status: 401 });
  }

  const { data } = await supabase
    .from("visitas")
    .select(
      "id, corretor_id, data_hora, observacoes, google_event_id, modalidade, comprador:comprador_id(nome, telefone, email), cliente_avulso:cliente_avulso_id(nome, telefone, email)",
    )
    .eq("id", visitaId)
    .maybeSingle();

  const visita = data as unknown as VisitaSync | null;

  // O RLS já limita o que essa pessoa enxerga; aqui reforça que só o
  // responsável pela visita mexe na agenda dela.
  if (!visita || visita.corretor_id !== user.id) {
    return NextResponse.json({ erro: "Visita não encontrada." }, { status: 404 });
  }

  const { data: conexao } = await supabase
    .from("google_calendar_conexoes")
    .select("refresh_token, access_token, expira_em, calendar_id")
    .eq("profile_id", user.id)
    .maybeSingle();

  if (!conexao) {
    return NextResponse.json({ sincronizado: false, motivo: "sem_conexao" });
  }

  let accessToken = conexao.access_token as string | null;

  if (tokenExpirado(conexao.expira_em as string | null)) {
    const refreshToken = conexao.refresh_token as string | null;
    if (!refreshToken) {
      return NextResponse.json({ sincronizado: false, motivo: "reconectar" });
    }

    const renovado = await renovarAccessToken(config, refreshToken);
    if (!renovado?.access_token) {
      return NextResponse.json({ sincronizado: false, motivo: "reconectar" });
    }

    accessToken = renovado.access_token;
    const { error: erroSalvarToken } = await supabase
      .from("google_calendar_conexoes")
      .update({
        access_token: renovado.access_token,
        expira_em: calcularExpiracao(renovado.expires_in),
      })
      .eq("profile_id", user.id);
    // Best-effort mesmo (o token renovado já está em memória e segue
    // usado nesta chamada) — só loga pra não ficar sem nenhum rastro se
    // o próximo sync tiver que renovar de novo sem necessidade.
    if (erroSalvarToken) {
      console.error("[google-calendar sync] falha ao salvar token renovado:", erroSalvarToken);
    }
  }

  if (!accessToken) {
    return NextResponse.json({ sincronizado: false, motivo: "reconectar" });
  }

  const calendarId = (conexao.calendar_id as string | null) ?? "primary";

  if (acao === "cancelar") {
    if (!visita.google_event_id) {
      return NextResponse.json({ sincronizado: true, motivo: "sem_evento" });
    }

    const apagou = await apagarEvento(accessToken, calendarId, visita.google_event_id);
    if (apagou) {
      const { error: erroLimparEvento } = await supabase
        .from("visitas")
        .update({ google_event_id: null, video_link: null })
        .eq("id", visita.id);
      // Evento já foi apagado de verdade no Google — se isto falhar, o
      // badge "📅 na agenda" continua aparecendo no painel pra um evento
      // que já não existe mais. Loga pra dar pra investigar se acontecer.
      if (erroLimparEvento) {
        console.error("[google-calendar sync] falha ao limpar google_event_id:", erroLimparEvento);
      }
    }

    return NextResponse.json({ sincronizado: apagou });
  }

  // Confirmar: se já existe evento, não duplica.
  if (visita.google_event_id) {
    return NextResponse.json({ sincronizado: true, motivo: "ja_sincronizada" });
  }

  // Visita de cliente avulso (cadastrado pelo próprio corretor, sem
  // login) não tem `comprador` — sem este fallback, o evento criado na
  // agenda do corretor nascia genérico ("Visita", sem nome nem contato)
  // pra boa parte dos agendamentos, já que cadastro rápido de cliente é
  // um caminho normal de uso, não uma exceção rara.
  const interessado = visita.comprador ?? visita.cliente_avulso;

  const contato = [interessado?.telefone, interessado?.email].filter(Boolean).join(" · ");

  const descricao = [
    `Visita agendada pela Rede Impulso em ${formatoDataHora.format(new Date(visita.data_hora))}.`,
    interessado?.nome ? `Interessado: ${interessado.nome}` : null,
    contato ? `Contato: ${contato}` : null,
    visita.observacoes ? `Observações: ${visita.observacoes}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const criado = await criarEvento(accessToken, calendarId, {
    titulo: `Visita${interessado?.nome ? ` — ${interessado.nome}` : ""}`,
    descricao,
    inicio: new Date(visita.data_hora),
    comMeet: visita.modalidade === "video",
  });

  if (!criado) {
    return NextResponse.json({ sincronizado: false, motivo: "falha_google" });
  }

  await supabase
    .from("visitas")
    .update({ google_event_id: criado.eventId, video_link: criado.linkVideo })
    .eq("id", visita.id);

  return NextResponse.json({ sincronizado: true, linkVideo: criado.linkVideo });
}
