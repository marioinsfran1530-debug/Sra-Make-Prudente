// Retirada ou entrega da venda lançada no balcão (Nova venda). Usa a coluna deliveryType que o pedido já tem.
export const COUNTER_SALE_DELIVERY_OPTIONS = [
  { value: "RETIRADA", label: "Retirada / balcão" },
  { value: "ENTREGA", label: "Entrega" },
] as const;

export type CounterSaleDelivery = (typeof COUNTER_SALE_DELIVERY_OPTIONS)[number]["value"];

export function isCounterSaleDelivery(value: unknown): value is CounterSaleDelivery {
  return value === "RETIRADA" || value === "ENTREGA";
}

// Vendas antigas e pedidos convertidos não informam o campo: seguem como retirada, como era antes.
export function normalizeCounterSaleDelivery(value: unknown): CounterSaleDelivery {
  return isCounterSaleDelivery(value) ? value : "RETIRADA";
}
