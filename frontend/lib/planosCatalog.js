/** Catálogo espelhado da landing — usado no checkout simulado e na Conta. */
export const PLANOS_CATALOG = {
  basic: {
    id: "basic",
    nome: "Basic",
    preco: "R$ 79,90",
    precoNumero: 79.9,
    texto: "Ideal para quem está começando a estruturar as redes sociais.",
    destaques: ["1 empresa", "50 produtos", "30 fotos/mês"],
  },
  plus: {
    id: "plus",
    nome: "Plus",
    preco: "R$ 129,90",
    precoNumero: 129.9,
    texto: "Automação completa para quem quer presença digital diária.",
    destaques: ["3 empresas", "500 produtos", "50 fotos/mês"],
  },
  pro: {
    id: "pro",
    nome: "Pro",
    preco: "R$ 349,90",
    precoNumero: 349.9,
    texto: "Para quem cuida de várias empresas, como pequenas agências, em um só plano.",
    destaques: ["Até 10 empresas", "1.200 produtos", "100 fotos/mês"],
  },
};

export function normalizePlanoId(value) {
  const id = String(value || "")
    .trim()
    .toLowerCase();
  return PLANOS_CATALOG[id] ? id : null;
}

export function planoById(value) {
  const id = normalizePlanoId(value);
  return id ? PLANOS_CATALOG[id] : null;
}
