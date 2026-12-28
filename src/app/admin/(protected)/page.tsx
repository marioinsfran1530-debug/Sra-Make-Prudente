import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/admin-auth";
import { computeStockStatus, effectiveStockQty } from "@/lib/stock";
import { salesChannelLabel } from "@/lib/sales-channel";
import { money } from "@/lib/money";
import { dayContext, formatClock, formatRangeDates, shortCustomerName } from "@/lib/dashboard-context";
import {
  buildActionItems,
  catalogConversionPct,
  comparisonRange,
  MIN_SAMPLE_VISITORS,
  isTechnicalOrigin,
  rankByDemand,
  trafficBySource,
  trendPct,
  viewedWithoutSale,
  viewersByProduct,
  type DashboardPeriod,
} from "@/lib/dashboard-insights";
import {
  ActionsPanel,
  FunnelPanel,
  KpiCard,
  MetricsGlossary,
  OpportunitiesPanel,
  SectionTitle,
  StockPanel,
  TrafficPanel,
  pctText,
  type KpiComparison,
} from "@/components/admin/DashboardParts";

const STATUS_LABEL: Record<string, string> = {
  NOVO: "Novo",
  EM_CONFIRMACAO: "Em confirmação",
  CONFIRMADO: "Confirmado",
  SEPARANDO: "Separando",
  PRONTO_RETIRADA: "Pronto para retirada",
  SAIU_ENTREGA: "Saiu para entrega",
  FINALIZADO: "Finalizado",
  CANCELADO: "Cancelado",
};

const PENDING_STATUSES = [
  "NOVO",
  "EM_CONFIRMACAO",
  "CONFIRMADO",
  "SEPARANDO",
  "PRONTO_RETIRADA",
  "SAIU_ENTREGA",
] as const;

const FUNNEL_EVENTS = [
  "page_view",
  "product_view",
  "add_to_cart",
  "begin_checkout",
  "order_created",
] as const;

type Period = "today" | "7d" | "30d" | "month" | "all";

type DateRange = {
  gte: Date;
  lt: Date;
};

const PERIODS: { value: Period; label: string }[] = [
  { value: "today", label: "Hoje" },
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "month", label: "Este mês" },
  { value: "all", label: "Todo período" },
];

function getSaoPauloDateParts() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

function saoPauloMidnightUtc(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month - 1, day, 3, 0, 0, 0));
}

