// Promoções em lote (lógica pura, para ser testada).
//
// A promoção de um produto é o campo `promoPrice` do cadastro: preço promocional menor
// que o preço normal. Esta tela só permite mexer em vários produtos de uma vez.

export const MAX_PROMOTION_ITEMS = 200;

// "14,99", "14.99", "R$ 14,99", "1.234,56" → número; texto inválido ou zero → null.
export function parseMoney(text: string): number | null {
  const cleaned = text.replace(/[^\d,.-]/g, "").trim();
  if (!cleaned || cleaned.includes("-")) return null;
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
}

export function formatMoneyInput(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

// Preço com desconto percentual, arredondado ao centavo. Percentual fora de 0–100 → null.
export function priceFromPercent(price: number, percent: number): number | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  if (!Number.isFinite(percent) || percent <= 0 || percent >= 100) return null;
  const value = Math.round(price * (1 - percent / 100) * 100) / 100;
  return value > 0 ? value : null;
}

export function discountPercent(price: number, promoPrice: number): number {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(promoPrice)) return 0;
  return Math.round((1 - promoPrice / price) * 100);
}

// Mensagem de erro, ou null quando o preço promocional é válido para o preço normal.
export function promoPriceError(price: number, promoPrice: number | null): string | null {
  if (promoPrice === null) return "Informe o preço promocional.";
  if (!Number.isFinite(promoPrice) || promoPrice <= 0) return "O preço promocional deve ser maior que zero.";
  if (promoPrice >= price) return "O preço promocional deve ser menor que o preço normal.";
  return null;
}

export type PromotionItem = { productId: string; promoPrice: number | null };

// Valida o corpo da API: lista de { productId, promoPrice } (null encerra a promoção).
export function parsePromotionItems(
  body: unknown
): { items: PromotionItem[]; error?: undefined } | { items?: undefined; error: string } {
  const raw = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(raw) || raw.length === 0) return { error: "Informe ao menos um produto." };
  if (raw.length > MAX_PROMOTION_ITEMS) {
    return { error: `Envie no máximo ${MAX_PROMOTION_ITEMS} produtos por vez.` };
  }

  const items: PromotionItem[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const productId = (entry as { productId?: unknown } | null)?.productId;
    const promoPrice = (entry as { promoPrice?: unknown } | null)?.promoPrice;
    if (typeof productId !== "string" || !productId) return { error: "Produto inválido na lista." };
    if (seen.has(productId)) return { error: "Há um produto repetido na lista." };
    seen.add(productId);
    if (promoPrice === null) {
      items.push({ productId, promoPrice: null });
    } else if (typeof promoPrice === "number" && Number.isFinite(promoPrice) && promoPrice > 0) {
      items.push({ productId, promoPrice: Math.round(promoPrice * 100) / 100 });
    } else {
      return { error: "Há um preço promocional inválido na lista." };
    }
  }
  return { items };
}
