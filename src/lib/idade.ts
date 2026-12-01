const IDADE_MINIMA = 18;

// Maior data de nascimento aceitável (hoje menos 18 anos), no formato
// yyyy-mm-dd exigido pelo atributo `max` de <input type="date">.
//
// "Hoje" precisa ser o de Brasília, não o do fuso do PROCESSO (UTC na
// Vercel) — sem isso, entre 21h e 23h59 (horário de Brasília) o
// servidor já está no dia seguinte em UTC, e o limite de idade ficava
// 1 dia mais permissivo do que devia nessa janela (mesma classe de bug
// que diaBrasilia(), em src/lib/data.ts, existe pra evitar).
export function dataMaximaNascimento(): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const pegar = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value ?? "0");
  const anoLimite = pegar("year") - IDADE_MINIMA;
  return `${String(anoLimite).padStart(4, "0")}-${String(pegar("month")).padStart(2, "0")}-${String(pegar("day")).padStart(2, "0")}`;
}

// Mesma regra do constraint `profiles_maior_idade` no banco — checa no
// cliente antes de chamar signUp()/update() para dar feedback na hora,
// mas o banco é quem garante de verdade (ver migração 0040).
export function ehMaiorDeIdade(dataNascimentoIso: string): boolean {
  if (!dataNascimentoIso) return false;
  const nascimento = new Date(dataNascimentoIso + "T00:00:00");
  if (Number.isNaN(nascimento.getTime())) return false;
  return nascimento <= new Date(dataMaximaNascimento() + "T00:00:00");
}
