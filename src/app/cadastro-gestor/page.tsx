"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Nav } from "@/components/nav";
import { createClient } from "@/lib/supabase/client";
import { ConfirmarCodigoEmail } from "@/components/confirmar-codigo-email";
import { Footer } from "@/components/footer";

type Organizacao = {
  id: string;
  nome: string;
  tipo: "imobiliaria" | "construtora";
  cidade: { nome: string; uf: string } | null;
};

const LABEL_TIPO: Record<Organizacao["tipo"], string> = {
  imobiliaria: "Imobiliária",
  construtora: "Construtora",
};

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function traduzErroAuth(mensagem: string) {
  const m = mensagem.toLowerCase();
  if (m.includes("already registered") || m.includes("already been registered"))
    return "Já existe uma conta com esse e-mail.";
  if (m.includes("password should be at least"))
    return "A senha precisa ter pelo menos 6 caracteres.";
  if (m.includes("unable to validate email address") || m.includes("invalid email"))
    return "Confira o e-mail digitado — o formato não foi aceito.";
  if (m.includes("for security purposes") || m.includes("rate limit") || m.includes("too many"))
    return "Muitas tentativas seguidas. Espere alguns segundos e tente de novo.";
  return mensagem;
}

// Cadastro do gestor de uma imobiliária/construtora já cadastrada no
// catálogo (criado pelo admin em /admin/catalogo). Ele escolhe a
// organização na hora do cadastro — sem convite, mesma filosofia
// self-service do corretor em /editar-perfil.
export default function CadastroGestorPage() {
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [verSenha, setVerSenha] = useState(false);
  const [organizacaoId, setOrganizacaoId] = useState("");
  const [organizacoes, setOrganizacoes] = useState<Organizacao[] | null>(null);
  const [aceitouTermos, setAceitouTermos] = useState(false);
  const [status, setStatus] = useState<
    "idle" | "loading" | "error" | "aguardando_confirmacao" | "vinculando" | "erro_vinculo" | "logado"
  >("idle");
  const [erro, setErro] = useState<string | null>(null);
  const [emailJaUsado, setEmailJaUsado] = useState(false);
  // Convite personalizado (link gerado em /admin/oportunidades-gestor,
  // ?org=<id>) — em vez do formulário genérico, mostra a organização e
  // a prova social (corretores que já usam) prontas, sem o gestor
  // precisar escolher nada na lista.
  const [organizacaoConvite, setOrganizacaoConvite] = useState<Organizacao | null>(null);
  const [corretoresDaOrganizacao, setCorretoresDaOrganizacao] = useState<number | null>(null);

  const primeiroCampo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    primeiroCampo.current?.focus();
    const supabase = createClient();
    const orgConvidadaId = new URLSearchParams(window.location.search).get("org");

    supabase
      .from("organizacoes_catalogo")
      .select("id, nome, tipo, cidade:cidade_id(nome, uf)")
      .order("nome", { ascending: true })
      .then(({ data, error }) => {
        if (error) return;
        const lista = (data ?? []) as unknown as Organizacao[];
        setOrganizacoes(lista);

        const convidada = orgConvidadaId ? lista.find((o) => o.id === orgConvidadaId) : null;
        if (convidada) {
          setOrganizacaoConvite(convidada);
          setOrganizacaoId(convidada.id);
          supabase
            .from("corretor_perfis")
            .select("profile_id", { count: "exact", head: true })
            .eq("organizacao_catalogo_id", convidada.id)
            .then(({ count }) => setCorretoresDaOrganizacao(count ?? 0));
        }
      });
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!nome.trim() || !EMAIL_OK.test(email.trim()) || senha.length < 6 || !organizacaoId) return;

    setStatus("loading");
    setErro(null);
    setEmailJaUsado(false);

    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password: senha,
      options: {
        emailRedirectTo: new URL("/auth/callback", window.location.origin).toString(),
        data: { role: "gestor", nome },
      },
    });

    if (error) {
      const traduzido = traduzErroAuth(error.message);
      setEmailJaUsado(traduzido.startsWith("Já existe uma conta"));
      setErro(traduzido);
      setStatus("error");
      return;
    }

    if (data.user && data.user.identities?.length === 0) {
      setEmailJaUsado(true);
      setErro("Já existe uma conta com esse e-mail.");
      setStatus("error");
      return;
    }

    setStatus(data.session ? "logado" : "aguardando_confirmacao");
  }

  async function vincularOrganizacao() {
    setStatus("vinculando");
    setErro(null);

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setErro("Sua sessão expirou durante a confirmação. Entre de novo para concluir o cadastro.");
      setStatus("erro_vinculo");
      return;
    }

    const { error } = await supabase.from("gestor_perfis").insert({
      profile_id: user.id,
      organizacao_catalogo_id: organizacaoId,
    });

    // 23505 (profile_id duplicado) só acontece se esta chamada já tinha
    // dado certo antes (ex.: o código de confirmação foi validado duas
    // vezes) — não é uma falha real, o vínculo já existe.
    if (error && error.code !== "23505") {
      setErro("Não foi possível vincular sua conta à organização. Tente de novo.");
      setStatus("erro_vinculo");
      return;
    }

    setStatus("logado");
  }

  if (
    status === "aguardando_confirmacao" ||
    status === "vinculando" ||
    status === "erro_vinculo" ||
    status === "logado"
  ) {
    return (
      <>
        <Nav active="/cadastro-gestor" />
        <div className="wrap">
          <div style={{ maxWidth: 480, margin: "64px auto" }}>
            <div className="card" style={{ textAlign: "center" }}>
              {status === "logado" && <div className="celebra-icone">✓</div>}
              <span className="badge badge-primary">Cadastro de gestor</span>
              <h1 style={{ fontSize: 22, margin: "12px 0 4px" }}>
                {status === "aguardando_confirmacao" && "Falta só confirmar seu e-mail"}
                {status === "vinculando" && "Confirmando seu cadastro…"}
                {status === "erro_vinculo" && "Quase lá"}
                {status === "logado" && "Tudo pronto!"}
              </h1>
              <p className="muted">
                {status === "aguardando_confirmacao" &&
                  `Enviamos um código de confirmação para ${email}.`}
                {status === "vinculando" && "Vinculando sua conta à organização…"}
                {status === "erro_vinculo" && erro}
                {status === "logado" && "Sua conta já está ativa."}
              </p>
              {status === "aguardando_confirmacao" && (
                <ConfirmarCodigoEmail email={email} onVerificado={vincularOrganizacao} />
              )}
              {status === "erro_vinculo" && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm mt-16"
                  onClick={vincularOrganizacao}
                >
                  Tentar de novo
                </button>
              )}
              {status === "logado" && (
                <Link href="/painel-gestor" className="btn btn-primary btn-sm mt-16">
                  Ir para o meu painel →
                </Link>
              )}
            </div>
          </div>
        </div>
        <Footer />
      </>
    );
  }

  return (
    <>
      <Nav active="/cadastro-gestor" />
      <div className="wrap">
        <div style={{ maxWidth: 480, margin: "48px auto" }}>
          <span className="eyebrow">Cadastro de gestor</span>
          <h1 style={{ fontSize: 28, margin: "8px 0 4px" }}>Acompanhe sua equipe de corretores</h1>
          <p className="muted">
            Para gestores de imobiliárias e construtoras já cadastradas na Rede Impulso.
          </p>

          {organizacaoConvite && (
            <div
              className="card mt-16"
              style={{ padding: "16px 20px", borderColor: "var(--primary)" }}
            >
              <p style={{ margin: 0, fontWeight: 600 }}>
                Você foi convidado a assumir o painel de {organizacaoConvite.nome}.
              </p>
              <p className="hint" style={{ margin: "4px 0 0" }}>
                {corretoresDaOrganizacao === null
                  ? "Carregando…"
                  : corretoresDaOrganizacao > 0
                    ? `${corretoresDaOrganizacao} corretor${corretoresDaOrganizacao === 1 ? "" : "es"} da sua equipe já usa${corretoresDaOrganizacao === 1 ? "" : "m"} a Rede Impulso — crie sua conta pra ver os agendamentos e leads deles.`
                    : "Crie sua conta pra começar a acompanhar os agendamentos e leads da sua equipe."}
              </p>
            </div>
          )}

          <form className="card mt-16" onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="nome">Nome completo</label>
              <input
                ref={primeiroCampo}
                type="text"
                id="nome"
                placeholder="Seu nome"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="organizacao">Imobiliária ou construtora</label>
              {organizacoes === null ? (
                <p className="hint">Carregando catálogo…</p>
              ) : (
                <select
                  id="organizacao"
                  value={organizacaoId}
                  onChange={(e) => setOrganizacaoId(e.target.value)}
                  required
                >
                  <option value="" disabled>
                    Selecione…
                  </option>
                  {organizacoes.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.nome} ({LABEL_TIPO[org.tipo]}
                      {org.cidade ? ` · ${org.cidade.nome}/${org.cidade.uf}` : ""})
                    </option>
                  ))}
                </select>
              )}
              {organizacoes?.length === 0 && (
                <p className="hint">
                  Nenhuma organização cadastrada ainda —{" "}
                  <Link href="/suporte" style={{ textDecoration: "underline" }}>
                    fale com a gente
                  </Link>{" "}
                  pra cadastrar a sua antes de criar sua conta de gestor.
                </p>
              )}
            </div>

            <div className="field">
              <label htmlFor="email">E-mail</label>
              <input
                type="email"
                id="email"
                placeholder="voce@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
              <p className="hint">Você vai receber um código de confirmação nesse endereço.</p>
            </div>

            <div className="field">
              <div className="flex between items-center" style={{ marginBottom: 6 }}>
                <label htmlFor="senha" style={{ marginBottom: 0 }}>
                  Senha
                </label>
                <button
                  type="button"
                  onClick={() => setVerSenha((v) => !v)}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    fontSize: 12,
                    fontWeight: 600,
                    color: "var(--primary-dark)",
                    cursor: "pointer",
                  }}
                >
                  {verSenha ? "Ocultar" : "Mostrar"}
                </button>
              </div>
              <input
                type={verSenha ? "text" : "password"}
                id="senha"
                placeholder="mínimo 6 caracteres"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                autoComplete="new-password"
                minLength={6}
                required
              />
            </div>

            <label className="flex items-center gap-8" style={{ fontSize: 13.5 }}>
              <input
                type="checkbox"
                checked={aceitouTermos}
                onChange={(e) => setAceitouTermos(e.target.checked)}
                required
              />
              <span>
                Li e aceito os{" "}
                <Link href="/termos-de-uso" target="_blank" style={{ textDecoration: "underline" }}>
                  Termos de Uso
                </Link>{" "}
                e a{" "}
                <Link href="/privacidade" target="_blank" style={{ textDecoration: "underline" }}>
                  Política de Privacidade
                </Link>
                .
              </span>
            </label>

            {erro && (
              <div className="mt-16" role="alert">
                <p className="hint" style={{ color: "var(--coral)" }}>
                  {erro}
                </p>
                {emailJaUsado && (
                  <Link href="/entrar" className="btn btn-outline btn-sm">
                    Entrar na conta
                  </Link>
                )}
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-block mt-16"
              disabled={status === "loading" || !aceitouTermos}
            >
              {status === "loading" ? "Enviando…" : "Criar cadastro de gestor"}
            </button>
          </form>

          <p className="muted" style={{ textAlign: "center", marginTop: 16 }}>
            Já tem conta?{" "}
            <Link href="/entrar" style={{ textDecoration: "underline" }}>
              Entrar
            </Link>
          </p>
        </div>
      </div>
      <Footer />
    </>
  );
}
