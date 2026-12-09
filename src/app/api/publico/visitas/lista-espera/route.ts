import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Entrar na lista de espera por dia (link público, sem login — ver
// migração 0104 e components/lista-espera-form.tsx). Service role
// porque não há sessão nenhuma aqui, igual /api/publico/visitas/agendar.
export async function POST(request: NextRequest) {
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ erro: "Serviço indisponível no momento." }, { status: 503 });
  }

  let corpo: { corretor_id?: string; data?: string; nome?: string; telefone?: string; email?: string };
  try {
    corpo = await request.json();
  } catch {
    return NextResponse.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
  }
  const { corretor_id: corretorId, data, nome, telefone, email } = corpo;

  if (!corretorId || !data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
    return NextResponse.json({ erro: "Requisição inválida." }, { status: 400 });
  }

  const nomeLimpo = nome?.trim().slice(0, 120);
  if (!nomeLimpo) {
    return NextResponse.json({ erro: "Informe seu nome." }, { status: 400 });
  }

  const emailLimpo = email?.trim().slice(0, 200) || null;
  if (!emailLimpo) {
    return NextResponse.json({ erro: "Informe seu e-mail pra te avisarmos." }, { status: 400 });
  }

  const { error } = await admin.from("lista_espera").insert({
    corretor_id: corretorId,
    data,
    nome: nomeLimpo,
    telefone: telefone?.trim() || null,
    email: emailLimpo,
  });

  // Mesma pessoa pedindo de novo pro mesmo corretor+dia — já está na
  // lista, não é erro pra quem usa.
  if (error && error.code !== "23505") {
    return NextResponse.json({ erro: "Não foi possível entrar na lista de espera." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
