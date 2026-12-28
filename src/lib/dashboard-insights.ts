// Regras puras do dashboard do painel (sem banco, sem React), para poderem ser testadas.

export type DateRange = { gte: Date; lt: Date };

export type DashboardPeriod = "today" | "7d" | "30d" | "month" | "all" | "custom";

const DAY_MS = 24 * 60 * 60 * 1000;

export function trendPct(current: number, previous: number): number | null {
  if (!(previous > 0)) return null;
  return ((current - previous) / previous) * 100;
}

export type Comparison = { range: DateRange; label: string };

// Janela de comparação justa para cada período:
// - hoje: ontem, mas só até a mesma hora (comparar o dia parcial com o dia inteiro engana);
// - mês: o mês anterior, só com o mesmo número de dias já decorridos;
// - 7/30 dias e personalizado: o período imediatamente anterior, do mesmo tamanho.
export function comparisonRange(
  period: DashboardPeriod,
  range: DateRange | null,
  now: Date
): Comparison | null {
  if (!range || period === "all") return null;

  if (period === "today") {
    const elapsed = Math.max(0, Math.min(now.getTime(), range.lt.getTime()) - range.gte.getTime());
    const gte = new Date(range.gte.getTime() - DAY_MS);
    return { range: { gte, lt: new Date(gte.getTime() + elapsed) }, label: "ontem até a mesma hora" };
  }

  if (period === "month") {
    // gte é a meia-noite de São Paulo do dia 1 (03:00 UTC), então os getters UTC dão o mês certo.
    const prevStart = new Date(
      Date.UTC(range.gte.getUTCFullYear(), range.gte.getUTCMonth() - 1, 1, 3, 0, 0, 0)
    );
    const duration = range.lt.getTime() - range.gte.getTime();
    const prevEnd = new Date(Math.min(prevStart.getTime() + duration, range.gte.getTime()));
    return { range: { gte: prevStart, lt: prevEnd }, label: "mesmo período do mês anterior" };
  }

  const duration = range.lt.getTime() - range.gte.getTime();
  const days = Math.max(1, Math.round(duration / DAY_MS));
  return {
    range: { gte: new Date(range.gte.getTime() - duration), lt: new Date(range.gte) },
    label: days === 1 ? "dia anterior" : `${days} dias anteriores`,
  };
}

export type FunnelCounts = {
  visitors: number;
  products: number;
  carts: number;
  checkouts: number;
  orders: number;
};

export type FunnelRates = {
  visitToProduct: number | null;
  productToCart: number | null;
  cartToCheckout: number | null;
  checkoutToOrder: number | null;
};

function rate(part: number, base: number): number | null {
  if (!(base > 0)) return null;
  // Eventos de etapas diferentes podem não fechar exatamente; nunca passa de 100%.
  return Math.min(100, (part / base) * 100);
}

export function funnelRates(f: FunnelCounts): FunnelRates {
  return {
    visitToProduct: rate(f.products, f.visitors),
    productToCart: rate(f.carts, f.products),
    cartToCheckout: rate(f.checkouts, f.carts),
    checkoutToOrder: rate(f.orders, f.checkouts),
  };
}

// Limiares do alerta de funil: só alerta com base mínima de produtos vistos e taxa baixa.
export const FUNNEL_MIN_PRODUCT_VIEWERS = 30;
export const FUNNEL_LOW_CART_RATE = 5;

export function hasCartLeak(f: FunnelCounts): boolean {
  const r = visibleFunnelRates(f).productToCart;
  return f.products >= FUNNEL_MIN_PRODUCT_VIEWERS && r !== null && r < FUNNEL_LOW_CART_RATE;
}

// Abaixo disto, percentuais e rankings de visitantes são ruído: mostra-se só a contagem.
export const MIN_SAMPLE_VISITORS = 10;

export function isSmallSample(visitors: number): boolean {
  return visitors < MIN_SAMPLE_VISITORS;
}

export const SMALL_SAMPLE_NOTE = `Amostra pequena (menos de ${MIN_SAMPLE_VISITORS} visitantes): só contagens, sem percentuais nem ranking.`;

export function visibleFunnelRates(f: FunnelCounts): FunnelRates {
  if (isSmallSample(f.visitors)) {
    return { visitToProduct: null, productToCart: null, cartToCheckout: null, checkoutToOrder: null };
  }
  return funnelRates(f);
}

// Conversão do catálogo (pedidos ÷ visitantes); null quando a amostra é pequena ou não há visita.
export function catalogConversionPct(f: FunnelCounts): number | null {
  if (isSmallSample(f.visitors) || !(f.visitors > 0)) return null;
  return Math.min(100, (f.orders / f.visitors) * 100);
}

export type ActionTone = "risk" | "warn" | "todo";

