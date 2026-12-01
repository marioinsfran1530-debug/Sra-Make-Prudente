import { revalidateTag } from "next/cache";

export const CATALOG_TAG = "catalog";

// Chamado pelas rotas do painel depois de mudar produto, preço, promoção ou dados da loja:
// o cache compartilhado do catálogo expira na hora e a próxima visita já lê o dado novo.
export function invalidateCatalog() {
  try {
    revalidateTag(CATALOG_TAG, { expire: 0 });
  } catch {
    // Sem contexto de requisição (ex.: scripts) não há o que invalidar; o prazo de 5 min vale.
  }
}
