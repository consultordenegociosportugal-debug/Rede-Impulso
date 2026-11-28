"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const JANELA_SESSAO_MS = 24 * 60 * 60 * 1000;

// Mensagem de cliente no painel principal (ver migração 0102,
// src/app/api/webhooks/whatsapp/route.ts) — responder aqui manda pelo
// WhatsApp de verdade (API /responder), sem o corretor precisar abrir
// o próprio WhatsApp. Só funciona dentro da janela de 24h da Meta
// desde a mensagem do cliente (mesma regra do aviso automático do
// webhook); passado isso, o campo de resposta nem aparece — só o
// "✓ Lida" continua disponível, pra não prometer um envio que a Meta
// vai recusar.
export function MensagemClienteAcao({
  mensagemId,
  recebidaEm,
}: {
  mensagemId: string;
  recebidaEm: string;
}) {
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  const [respondendo, setRespondendo] = useState(false);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  const dentroDaJanela = new Date(recebidaEm).getTime() + JANELA_SESSAO_MS > Date.now();

  async function marcarLida() {
    setEnviando(true);
    try {
      const resposta = await fetch(`/api/mensagens-cliente/${mensagemId}/marcar-lida`, {
        method: "PATCH",
      });
      if (resposta.ok) router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  async function enviarResposta() {
    if (!texto.trim()) return;
    setEnviando(true);
    setErro(null);
    try {
      const resposta = await fetch(`/api/mensagens-cliente/${mensagemId}/responder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: texto.trim() }),
      });
      const dados = (await resposta.json().catch(() => ({}))) as { erro?: string };
      if (!resposta.ok) {
        setErro(dados.erro ?? "Não foi possível enviar.");
        setEnviando(false);
        return;
      }
      router.refresh();
    } catch {
      setErro("Sem conexão no momento. Tente de novo.");
      setEnviando(false);
    }
  }

  if (respondendo) {
    return (
      <div style={{ minWidth: 220 }}>
        <textarea
          rows={2}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Escreva sua resposta…"
          autoFocus
          style={{ width: "100%" }}
        />
        {erro && (
          <p className="hint" style={{ color: "var(--coral)", margin: "4px 0 0" }}>
            {erro}
          </p>
        )}
        <div className="flex gap-8 mt-8">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={enviarResposta}
            disabled={!texto.trim() || enviando}
          >
            {enviando ? "Enviando…" : "Enviar pelo WhatsApp"}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setRespondendo(false);
              setErro(null);
            }}
            disabled={enviando}
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-8 items-center" style={{ flexWrap: "wrap" }}>
      {dentroDaJanela ? (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setRespondendo(true)}
          disabled={enviando}
        >
          💬 Responder
        </button>
      ) : (
        <span className="hint" style={{ margin: 0 }}>
          Mais de 24h — responda pelo seu WhatsApp
        </span>
      )}
      <button type="button" className="btn btn-outline btn-sm" onClick={marcarLida} disabled={enviando}>
        {enviando ? "…" : "✓ Lida"}
      </button>
    </div>
  );
}
