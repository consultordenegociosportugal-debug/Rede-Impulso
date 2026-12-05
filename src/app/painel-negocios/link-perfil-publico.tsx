"use client";

import { useState } from "react";

// Antes só aparecia dentro do aviso de agenda vazia — assim que o
// corretor tinha a primeira visita marcada, o card sumia e ele perdia
// o único lugar onde via o próprio link. Agora fica sempre visível
// aqui, com botão de copiar.
export function LinkPerfilPublico({ link }: { link: string }) {
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Clipboard bloqueado (permissão, contexto não seguro etc.) — o
      // corretor ainda pode selecionar e copiar o texto manualmente.
    }
  }

  return (
    <div className="card-flat mb-24">
      <div className="flex items-center gap-8" style={{ flexWrap: "wrap", justifyContent: "space-between" }}>
        <p className="hint" style={{ margin: 0 }}>
          Seu link para clientes agendarem direto com você:{" "}
          <a href={link} style={{ wordBreak: "break-all" }}>
            {link}
          </a>
        </p>
        <button type="button" className="btn btn-outline btn-sm" onClick={copiar}>
          {copiado ? "Copiado!" : "📋 Copiar link"}
        </button>
      </div>

      {/* Divulgar esse link fora do app é de graça e de baixo esforço —
          o Google deixa qualquer perfil de negócio (inclusive o de um
          profissional autônomo) anexar um "link de reservas" próprio,
          que vira um botão na busca e no Maps sem o corretor precisar
          configurar nada no nosso lado. */}
      <details style={{ marginTop: 10 }}>
        <summary className="hint" style={{ cursor: "pointer" }}>
          📍 Dica: coloque esse link no seu perfil do Google
        </summary>
        <p className="hint" style={{ margin: "6px 0 0" }}>
          No Google Meu Negócio (Perfil da Empresa), adicione este link como o
          &quot;link de reservas&quot; do seu perfil — assim aparece um botão
          pra agendar direto na busca do Google e no Maps, de graça, pra quem
          pesquisar seu nome.{" "}
          <a
            href="https://support.google.com/business/answer/7475773"
            target="_blank"
            rel="noopener noreferrer nofollow"
          >
            Ver como adicionar →
          </a>
        </p>
      </details>
    </div>
  );
}
