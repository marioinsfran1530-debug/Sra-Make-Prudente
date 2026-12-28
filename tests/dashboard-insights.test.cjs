const test = require("node:test");
const assert = require("node:assert/strict");

const {
  trendPct,
  comparisonRange,
  funnelRates,
  hasCartLeak,
  isSmallSample,
  visibleFunnelRates,
  catalogConversionPct,
  analysisHref,
  buildActionItems,
  isTechnicalOrigin,
  sourceLabel,
  trafficBySource,
  viewersByProduct,
  viewedWithoutSale,
  rankByDemand,
} = require("../.tmp-tests/dashboard-insights.js");

const iso = (d) => d.toISOString();

test("trendPct não calcula variação sem base anterior", () => {
  assert.equal(trendPct(100, 0), null);
  assert.equal(trendPct(100, -5), null);
  assert.equal(trendPct(150, 100), 50);
  assert.equal(trendPct(50, 100), -50);
});

test("hoje compara com ontem só até a mesma hora", () => {
  const range = { gte: new Date("2026-12-26T03:00:00Z"), lt: new Date("2026-12-27T03:00:00Z") };
  const now = new Date("2026-12-26T18:30:00Z"); // 15:30 em São Paulo
  const c = comparisonRange("today", range, now);
  assert.equal(iso(c.range.gte), "2026-12-25T03:00:00.000Z");
  assert.equal(iso(c.range.lt), "2026-12-25T18:30:00.000Z");
  assert.equal(c.label, "ontem até a mesma hora");
});

test("7 dias compara com os 7 dias imediatamente anteriores", () => {
  const range = { gte: new Date("2026-12-20T03:00:00Z"), lt: new Date("2026-12-27T03:00:00Z") };
  const c = comparisonRange("7d", range, new Date("2026-12-26T18:30:00Z"));
  assert.equal(iso(c.range.gte), "2026-12-13T03:00:00.000Z");
  assert.equal(iso(c.range.lt), "2026-12-20T03:00:00.000Z");
  assert.equal(c.label, "7 dias anteriores");
});

test("este mês compara com o mesmo número de dias do mês anterior", () => {
  const range = { gte: new Date("2026-12-01T03:00:00Z"), lt: new Date("2026-12-27T03:00:00Z") };
  const c = comparisonRange("month", range, new Date("2026-12-26T18:30:00Z"));
  assert.equal(iso(c.range.gte), "2026-11-01T03:00:00.000Z");
  assert.equal(iso(c.range.lt), "2026-11-27T03:00:00.000Z");
  assert.equal(c.label, "mesmo período do mês anterior");
});

test("este mês em janeiro compara com dezembro do ano anterior", () => {
  const range = { gte: new Date("2027-01-01T03:00:00Z"), lt: new Date("2027-01-10T03:00:00Z") };
  const c = comparisonRange("month", range, new Date("2027-01-09T12:00:00Z"));
  assert.equal(iso(c.range.gte), "2026-12-01T03:00:00.000Z");
  assert.equal(iso(c.range.lt), "2026-12-10T03:00:00.000Z");
});

test("a janela do mês anterior nunca invade o mês atual", () => {
  const range = { gte: new Date("2027-03-01T03:00:00Z"), lt: new Date("2027-04-01T03:00:00Z") };
  const c = comparisonRange("month", range, new Date("2027-03-31T12:00:00Z"));
  assert.equal(iso(c.range.gte), "2027-02-01T03:00:00.000Z");
  assert.equal(iso(c.range.lt), "2027-03-01T03:00:00.000Z");
});

test("todo período não tem comparação", () => {
  assert.equal(comparisonRange("all", null, new Date()), null);
  assert.equal(comparisonRange("today", null, new Date()), null);
});

test("personalizado compara com período anterior do mesmo tamanho", () => {
  const range = { gte: new Date("2026-12-10T03:00:00Z"), lt: new Date("2026-12-13T03:00:00Z") };
  const c = comparisonRange("custom", range, new Date("2026-12-26T18:30:00Z"));
  assert.equal(iso(c.range.gte), "2026-12-07T03:00:00.000Z");
  assert.equal(iso(c.range.lt), "2026-12-10T03:00:00.000Z");
  assert.equal(c.label, "3 dias anteriores");
});

test("taxas do funil batem com o print de 26/12", () => {
  const f = { visitors: 145, products: 126, carts: 1, checkouts: 1, orders: 1 };
  const r = funnelRates(f);
  assert.equal(r.visitToProduct.toFixed(1), "86.9");
  assert.equal(r.productToCart.toFixed(1), "0.8");
  assert.equal(r.cartToCheckout, 100);
  assert.equal(r.checkoutToOrder, 100);
});

