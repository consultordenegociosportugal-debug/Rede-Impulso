import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Entrar na lista de espera por dia (cliente logado — ver migração
// 0104 e components/lista-espera-form.tsx). Nome/e-mail/telefone vêm
// do próprio perfil, não do corpo da requisição: a pessoa não digita
// nada além de clicar.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ erro: "Não autenticado." }, { status: 401 });
  }

  let corpo: { corretor_id?: string; data?: string };
  try {
    corpo = await request.json();
  } catch {
    return NextResponse.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
  }
  const { corretor_id: corretorId, data } = corpo;

  if (!corretorId || !data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
    return NextResponse.json({ erro: "Requisição inválida." }, { status: 400 });
  }

  const { data: perfil } = await supabase
    .from("profiles")
    .select("nome, email, telefone")
    .eq("id", user.id)
    .single();

  if (!perfil?.email) {
    return NextResponse.json({ erro: "Sua conta não tem e-mail cadastrado." }, { status: 400 });
  }

  const { error } = await supabase.from("lista_espera").insert({
    corretor_id: corretorId,
    data,
    nome: perfil.nome,
    email: perfil.email,
    telefone: perfil.telefone,
    comprador_id: user.id,
  });

  if (error && error.code !== "23505") {
    return NextResponse.json({ erro: "Não foi possível entrar na lista de espera." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