export type ActionItem = {
  id: string;
  tone: ActionTone;
  // Rótulo curto da etiqueta (ex.: "Receita", "Risco", "CRM").
  badge: string;
  title: string;
  detail: string;
  href: string;
  cta: string;
};

export type ActionInput = {
  pendingOrders: number;
  // Checkouts do catálogo que não viraram pedido e ainda não foram trabalhados no CRM.
  recoverableCheckouts: number;
  // Clientes com compra há 60+ dias, sem compra recente e sem follow-up pendente.
  reactivationCustomers: number;
  outOfStockActive: number;
  outOfStockWithViews: number;
  funnel: FunnelCounts;
  // % da receita vendida que tem custo cadastrado; null quando não houve venda no período.
  costCoverage: number | null;
  // Período selecionado no dashboard; a ação do gargalo abre a análise no mesmo período.
  period?: "today" | "7d" | "30d" | "month" | "all" | "custom";
};

// A tela de Análise só conhece os períodos fixos; intervalo personalizado cai em 7 dias.
export function analysisHref(period: ActionInput["period"], section?: string): string {
  const value = !period || period === "custom" ? "7d" : period;
  return `/admin/analise?period=${value}${section ? `#${section}` : ""}`;
}

export const CHECKOUT_LABEL = "Checkouts que não concluíram";
export const CHECKOUT_WINDOW_NOTE = "Fila atual, sem limite de data (a lista mostra até 100, os mais recentes primeiro).";

export const COST_COVERAGE_MIN = 80;

function plural(n: number, one: string, many: string) {
  return n === 1 ? one : many;
}

