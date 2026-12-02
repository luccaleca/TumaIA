"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Detalhes da marca ficam na aba Empresa > Marca (mesmo formulário).
 * Mantém a rota para links antigos.
 */
export default function MarcaDetalhesPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/painel/empresa?tab=marca");
  }, [router]);

  return (
    <main className="rounded-xl border border-border bg-background p-6 text-sm text-muted-foreground">
      Abrindo a aba Marca…
    </main>
  );
}
