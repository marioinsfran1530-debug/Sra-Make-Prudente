export type StockStatus = "DISPONIVEL" | "ULTIMAS" | "INDISPONIVEL";

// Regra única do plano (seção 5): o rótulo de estoque é sempre CALCULADO
// a partir da quantidade — nunca digitado manualmente pelo admin.
export function computeStockStatus(qty: number): StockStatus {
  if (qty <= 0) return "INDISPONIVEL";
  if (qty <= 5) return "ULTIMAS";
  return "DISPONIVEL";
}

// Estoque exibido no card do produto: se houver variantes ativas, usa a
// mais favorável entre elas; senão usa o stockQty do próprio produto.
export function productStockStatus(product: {
  stockQty: number;
  variants?: { stockQty: number; active: boolean }[];
}): StockStatus {
  if (product.variants && product.variants.length > 0) {
    const activeVariants = product.variants.filter((v) => v.active);
    if (activeVariants.length === 0) return "INDISPONIVEL";
    const best = Math.max(...activeVariants.map((v) => v.stockQty));
    return computeStockStatus(best);
  }
  return computeStockStatus(product.stockQty);
}

export const STOCK_LABEL: Record<StockStatus, string> = {
  DISPONIVEL: "Disponível",
  ULTIMAS: "Últimas unidades",
  INDISPONIVEL: "Indisponível",
};

// Estoque efetivo de um produto no ADMIN: se houver variantes ativas, soma o
// estoque delas (o stockQty do produto-pai não é confiável nesses casos);
// senão usa o stockQty do próprio produto. Dashboard e lista usam SEMPRE esta regra.
export function effectiveStockQty(product: {
  stockQty: number;
  variants?: { stockQty: number; active: boolean }[];
}): number {
  const active = (product.variants ?? []).filter((v) => v.active);
  if (active.length > 0) return active.reduce((sum, v) => sum + v.stockQty, 0);
  return product.stockQty;
}

// Situações de estoque que só valem para produtos ATIVOS (usadas pelo dashboard).
export type ActiveStockFilter = "ATIVO_INDISPONIVEL" | "ATIVO_ULTIMAS";

export function matchesActiveStockFilter(
  filter: string,
  product: { active: boolean },
  effectiveQty: number
): boolean {
  if (!product.active) return false;
  const status = computeStockStatus(effectiveQty);
  if (filter === "ATIVO_INDISPONIVEL") return status === "INDISPONIVEL";
  if (filter === "ATIVO_ULTIMAS") return status === "ULTIMAS";
  return false;
}