test("taxas do funil ficam nulas sem base e limitadas a 100%", () => {
  const r = funnelRates({ visitors: 0, products: 3, carts: 5, checkouts: 0, orders: 0 });
  assert.equal(r.visitToProduct, null);
  assert.equal(r.productToCart, 100);
  assert.equal(r.cartToCheckout, 0);
  assert.equal(r.checkoutToOrder, null);
});

test("alerta de carrinho só com base mínima e taxa baixa", () => {
  assert.equal(hasCartLeak({ visitors: 145, products: 126, carts: 1, checkouts: 1, orders: 1 }), true);
  assert.equal(hasCartLeak({ visitors: 20, products: 10, carts: 0, checkouts: 0, orders: 0 }), false);
  assert.equal(hasCartLeak({ visitors: 100, products: 60, carts: 10, checkouts: 5, orders: 3 }), false);
});

const emptyFunnel = { visitors: 0, products: 0, carts: 0, checkouts: 0, orders: 0 };

test("sem pendência, a lista de ações fica vazia", () => {
  const items = buildActionItems({
    pendingOrders: 0,
    recoverableCheckouts: 0,
    reactivationCustomers: 0,
    outOfStockActive: 0,
    outOfStockWithViews: 0,
    funnel: emptyFunnel,
    costCoverage: 100,
  });
  assert.deepEqual(items, []);
});

test("cobertura de custo nula (sem venda) não gera alerta", () => {
  const items = buildActionItems({
    pendingOrders: 0,
    recoverableCheckouts: 0,
    reactivationCustomers: 0,
    outOfStockActive: 0,
    outOfStockWithViews: 0,
    funnel: emptyFunnel,
    costCoverage: null,
  });
  assert.equal(items.length, 0);
});

test("ações vêm em ordem de gravidade e com singular/plural corretos", () => {
  const items = buildActionItems({
    pendingOrders: 1,
    recoverableCheckouts: 11,
    reactivationCustomers: 7,
    outOfStockActive: 29,
    outOfStockWithViews: 4,
    funnel: { visitors: 145, products: 126, carts: 1, checkouts: 1, orders: 1 },
    costCoverage: 50,
  });
  assert.deepEqual(items.map((i) => i.id), [
    "pedidos-pendentes",
    "checkouts-recuperaveis",
    "sem-estoque",
    "funil-carrinho",
    "reativacao",
    "custos",
  ]);
  assert.equal(items[1].title, "Recuperar 11 checkouts que não concluíram (fila atual)");
  assert.equal(items[1].badge, "Receita");
  assert.equal(items[4].title, "Reativar 7 clientes há 60+ dias sem comprar");
  assert.equal(items[0].title, "1 pedido pendente");
  assert.match(items[2].title, /^29 produtos sem estoque ainda aparecem no catálogo$/);
  assert.match(items[2].detail, /4 deles receberam visita/);
  assert.match(items[3].title, /^Só 1 de 126 visitantes que viram produto chegou ao carrinho$/);
  assert.match(items[5].title, /50%/);
});

test("um checkout e um cliente usam o singular", () => {
  const items = buildActionItems({
    pendingOrders: 0,
    recoverableCheckouts: 1,
    reactivationCustomers: 1,
    outOfStockActive: 0,
    outOfStockWithViews: 0,
    funnel: emptyFunnel,
    costCoverage: 100,
  });
  assert.equal(items[0].title, "Recuperar 1 checkout que não concluiu (fila atual)");
  assert.equal(items[1].title, "Reativar 1 cliente há 60+ dias sem comprar");
});

test("um produto sem estoque usa o singular", () => {
  const [item] = buildActionItems({
    pendingOrders: 0,
    recoverableCheckouts: 0,
    reactivationCustomers: 0,
    outOfStockActive: 1,
    outOfStockWithViews: 1,
    funnel: emptyFunnel,
    costCoverage: 100,
  });
  assert.equal(item.title, "1 produto sem estoque ainda aparece no catálogo");
  assert.match(item.detail, /1 deles recebeu visita/);
});

test("origens técnicas são reconhecidas", () => {
  assert.equal(isTechnicalOrigin("sra-make.vercel.app"), true);
  assert.equal(isTechnicalOrigin("preview"), true);
  assert.equal(isTechnicalOrigin("instagram"), false);
  assert.equal(isTechnicalOrigin(null), false);
});

test("rótulos de origem", () => {
  assert.equal(sourceLabel("google_ads"), "Google Ads");
  assert.equal(sourceLabel("direto"), "Direto");
  assert.equal(sourceLabel(null), "Não identificada");
  assert.equal(sourceLabel("l.instagram.com"), "l.instagram.com");
});

