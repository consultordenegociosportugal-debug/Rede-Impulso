import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { enviarTextoLivreWhatsapp } from "@/lib/whatsapp";

const JANELA_SESSAO_MS = 24 * 60 * 60 * 1000;

// Responde pelo WhatsApp direto do painel, sem o corretor precisar
// abrir o próprio WhatsApp — mesma "mensagem de sessão" que o webhook
// já usa pra confirmar recebimento (src/lib/whatsapp.ts,
// enviarTextoLivreWhatsapp), por isso só funciona dentro da janela de
// 24h da Meta desde que o cliente mandou a mensagem. Passado isso, só
// um template aprovado consegue reabrir a conversa.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ erro: "Não autenticado." }, { status: 401 });
  }

  let corpo: { texto?: string };
  try {
    corpo = await request.json();
  } catch {
    return NextResponse.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
  }
  const texto = corpo.texto?.trim();
  if (!texto) {
    return NextResponse.json({ erro: "Escreva uma mensagem antes de enviar." }, { status: 400 });
  }

  // RLS já restringe a leitura a corretor_id = auth.uid(), mas o
  // .eq("corretor_id", ...) deixa explícito e devolve 404 em vez de um
  // "não encontrado" genérico de RLS pra quem tentar o id de outro.
  const { data: mensagem } = await supabase
    .from("mensagens_cliente")
    .select("id, telefone, recebida_em")
    .eq("id", id)
    .eq("corretor_id", user.id)
    .maybeSingle();

  if (!mensagem) {
    return NextResponse.json({ erro: "Mensagem não encontrada." }, { status: 404 });
  }

  const dentroDaJanela = new Date(mensagem.recebida_em).getTime() + JANELA_SESSAO_MS > Date.now();
  if (!dentroDaJanela) {
    return NextResponse.json(
      {
        erro:
          "Já se passaram mais de 24h desde a mensagem do cliente — a Meta não deixa mais responder direto por aqui. Fale pelo WhatsApp do seu celular.",
      },
      { status: 409 },
    );
  }

  const enviado = await enviarTextoLivreWhatsapp(mensagem.telefone, texto);
  if (!enviado) {
    return NextResponse.json(
      { erro: "Não foi possível enviar pelo WhatsApp. Tente de novo." },
      { status: 502 },
    );
  }

  // Best-effort — a resposta já saiu de verdade nesse ponto; só marca
  // como lida pra sumir da lista de pendências.
  const { error: erroMarcarLida } = await supabase
    .from("mensagens_cliente")
    .update({ lida_em: new Date().toISOString() })
    .eq("id", id);
  if (erroMarcarLida) {
    console.error("[mensagens-cliente responder] falha ao marcar como lida:", erroMarcarLida);
  }

  return NextResponse.json({ ok: true });
}