function fmtPct(value: number) {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

const TONE_ORDER: Record<ActionTone, number> = { risk: 0, warn: 1, todo: 2 };

// Só entra o que pede uma decisão. Sem pendência, a lista fica vazia (a tela mostra "tudo em dia").
export function buildActionItems(input: ActionInput): ActionItem[] {
  const items: ActionItem[] = [];

  if (input.pendingOrders > 0) {
    const n = input.pendingOrders;
    items.push({
      id: "pedidos-pendentes",
      tone: "risk",
      badge: "Risco",
      title: `${n} ${plural(n, "pedido pendente", "pedidos pendentes")}`,
      detail: "Cliente esperando resposta ou separação. Quanto antes avançar, menor o risco de cancelar.",
      href: "/admin/pedidos?status=pending",
      cta: "Ver pedidos",
    });
  }

  if (input.recoverableCheckouts > 0) {
    const n = input.recoverableCheckouts;
    items.push({
      id: "checkouts-recuperaveis",
      tone: "risk",
      badge: "Receita",
      title: `Recuperar ${n} ${plural(n, "checkout que não concluiu", "checkouts que não concluíram")} (fila atual)`,
      detail:
        "Quem chegou ao checkout já decidiu comprar; nome, WhatsApp e carrinho estão salvos. Antes de chamar, confira duplicidades e contatos de teste.",
      href: "/admin/crm/oportunidades#checkouts",
      cta: "Abrir lista",
    });
  }

  if (input.outOfStockActive > 0) {
    const n = input.outOfStockActive;
    const views = input.outOfStockWithViews;
    items.push({
      id: "sem-estoque",
      tone: "risk",
      badge: "Risco",
      title: `${n} ${plural(n, "produto sem estoque ainda aparece", "produtos sem estoque ainda aparecem")} no catálogo`,
      detail:
        views > 0
          ? `${views} ${plural(views, "deles recebeu visita", "deles receberam visita")} no período: visita que não pode virar compra. Reponha ou tire do ar.`
          : "Nenhum deles teve visita no período. Dá para tirar do ar sem perder venda ou repor os que a cliente procura.",
      href: "/admin/produtos?status=ATIVO_INDISPONIVEL",
      cta: "Ver produtos",
    });
  }

  if (hasCartLeak(input.funnel)) {
    const f = input.funnel;
    const r = visibleFunnelRates(f).productToCart ?? 0;
    items.push({
      id: "funil-carrinho",
      tone: "warn",
      badge: "Gargalo",
      title: `Só ${f.carts} de ${f.products} ${plural(f.products, "visitante que viu", "visitantes que viram")} produto chegou ao carrinho`,
      detail: `${fmtPct(r)}% passaram de produto para carrinho. Hipóteses: preço, foto, estoque e clareza de retirada/entrega na página do produto.`,
      href: analysisHref(input.period, "jornada"),
      cta: input.period === "custom" ? "Ver análise (7 dias)" : "Ver análise",
    });
  }

  if (input.reactivationCustomers > 0) {
    const n = input.reactivationCustomers;
    items.push({
      id: "reativacao",
      tone: "warn",
      badge: "CRM",
      title: `Reativar ${n} ${plural(n, "cliente", "clientes")} há 60+ dias sem comprar`,
      detail: "Lista pronta no CRM, com o que cada uma já comprou. Cliente que já comprou converte mais barato que visita nova.",
      href: "/admin/crm/oportunidades#reativacao",
      cta: "Abrir lista",
    });
  }

  if (input.costCoverage !== null && input.costCoverage < COST_COVERAGE_MIN) {
    items.push({
      id: "custos",
      tone: "todo",
      badge: "Dado",
      title: `Custos cobrem só ${fmtPct(input.costCoverage)}% da receita vendida`,
      detail: "Sem o custo dos produtos, a margem e o lucro mostrados não representam a loja toda.",
      href: "/admin/produtos/custos",
      cta: "Cadastrar custos",
    });
  }

  return items.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
}

export function isTechnicalOrigin(origin: string | null | undefined): boolean {
  const normalized = origin?.trim().toLowerCase() ?? "";
  return normalized.includes("vercel") || normalized.includes("preview");
}

const SOURCE_LABELS: Record<string, string> = {
  direto: "Direto",
  instagram: "Instagram",
  facebook: "Facebook",
  whatsapp: "WhatsApp",
  google: "Google (orgânico)",
  google_ads: "Google Ads",
  tiktok: "TikTok",
};

export function sourceLabel(origin: string | null | undefined): string {
  const key = origin?.trim().toLowerCase();
  if (!key) return "Não identificada";
  return SOURCE_LABELS[key] ?? key;
}

export type SourceEvent = { event: string; sessionId: string; origin: string | null };

export type SourceRow = {
  source: string;
  label: string;
  visitors: number;
  orders: number;
  conversion: number | null;
};

// Visitas e pedidos por origem, contando sessões únicas. A origem da sessão é a primeira
// informada em qualquer evento dela; origens técnicas (preview/vercel) ficam de fora.
export function trafficBySource(events: SourceEvent[]): SourceRow[] {
  const originBySession = new Map<string, string | null>();
  for (const e of events) {
    const current = originBySession.get(e.sessionId);
    if (current === undefined || (current === null && e.origin)) {
      originBySession.set(e.sessionId, e.origin?.trim().toLowerCase() || null);
    }
  }

  const visitors = new Map<string, Set<string>>();
  const orders = new Map<string, Set<string>>();
  for (const e of events) {
    const origin = originBySession.get(e.sessionId) ?? null;
    if (isTechnicalOrigin(origin)) continue;
    const key = origin ?? "";
    if (e.event === "page_view") {
      if (!visitors.has(key)) visitors.set(key, new Set());
      visitors.get(key)!.add(e.sessionId);
    }
    if (e.event === "order_created") {
      if (!orders.has(key)) orders.set(key, new Set());
      orders.get(key)!.add(e.sessionId);
    }
  }

  const keys = new Set([...visitors.keys(), ...orders.keys()]);
  return Array.from(keys)
    .map((key) => {
      const v = visitors.get(key)?.size ?? 0;
      const o = orders.get(key)?.size ?? 0;
      return {
        source: key,
        label: sourceLabel(key),
        visitors: v,
        orders: o,
        conversion: v > 0 ? Math.min(100, (o / v) * 100) : null,
      };
    })
    .sort((a, b) => b.visitors - a.visitors || b.orders - a.orders);
}

export type ViewEvent = { productId: string | null; sessionId: string };

// Quantidade de visitantes (sessões únicas) por produto visto.
export function viewersByProduct(views: ViewEvent[]): Map<string, number> {
  const sessions = new Map<string, Set<string>>();
  for (const v of views) {
    if (!v.productId) continue;
    if (!sessions.has(v.productId)) sessions.set(v.productId, new Set());
    sessions.get(v.productId)!.add(v.sessionId);
  }
  const result = new Map<string, number>();
  for (const [productId, set] of sessions) result.set(productId, set.size);
  return result;
}

// Produtos que receberam visita e não venderam nada no período.
export function viewedWithoutSale(
  viewers: Map<string, number>,
  soldProductIds: Set<string>,
  limit = 5
): { productId: string; viewers: number }[] {
  return Array.from(viewers.entries())
    .filter(([productId]) => !soldProductIds.has(productId))
    .map(([productId, count]) => ({ productId, viewers: count }))
    .sort((a, b) => b.viewers - a.viewers || a.productId.localeCompare(b.productId))
    .slice(0, limit);
}

// Ordena por demanda (visitantes), do maior para o menor; empate por nome.
export function rankByDemand<T extends { id: string; name: string }>(
  items: T[],
  viewers: Map<string, number>
): (T & { viewers: number })[] {
  return items
    .map((item) => ({ ...item, viewers: viewers.get(item.id) ?? 0 }))
    .sort((a, b) => b.viewers - a.viewers || a.name.localeCompare(b.name, "pt-BR"));
}