test("origem do tráfego conta sessões únicas e conversão", () => {
  const events = [
    { event: "page_view", sessionId: "a", origin: "instagram" },
    { event: "page_view", sessionId: "a", origin: "instagram" },
    { event: "product_view", sessionId: "a", origin: "instagram" },
    { event: "order_created", sessionId: "a", origin: "instagram" },
    { event: "page_view", sessionId: "b", origin: "instagram" },
    { event: "page_view", sessionId: "c", origin: "direto" },
    { event: "page_view", sessionId: "d", origin: "meu-site.vercel.app" },
    { event: "page_view", sessionId: "e", origin: null },
  ];
  const rows = trafficBySource(events);
  const insta = rows.find((r) => r.source === "instagram");
  assert.equal(insta.visitors, 2);
  assert.equal(insta.orders, 1);
  assert.equal(insta.conversion, 50);
  assert.equal(rows.find((r) => r.source === "direto").visitors, 1);
  assert.equal(rows.find((r) => r.label === "Não identificada").visitors, 1);
  assert.equal(rows.some((r) => r.source.includes("vercel")), false);
  assert.equal(rows[0].source, "instagram");
});

test("a primeira origem informada da sessão vale para todos os eventos", () => {
  const rows = trafficBySource([
    { event: "page_view", sessionId: "a", origin: null },
    { event: "page_view", sessionId: "a", origin: "google" },
    { event: "order_created", sessionId: "a", origin: null },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, "google");
  assert.equal(rows[0].orders, 1);
});

test("visitantes por produto contam sessões únicas e ignoram evento sem produto", () => {
  const map = viewersByProduct([
    { productId: "p1", sessionId: "a" },
    { productId: "p1", sessionId: "a" },
    { productId: "p1", sessionId: "b" },
    { productId: "p2", sessionId: "a" },
    { productId: null, sessionId: "z" },
  ]);
  assert.equal(map.get("p1"), 2);
  assert.equal(map.get("p2"), 1);
  assert.equal(map.size, 2);
});

test("vistos sem compra excluem o que vendeu e respeitam o limite", () => {
  const viewers = new Map([["p1", 10], ["p2", 30], ["p3", 20], ["p4", 5]]);
  const result = viewedWithoutSale(viewers, new Set(["p2"]), 2);
  assert.deepEqual(result, [
    { productId: "p3", viewers: 20 },
    { productId: "p1", viewers: 10 },
  ]);
});

test("ranking por demanda ordena por visitantes e depois por nome", () => {
  const items = [
    { id: "a", name: "Zebra" },
    { id: "b", name: "Alfa" },
    { id: "c", name: "Beta" },
  ];
  const ranked = rankByDemand(items, new Map([["a", 3], ["c", 3]]));
  assert.deepEqual(ranked.map((i) => i.id), ["c", "a", "b"]);
  assert.equal(ranked[2].viewers, 0);
});

test("amostra com menos de 10 visitantes não mostra percentuais", () => {
  assert.equal(isSmallSample(9), true);
  assert.equal(isSmallSample(10), false);
  const small = { visitors: 9, products: 5, carts: 1, checkouts: 1, orders: 1 };
  assert.deepEqual(visibleFunnelRates(small), { visitToProduct: null, productToCart: null, cartToCheckout: null, checkoutToOrder: null });
  assert.equal(catalogConversionPct(small), null);
  assert.equal(hasCartLeak({ visitors: 9, products: 40, carts: 0, checkouts: 0, orders: 0 }), false);
});

test("com 10 visitantes ou mais os percentuais voltam", () => {
  const ok = { visitors: 10, products: 5, carts: 2, checkouts: 1, orders: 1 };
  assert.equal(catalogConversionPct(ok), 10);
  assert.equal(visibleFunnelRates(ok).productToCart, 40);
});

test("ação do gargalo abre a análise no período do dashboard e na seção da jornada", () => {
  assert.equal(analysisHref("today", "jornada"), "/admin/analise?period=today#jornada");
  assert.equal(analysisHref("30d", "jornada"), "/admin/analise?period=30d#jornada");
  assert.equal(analysisHref("custom", "jornada"), "/admin/analise?period=7d#jornada");
  assert.equal(analysisHref(undefined), "/admin/analise?period=7d");
  const items = buildActionItems({
    pendingOrders: 0, recoverableCheckouts: 3, reactivationCustomers: 2, outOfStockActive: 0, outOfStockWithViews: 0,
    funnel: { visitors: 145, products: 126, carts: 1, checkouts: 1, orders: 1 }, costCoverage: null, period: "30d",
  });
  assert.equal(items.find((i) => i.id === "funil-carrinho").href, "/admin/analise?period=30d#jornada");
  assert.equal(items.find((i) => i.id === "reativacao").href, "/admin/crm/oportunidades#reativacao");
  assert.equal(items.find((i) => i.id === "checkouts-recuperaveis").href, "/admin/crm/oportunidades#checkouts");
});
