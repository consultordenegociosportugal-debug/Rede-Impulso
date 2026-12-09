"use client";

import { useState } from "react";

type Props =
  | { modo: "publico"; corretorId: string; data: string; nome: string; telefone: string }
  | { modo: "autenticado"; corretorId: string; data: string };

// Lista de espera por dia (não por horário exato — ver migração 0104).
// Dois modos porque o e-mail vem de lugares diferentes: no público,
// quem não tem conta precisa digitar; no autenticado, a rota já lê o
// e-mail do próprio perfil, então nem pede nada além do clique.
export function ListaEsperaForm(props: Props) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "enviando" | "enviado" | "erro">("idle");
  const [erro, setErro] = useState<string | null>(null);

  async function entrar() {
    if (props.modo === "publico" && !email.trim()) {
      setErro("Informe seu e-mail pra te avisarmos.");
      setStatus("erro");
      return;
    }
    setStatus("enviando");
    setErro(null);
    try {
      const url =
        props.modo === "publico" ? "/api/publico/visitas/lista-espera" : "/api/visitas/lista-espera";
      const body =
        props.modo === "publico"
          ? {
              corretor_id: props.corretorId,
              data: props.data,
              nome: props.nome,
              telefone: props.telefone,
              email: email.trim(),
            }
          : { corretor_id: props.corretorId, data: props.data };
      const resposta = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const dados = (await resposta.json().catch(() => ({}))) as { erro?: string };
      if (!resposta.ok) {
        setErro(dados.erro ?? "Não foi possível entrar na lista de espera.");
        setStatus("erro");
        return;
      }
      setStatus("enviado");
    } catch {
      setErro("Sem conexão no momento. Tente de novo.");
      setStatus("erro");
    }
  }

  if (status === "enviado") {
    return (
      <p className="hint" style={{ color: "var(--primary-dark)", marginTop: 8, marginBottom: 0 }}>
        ✓ Pronto — avisamos por e-mail se abrir um horário nesse dia.
      </p>
    );
  }

  return (
    <div className="card-flat" style={{ padding: 12, marginTop: 8 }}>
      <p className="hint" style={{ marginTop: 0, marginBottom: 8 }}>
        🔔 Quer que a gente avise se abrir um horário nesse dia?
      </p>
      {props.modo === "publico" && (
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="seu@email.com"
          style={{ marginBottom: 8, width: "100%" }}
        />
      )}
      {erro && (
        <p className="hint" style={{ color: "var(--coral)", marginBottom: 8 }}>
          {erro}
        </p>
      )}
      <button
        type="button"
        className="btn btn-outline btn-sm"
        onClick={entrar}
        disabled={status === "enviando"}
      >
        {status === "enviando" ? "Entrando…" : "Avisar quando abrir"}
      </button>
    </div>
  );
}