function parseDateInput(value?: string) {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const test = new Date(Date.UTC(year, month - 1, day));
  if (
    test.getUTCFullYear() !== year ||
    test.getUTCMonth() !== month - 1 ||
    test.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function getCustomRange(from?: string, to?: string): DateRange | null {
  const startParts = parseDateInput(from);
  const endParts = parseDateInput(to);
  if (!startParts || !endParts) return null;

  const gte = saoPauloMidnightUtc(startParts.year, startParts.month, startParts.day);
  const endStart = saoPauloMidnightUtc(endParts.year, endParts.month, endParts.day);
  if (gte.getTime() > endStart.getTime()) return null;

  const lt = new Date(endStart);
  lt.setUTCDate(lt.getUTCDate() + 1);
  return { gte, lt };
}

function getPeriodRange(period: Period): DateRange | null {
  if (period === "all") return null;
  const { year, month, day } = getSaoPauloDateParts();
  const todayStart = saoPauloMidnightUtc(year, month, day);
  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);

  if (period === "today") return { gte: todayStart, lt: tomorrowStart };
  if (period === "7d" || period === "30d") {
    const start = new Date(todayStart);
    start.setUTCDate(start.getUTCDate() - (period === "7d" ? 6 : 29));
    return { gte: start, lt: tomorrowStart };
  }
  return { gte: saoPauloMidnightUtc(year, month, 1), lt: tomorrowStart };
}

// Relógio isolado em funções fora do componente (a regra react-hooks/purity não aceita Date.now() direto no render).
function currentTime() {
  return new Date();
}

function daysAgo(days: number) {
  return new Date(currentTime().getTime() - days * 24 * 60 * 60 * 1000);
}

function formatDateInput(value?: string) {
  const parts = parseDateInput(value);
  if (!parts) return "";
  return `${String(parts.day).padStart(2, "0")}/${String(parts.month).padStart(2, "0")}/${parts.year}`;
}

function ordersHref(status: string, period: Period, custom: boolean) {
  if (custom) return `/admin/pedidos?status=${encodeURIComponent(status)}`;
  return `/admin/pedidos?status=${encodeURIComponent(status)}&period=${period}`;
}

function analysisProductsHref(period: Period, custom: boolean) {
  return `/admin/analise/produtos?period=${custom ? "7d" : period}`;
}

function comparisonOf(
  label: string | null,
  current: number,
  previous: number | null,
  format: (value: number) => string,
  emptyText: string
): KpiComparison | null {
  if (label === null || previous === null) return null;
  if (!(previous > 0)) return { label, previousText: emptyText, trend: null };
  return { label, previousText: format(previous), trend: trendPct(current, previous) };
}

const OUT_OF_STOCK_LIST_SIZE = 8;

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ period?: string; from?: string; to?: string }>;
}) {
  const session = await getAdminSession();
  if (!session) return null;

  const params = searchParams ? await searchParams : undefined;
  const requestedPeriod = params?.period;
  const period: Period = PERIODS.some((item) => item.value === requestedPeriod)
    ? (requestedPeriod as Period)
    : "today";

  const customRange = getCustomRange(params?.from, params?.to);
  const isCustom = Boolean(customRange);
  const range = customRange ?? getPeriodRange(period);
  const comparison = comparisonRange((isCustom ? "custom" : period) as DashboardPeriod, range, currentTime());
  const previousRange = comparison?.range ?? null;
  const finalizedDateFilter = range ? { updatedAt: range } : {};
  const canceledDateFilter = range ? { updatedAt: range } : {};
  const pendingDateFilter = range ? { createdAt: range } : {};
  const analyticsDateFilter = range ? { createdAt: range } : {};

  const sixtyDaysAgo = daysAgo(60);

  const [
    activeProducts,
    productsWithCost,
    recoverableCheckouts,
    reactivationCustomers,
    activeStockRows,
    allPendingCount,
    recentOrders,
    finalizedOrders,
    previousFinalized,
    previousVisitEvents,
    pendingOrders,
    canceledOrders,
    funnelEvents,
  ] = await Promise.all([
    prisma.product.count({ where: { active: true } }),
    prisma.product.count({ where: { active: true, costPrice: { not: null } } }),
    // Mesmas regras da tela CRM → Oportunidades, só que contando em vez de listar.
    prisma.crmLead.count({ where: { source: "catalogo_checkout", stage: "NOVO" } }),
    prisma.customer.count({
      where: {
        orders: { some: { status: "FINALIZADO", createdAt: { lte: sixtyDaysAgo } } },
        NOT: { orders: { some: { status: "FINALIZADO", createdAt: { gt: sixtyDaysAgo } } } },
        followUps: { none: { status: "PENDENTE" } },
      },
    }),
    // Mesma regra da lista de produtos: soma das variantes ativas, senão o estoque do produto.
    prisma.product.findMany({
      where: { active: true },
      select: {
        id: true,
        name: true,
        stockQty: true,
        variants: { where: { active: true }, select: { stockQty: true, active: true } },
      },
    }),
    prisma.order.count({ where: { status: { in: [...PENDING_STATUSES] } } }),
    prisma.order.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        number: true,
        customerName: true,
        status: true,
        total: true,
        channel: true,
        origin: true,
        createdAt: true,
      },
    }),
    prisma.order.findMany({
      where: { status: "FINALIZADO", ...finalizedDateFilter },
      select: {
        id: true,
        total: true,
        channel: true,
        origin: true,
        items: {
          select: {
            productId: true,
            name: true,
            brand: true,
            qty: true,
            subtotal: true,
            unitCost: true,
          },
        },
      },
    }),
    previousRange
      ? prisma.order.findMany({
          where: { status: "FINALIZADO", updatedAt: previousRange },
          select: {
            total: true,
            items: { select: { qty: true, subtotal: true, unitCost: true } },
          },
        })
      : Promise.resolve(null),
    previousRange
      ? prisma.analyticsEvent.findMany({
          where: { createdAt: previousRange, event: { in: ["page_view", "order_created"] } },
          distinct: ["event", "sessionId"],
          select: { event: true, sessionId: true, origin: true },
        })
      : Promise.resolve(null),
    prisma.order.aggregate({
      where: { status: { in: [...PENDING_STATUSES] }, ...pendingDateFilter },
      _sum: { total: true },
      _count: { id: true },
    }),
    prisma.order.aggregate({
      where: { status: "CANCELADO", ...canceledDateFilter },
      _sum: { total: true },
      _count: { id: true },
    }),
    prisma.analyticsEvent.findMany({
      where: {
        ...analyticsDateFilter,
        event: { in: [...FUNNEL_EVENTS] },
      },
      distinct: ["event", "sessionId", "productId"],
      select: {
        event: true,
        sessionId: true,
        productId: true,
        origin: true,
      },
    }),
  ]);

  const soldValue = finalizedOrders.reduce((sum, order) => sum + Number(order.total), 0);
  const finalizedCount = finalizedOrders.length;
  const pendingValue = Number(pendingOrders._sum.total ?? 0);
  const canceledValue = Number(canceledOrders._sum.total ?? 0);
  const pendingCount = pendingOrders._count.id;
  const canceledCount = canceledOrders._count.id;
  const averageTicket = finalizedCount > 0 ? soldValue / finalizedCount : 0;

  let totalUnits = 0;
  let revenueWithCost = 0;
  let knownCost = 0;
  const productMap = new Map<
    string,
    { productId: string; name: string; brand: string; units: number; revenue: number }
  >();
  const brandMap = new Map<string, { units: number; revenue: number }>();
  const channelMap = new Map<string, { orders: number; revenue: number }>();

  for (const order of finalizedOrders) {
    const channel = salesChannelLabel(order.channel, order.origin);
    const channelStats = channelMap.get(channel) ?? { orders: 0, revenue: 0 };
    channelStats.orders += 1;
    channelStats.revenue += Number(order.total);
    channelMap.set(channel, channelStats);

    for (const item of order.items) {
      const subtotal = Number(item.subtotal);
      totalUnits += item.qty;

      const current = productMap.get(item.productId) ?? {
        productId: item.productId,
        name: item.name,
        brand: item.brand?.trim() || "Sem marca",
        units: 0,
        revenue: 0,
      };
      current.units += item.qty;
      current.revenue += subtotal;
      productMap.set(item.productId, current);

      const brand = item.brand?.trim() || "Sem marca";
      const brandStats = brandMap.get(brand) ?? { units: 0, revenue: 0 };
      brandStats.units += item.qty;
      brandStats.revenue += subtotal;
      brandMap.set(brand, brandStats);

      if (item.unitCost !== null) {
        revenueWithCost += subtotal;
        knownCost += Number(item.unitCost) * item.qty;
      }
    }
  }

  const basketSize = finalizedCount > 0 ? totalUnits / finalizedCount : 0;
  const costCoverage = soldValue > 0 ? (revenueWithCost / soldValue) * 100 : null;
  const grossProfitKnown = revenueWithCost - knownCost;
  const grossMarginKnown = revenueWithCost > 0 ? (grossProfitKnown / revenueWithCost) * 100 : 0;

  // Período de comparação (mesma janela justa em receita, pedidos, lucro e conversão).
  let previousSold: number | null = null;
  let previousProfit: number | null = null;
  let previousTicket: number | null = null;
  if (previousFinalized) {
    const count: number = previousFinalized.length;
    const sold: number = previousFinalized.reduce(
      (sum: number, order: { total: unknown }) => sum + Number(order.total),
      0
    );
    previousSold = sold;
    previousTicket = count > 0 ? sold / count : 0;
    let prevRevenueWithCost = 0;
    let prevKnownCost = 0;
    for (const order of previousFinalized) {
      for (const item of order.items) {
        if (item.unitCost !== null) {
          prevRevenueWithCost += Number(item.subtotal);
          prevKnownCost += Number(item.unitCost) * item.qty;
        }
      }
    }
    previousProfit = prevRevenueWithCost - prevKnownCost;
  }

  let previousConversion: number | null = null;
  if (previousVisitEvents) {
    const visitors = new Set<string>();
    const orderSessions = new Set<string>();
    for (const event of previousVisitEvents) {
      if (isTechnicalOrigin(event.origin)) continue;
      if (event.event === "page_view") visitors.add(event.sessionId);
      if (event.event === "order_created") orderSessions.add(event.sessionId);
    }
    previousConversion = visitors.size >= MIN_SAMPLE_VISITORS ? Math.min(100, (orderSessions.size / visitors.size) * 100) : null;
  }

  const activeStock = activeStockRows.map((product) => ({
    id: product.id,
    name: product.name,
    stockQty: effectiveStockQty(product),
  }));
  const lowStock = activeStock.filter((product) => computeStockStatus(product.stockQty) === "ULTIMAS").length;
  const outOfStockProducts = activeStock.filter((product) => computeStockStatus(product.stockQty) === "INDISPONIVEL");

  const rawTopProducts = Array.from(productMap.values())
    .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
    .slice(0, 5);

  const topProductIds = rawTopProducts.map((item) => item.productId);
  const currentTopStock = topProductIds.length
    ? await prisma.product.findMany({
        where: { id: { in: topProductIds } },
        select: { id: true, stockQty: true, variants: { where: { active: true }, select: { stockQty: true, active: true } } },
      })
    : [];
  const stockMap = new Map(currentTopStock.map((product) => [product.id, effectiveStockQty(product)]));

  const topProducts = rawTopProducts.map((item) => ({
    ...item,
    stockQty: stockMap.get(item.productId) ?? null,
  }));

  const topBrands = Array.from(brandMap.entries())
    .map(([brand, stats]) => ({ brand, ...stats }))
    .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
    .slice(0, 4);

  const channels = Array.from(channelMap.entries())
    .map(([channel, stats]) => ({ channel, ...stats }))
    .sort((a, b) => b.revenue - a.revenue);

  // Funil: visitantes únicos (sessões) por etapa; origens técnicas (preview/vercel) ficam de fora.
  const cleanEvents = funnelEvents.filter((event) => !isTechnicalOrigin(event.origin));
  const funnelSessions = {
    visitors: new Set<string>(),
    products: new Set<string>(),
    carts: new Set<string>(),
    checkouts: new Set<string>(),
    orders: new Set<string>(),
  };
  for (const event of cleanEvents) {
    if (event.event === "page_view") funnelSessions.visitors.add(event.sessionId);
    if (event.event === "product_view") funnelSessions.products.add(event.sessionId);
    if (event.event === "add_to_cart") funnelSessions.carts.add(event.sessionId);
    if (event.event === "begin_checkout") funnelSessions.checkouts.add(event.sessionId);
    if (event.event === "order_created") funnelSessions.orders.add(event.sessionId);
  }
  const funnel = {
    visitors: funnelSessions.visitors.size,
    products: funnelSessions.products.size,
    carts: funnelSessions.carts.size,
    checkouts: funnelSessions.checkouts.size,
    orders: funnelSessions.orders.size,
  };
  const catalogConversion = catalogConversionPct(funnel);

  const traffic = trafficBySource(cleanEvents);

  // Demanda por produto (visitantes únicos que viram a página) para ordenar estoque e oportunidades.
  const viewers = viewersByProduct(cleanEvents.filter((event) => event.event === "product_view"));
  const outOfStockRanked = rankByDemand(outOfStockProducts, viewers);
  const outOfStockWithViews = outOfStockRanked.filter((item) => item.viewers > 0).length;

  const soldProductIds = new Set(productMap.keys());
  const viewedNoSale = viewedWithoutSale(viewers, soldProductIds, 5);
  const viewedNoSaleProducts = viewedNoSale.length
    ? await prisma.product.findMany({
        where: { id: { in: viewedNoSale.map((item) => item.productId) } },
        select: { id: true, name: true, stockQty: true, variants: { where: { active: true }, select: { stockQty: true, active: true } } },
      })
    : [];
  const viewedNoSaleById = new Map(viewedNoSaleProducts.map((product) => [product.id, product]));
  const opportunities = viewedNoSale.flatMap((item) => {
    const product = viewedNoSaleById.get(item.productId);
    return product
      ? [{ id: product.id, name: product.name, viewers: item.viewers, stockQty: effectiveStockQty(product) }]
      : [];
  });

  const actionItems = buildActionItems({
    pendingOrders: allPendingCount,
    recoverableCheckouts,
    reactivationCustomers,
    outOfStockActive: outOfStockProducts.length,
    outOfStockWithViews,
    funnel,
    costCoverage,
    period: isCustom ? "custom" : period,
  });

  const customLabel = isCustom
    ? `${formatDateInput(params?.from)} até ${formatDateInput(params?.to)}`
    : null;
  const compLabel = comparison?.label ?? null;
  const periodWord = isCustom ? "período" : period === "today" ? "hoje" : "período";
  const updatedAt = currentTime();
  const periodName = isCustom ? "Personalizado" : (PERIODS.find((item) => item.value === period)?.label ?? "");
  const periodDates = range ? formatRangeDates(range) : "desde o início";
  const previousDay = comparison && period === "today" && !isCustom ? dayContext(comparison.range.gte) : null;
  const comparisonDescription = comparison
    ? period === "today" && !isCustom && previousDay
      ? `ontem, ${previousDay.text}, até ${formatClock(comparison.range.lt)}`
      : `${formatRangeDates(comparison.range)} (${comparison.label})`
    : null;
  const salesRankingSmall = finalizedCount < MIN_SAMPLE_VISITORS;

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-wider text-rosa-profundo">
            Visão geral
          </p>
          <h1 className="font-serif text-2xl font-bold text-texto">O que precisa de você agora?</h1>
          <p className="mt-1 text-sm text-cinza">
            O que exige ação, se {periodWord} está bom ou ruim e onde a venda está escapando.
          </p>
        </div>
        <Link
          href="/admin/vendas/nova"
          className="rounded-xl px-4 py-2.5 text-center text-xs font-bold text-white"
          style={{ backgroundColor: "#E4127B" }}
        >
          + Nova venda
        </Link>
      </div>

      <ActionsPanel items={actionItems} />
      <p className="-mt-2 mb-4 text-[11px] text-cinza">
        Pedidos pendentes, estoque, checkouts que não concluíram e reativação mostram a situação de agora (fila atual),
        fora do período escolhido abaixo.
      </p>

      <div className="mb-4">
        <p className="mb-2 text-[11px] font-bold text-texto">Período</p>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {PERIODS.map((item) => {
            const active = !isCustom && period === item.value;
            return (
              <Link
                key={item.value}
                href={item.value === "today" ? "/admin" : `/admin?period=${item.value}`}
                className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  active
                    ? "border-rosa-profundo text-white"
                    : "border-rosa/20 bg-white text-texto hover:bg-rosa/5"
                }`}
                style={active ? { backgroundColor: "#E4127B" } : undefined}
              >
                {item.label}
              </Link>
            );
          })}
        </div>

        <details
          open={isCustom}
          className={`mt-2 rounded-2xl border bg-white ${isCustom ? "border-rosa-profundo/40" : "border-rosa/15"}`}
        >
          <summary className="cursor-pointer list-none px-4 py-3 text-xs font-bold text-rosa-profundo">
            📅 {isCustom && customLabel ? `Personalizado · ${customLabel}` : "Personalizado · escolher datas"}
          </summary>
          <form method="get" action="/admin" className="grid gap-3 border-t border-rosa/10 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="grid gap-1 text-[10px] font-bold uppercase text-cinza">
              De
              <input
                type="date"
                name="from"
                required
                defaultValue={params?.from ?? ""}
                className="rounded-xl border border-rosa/20 bg-white px-3 py-2.5 text-sm font-semibold text-texto"
              />
            </label>
            <label className="grid gap-1 text-[10px] font-bold uppercase text-cinza">
              Até
              <input
                type="date"
                name="to"
                required
                defaultValue={params?.to ?? ""}
                className="rounded-xl border border-rosa/20 bg-white px-3 py-2.5 text-sm font-semibold text-texto"
              />
            </label>
            <button
              type="submit"
              className="rounded-xl bg-rosa-profundo px-5 py-2.5 text-xs font-extrabold text-white"
            >
              Aplicar
            </button>
          </form>
          {isCustom && (
            <div className="px-4 pb-4">
              <Link href="/admin" className="text-[11px] font-bold text-cinza underline">
                Limpar período personalizado
              </Link>
            </div>
          )}
        </details>
      </div>

      <div className="mb-4 rounded-xl border border-rosa/10 bg-white px-4 py-3 text-[11px] leading-5 text-cinza" style={{ boxShadow: "0 2px 12px rgba(35,20,42,0.04)" }}>
        <p>
          <b className="text-texto">{periodName}</b> · {periodDates}
          {comparisonDescription ? (
            <>
              {" "}· comparado com <b className="text-texto">{comparisonDescription}</b>
            </>
          ) : (
            " · sem comparação neste período"
          )}
        </p>
        {previousDay?.unusual && (
          <p className="mt-1 font-bold text-amber-700">
            Atenção: ontem foi feriado ou dia de loja possivelmente fechada; a comparação de hoje com ontem pode não ser justa.
          </p>
        )}
        <p className="mt-1">Atualizado às {formatClock(updatedAt)} (horário de São Paulo)</p>
      </div>

      <section aria-labelledby="dash-kpis" className="mb-5">
        <h2 id="dash-kpis" className="sr-only">
          Números do período
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            label="Vendas"
            value={money(soldValue)}
            sub={`${finalizedCount} ${finalizedCount === 1 ? "venda finalizada" : "vendas finalizadas"} · ${totalUnits.toLocaleString("pt-BR")} ${totalUnits === 1 ? "item" : "itens"}`}
            comparison={comparisonOf(compLabel, soldValue, previousSold, money, "sem vendas")}
          />
          <KpiCard
            label="Lucro bruto conhecido"
            value={revenueWithCost > 0 ? money(grossProfitKnown) : "—"}
            sub={
              costCoverage === null
                ? "sem vendas no período"
                : `margem ${pctText(grossMarginKnown)} · só itens com custo cadastrado (${pctText(costCoverage)} da receita; ${productsWithCost} de ${activeProducts} produtos ativos têm custo)`
            }
            comparison={comparisonOf(compLabel, grossProfitKnown, previousProfit, money, "sem lucro conhecido")}
          />
          <KpiCard
            label="Conversão do catálogo"
            value={catalogConversion === null ? "—" : pctText(catalogConversion)}
            sub={`${funnel.orders} ${funnel.orders === 1 ? "pedido" : "pedidos"} em ${funnel.visitors.toLocaleString("pt-BR")} ${funnel.visitors === 1 ? "visitante" : "visitantes"}${catalogConversion === null ? " · amostra pequena (menos de 10 visitantes): sem percentual" : ""}`}
            comparison={
              catalogConversion === null || previousConversion === null
                ? null
                : comparisonOf(compLabel, catalogConversion, previousConversion, pctText, "sem conversão")
            }
          />
          <KpiCard
            label="Ticket médio"
            value={money(averageTicket)}
            sub={`${basketSize.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${basketSize === 1 ? "item" : "itens"} por venda`}
            comparison={comparisonOf(compLabel, averageTicket, previousTicket, money, "sem vendas")}
          />
        </div>

        <div className="mt-3 grid grid-cols-2 overflow-hidden rounded-2xl bg-white" style={{ boxShadow: "0 2px 12px rgba(35,20,42,0.06)" }}>
          <Link
            href={ordersHref("pending", period, isCustom)}
            className="border-r border-rosa/10 px-5 py-3 transition hover:bg-amber-50"
          >
            <p className="text-[10px] font-bold uppercase tracking-wide text-cinza">Pendentes no período</p>
            <p className={`mt-1 text-sm font-extrabold ${pendingCount > 0 ? "text-amber-700" : "text-texto"}`}>
              {pendingCount} · {money(pendingValue)}
            </p>
          </Link>
          <Link
            href={ordersHref("CANCELADO", period, isCustom)}
            className="px-5 py-3 transition hover:bg-red-50"
          >
            <p className="text-[10px] font-bold uppercase tracking-wide text-cinza">Cancelados</p>
            <p className={`mt-1 text-sm font-extrabold ${canceledCount > 0 ? "text-red-700" : "text-texto"}`}>
              {canceledCount} · {money(canceledValue)}
            </p>
          </Link>
        </div>
      </section>

      <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <FunnelPanel funnel={funnel} finalizedSales={finalizedCount} />
        <TrafficPanel rows={traffic} />
      </div>

      <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <OpportunitiesPanel items={opportunities} visitors={funnel.visitors} />
        <StockPanel
          active={activeProducts}
          low={lowStock}
          out={outOfStockProducts.length}
          visitors={funnel.visitors}
          outList={outOfStockRanked.slice(0, OUT_OF_STOCK_LIST_SIZE).map((item) => ({
            id: item.id,
            name: item.name,
            viewers: item.viewers,
          }))}
        />
      </div>

      <div className="mb-5 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
        <section className="rounded-2xl bg-white" style={{ boxShadow: "0 2px 12px rgba(35,20,42,0.06)" }}>
          <div className="border-b border-rosa/10 px-5 py-4">
            <SectionTitle
              eyebrow="Ranking"
              title="Produtos mais vendidos"
              href={analysisProductsHref(period, isCustom)}
              hrefLabel="Ver desempenho"
            />
          </div>

          {topProducts.length === 0 ? (
            <p className="p-5 text-sm text-cinza">Ainda não há vendas finalizadas neste período.</p>
          ) : (
            <div className="divide-y divide-rosa/10">
              {salesRankingSmall && (
                <p className="bg-amber-50 px-5 py-2 text-[11px] text-amber-800">
                  <b>Amostra pequena</b> (menos de {MIN_SAMPLE_VISITORS} vendas): itens vendidos em ordem alfabética, sem ranking.
                </p>
              )}
              {(salesRankingSmall ? [...topProducts].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) : topProducts).map((product, index) => {
                const stockStatus = product.stockQty === null ? null : computeStockStatus(product.stockQty);
                return (
                  <div key={product.productId} className="flex items-center gap-3 px-5 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rosa/10 text-xs font-extrabold text-rosa-profundo">
                      {salesRankingSmall ? "•" : index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-texto">{product.name}</p>
                      <p className="mt-0.5 truncate text-[10px] text-cinza">{product.brand}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-extrabold text-texto">{product.units} un.</p>
                      <p className="mt-0.5 text-[10px] text-cinza">{money(product.revenue)}</p>
                      {stockStatus && stockStatus !== "DISPONIVEL" && (
                        <p className={`mt-0.5 text-[9px] font-bold ${stockStatus === "INDISPONIVEL" ? "text-red-600" : "text-amber-600"}`}>
                          estoque {product.stockQty}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {finalizedCount > 0 && finalizedCount < 5 && (
            <p className="border-t border-rosa/10 px-5 py-3 text-[11px] text-cinza">
              Poucas vendas no período: para decidir reposição e divulgação, olhe 30 dias.
            </p>
          )}
        </section>

        <div className="grid content-start gap-4">
          <section className="rounded-2xl bg-white p-5" style={{ boxShadow: "0 2px 12px rgba(35,20,42,0.06)" }}>
            <h2 className="mb-3 text-sm font-bold text-texto">{salesRankingSmall ? "Marcas vendidas" : "Marcas que mais venderam"}</h2>
            {topBrands.length === 0 ? (
              <p className="text-xs text-cinza">Sem vendas no período.</p>
            ) : (
              <div className="grid gap-2">
                {(salesRankingSmall ? [...topBrands].sort((a, b) => a.brand.localeCompare(b.brand, "pt-BR")) : topBrands).map((item, index) => (
                  <div key={item.brand} className="flex items-center justify-between gap-3">
                    <p className="min-w-0 truncate text-xs text-texto">
                      <span className="mr-2 font-bold text-cinza">{salesRankingSmall ? "•" : `${index + 1}.`}</span>
                      {item.brand}
                    </p>
                    <p className="shrink-0 text-xs font-bold text-texto">{item.units} un.</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white p-5" style={{ boxShadow: "0 2px 12px rgba(35,20,42,0.06)" }}>
            <h2 className="mb-3 text-sm font-bold text-texto">Vendas por canal</h2>
            {channels.length === 0 ? (
              <p className="text-xs text-cinza">Sem vendas no período.</p>
            ) : (
              <div className="grid gap-2">
                {channels.map((item) => (
                  <div key={item.channel} className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-texto">{item.channel}</p>
                      <p className="text-[10px] text-cinza">{item.orders} {item.orders === 1 ? "venda" : "vendas"}</p>
                    </div>
                    <p className="text-xs font-extrabold text-rosa-profundo">{money(item.revenue)}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-texto">Pedidos recentes</h2>
            <p className="text-xs text-cinza">Últimos pedidos da loja, independentemente do período acima</p>
          </div>
          <Link href="/admin/pedidos" className="text-xs font-bold text-rosa-profundo">Ver todos</Link>
        </div>
        <div className="flex flex-col gap-2">
          {recentOrders.length === 0 && (
            <div className="rounded-2xl bg-white p-5"><p className="text-xs text-cinza">Nenhum pedido ainda.</p></div>
          )}
          {recentOrders.map((order) => (
            <Link
              key={order.id}
              href={`/admin/pedidos/${order.id}`}
              className="group flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 transition hover:-translate-y-0.5"
              style={{ boxShadow: "0 2px 12px rgba(35,20,42,0.06)" }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-bold text-texto">#{order.number} — {shortCustomerName(order.customerName)}</p>
                  <StatusBadge status={order.status} />
                </div>
                <p className="mt-1 text-[10px] text-cinza">
                  {new Date(order.createdAt).toLocaleString("pt-BR", {
                    timeZone: "America/Sao_Paulo",
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  {" · "}
                  {salesChannelLabel(order.channel, order.origin)}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-extrabold text-rosa-profundo">{money(Number(order.total))}</p>
                <p className="mt-0.5 text-[9px] text-cinza">{STATUS_LABEL[order.status] ?? order.status}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <MetricsGlossary />
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const classes =
    status === "FINALIZADO"
      ? "bg-green-50 text-green-700"
      : status === "CANCELADO"
        ? "bg-red-50 text-red-700"
        : status === "NOVO"
          ? "bg-rosa/10 text-rosa-profundo"
          : "bg-amber-50 text-amber-700";

  return (
    <span className={`hidden whitespace-nowrap rounded-full px-2 py-1 text-[9px] font-bold sm:inline-flex ${classes}`}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}
