import type { ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  Package,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { ActionItem, FunnelCounts, SourceRow } from "@/lib/dashboard-insights";
import { catalogConversionPct, isSmallSample, SMALL_SAMPLE_NOTE, visibleFunnelRates } from "@/lib/dashboard-insights";

const CARD_SHADOW = { boxShadow: "0 2px 12px rgba(35,20,42,0.06)" } as const;

export function pctText(value: number) {
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

export function SectionTitle({
  eyebrow,
  title,
  hint,
  href,
  hrefLabel,
}: {
  eyebrow?: string;
  title: string;
  hint?: string;
  href?: string;
  hrefLabel?: string;
}) {
  return (
    <div className="mb-3 flex items-start justify-between gap-3">
      <div>
        {eyebrow && (
          <p className="text-[10px] font-bold uppercase tracking-wider text-rosa-profundo">{eyebrow}</p>
        )}
        <h2 className="mt-0.5 text-base font-bold text-texto">{title}</h2>
        {hint && <p className="mt-0.5 text-[11px] text-cinza">{hint}</p>}
      </div>
      {href && hrefLabel && (
        <Link prefetch={false} href={href} className="shrink-0 text-[11px] font-bold text-rosa-profundo">
          {hrefLabel} →
        </Link>
      )}
    </div>
  );
}

const TONE_CLASS: Record<ActionItem["tone"], string> = {
  risk: "bg-red-50 text-red-700",
  warn: "bg-amber-50 text-amber-700",
  todo: "bg-rosa/10 text-rosa-profundo",
};

export function ActionsPanel({ items }: { items: ActionItem[] }) {
  return (
    <section
      aria-labelledby="dash-acoes"
      className="mb-5 rounded-2xl border border-rosa/25 bg-white p-4 sm:p-5"
      style={CARD_SHADOW}
    >
      <div className="mb-1 flex items-start justify-between gap-3">
        <div>
          <h2 id="dash-acoes" className="text-base font-bold text-texto">
            Precisa de você agora
          </h2>
          <p className="mt-0.5 text-[11px] text-cinza">Só aparece aqui o que pede uma decisão sua.</p>
        </div>
        {items.length > 0 && (
          <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-amber-700">
            {items.length} {items.length === 1 ? "ação" : "ações"}
          </span>
        )}
      </div>

      {items.length === 0 ? (
        <div className="mt-3 flex items-center gap-3 rounded-xl bg-green-50 px-4 py-3">
          <CheckCircle2 size={20} className="shrink-0 text-green-700" />
          <p className="text-sm font-bold text-green-800">
            Tudo em dia: nenhum pedido pendente e nada urgente no estoque ou no funil.
          </p>
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-rosa/10">
          {items.map((item) => {
            return (
              <li key={item.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-extrabold text-texto">{item.title}</p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${TONE_CLASS[item.tone]}`}
                    >
                      {item.badge}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-cinza">{item.detail}</p>
                </div>
                <Link
                  href={item.href}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-rosa/25 px-4 py-2 text-xs font-bold text-rosa-profundo transition hover:bg-rosa/5"
                >
                  {item.cta}
                  <ArrowRight size={13} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export type KpiComparison = {
  label: string;
  previousText: string;
  trend: number | null;
};

export function KpiCard({
  label,
  value,
  sub,
  comparison,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  comparison: KpiComparison | null;
}) {
  return (
    <div className="rounded-2xl bg-white p-4" style={CARD_SHADOW}>
      <p className="text-[10px] font-bold uppercase tracking-wider text-cinza">{label}</p>
      <p className="mt-1 text-2xl font-extrabold leading-tight text-texto sm:text-[26px]">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-cinza">{sub}</p>}
      {comparison && (
        <div className="mt-3 border-t border-dashed border-rosa/15 pt-2.5 text-[11px] text-cinza">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {comparison.trend !== null && <Trend value={comparison.trend} />}
            <span>
              {comparison.trend === null ? "" : "vs. "}
              {comparison.label}: <b className="text-texto">{comparison.previousText}</b>
            </span>
          </span>
        </div>
      )}
    </div>
  );
}

function Trend({ value }: { value: number }) {
  const positive = value >= 0;
  const Icon = positive ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
        positive ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"
      }`}
    >
      <Icon size={11} />
      {positive ? "+" : ""}
      {value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
    </span>
  );
}

function RateLine({ text, rate, bad }: { text: string; rate: number | null; bad?: boolean }) {
  if (rate === null) return null;
  return (
    <p
      className={`my-1 pl-[7.5rem] text-[11px] sm:pl-[8.25rem] ${bad ? "font-bold text-red-700" : "text-cinza"}`}
    >
      <b className={bad ? "text-red-700" : "text-green-700"}>{pctText(rate)}</b> {text}
    </p>
  );
}

function FunnelRow({ label, value, max, thin }: { label: string; value: number; max: number; thin?: boolean }) {
  const width = max > 0 ? Math.max(value > 0 ? 3 : 0, (value / max) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <span className="w-[6.5rem] shrink-0 text-xs font-bold text-texto sm:w-[7.25rem]">{label}</span>
      <div className="h-6 flex-1 overflow-hidden rounded-lg bg-rosa/10">
        <div
          className="h-full rounded-lg"
          style={{
            width: `${width}%`,
            background: thin ? "#e8a9c9" : "linear-gradient(90deg,#C2187A,#E04B9C)",
          }}
        />
      </div>
      <span className="w-10 shrink-0 text-right text-sm font-extrabold text-texto">
        {value.toLocaleString("pt-BR")}
      </span>
    </div>
  );
}

function SmallSampleNote() {
  return (
    <p className="mb-3 rounded-xl border border-amber-100 bg-amber-50 p-3 text-[11px] leading-5 text-amber-800">
      <b>Amostra pequena.</b> {SMALL_SAMPLE_NOTE}
    </p>
  );
}

export function FunnelPanel({
  funnel,
  finalizedSales,
}: {
  funnel: FunnelCounts;
  finalizedSales: number;
}) {
  const rates = visibleFunnelRates(funnel);
  const conversion = catalogConversionPct(funnel);
  const small = isSmallSample(funnel.visitors);
  const leak = !small && rates.productToCart !== null && rates.productToCart < 5 && funnel.products >= 30;
  return (
    <section className="rounded-2xl bg-white p-4 sm:p-5" style={CARD_SHADOW}>
      <SectionTitle
        eyebrow="Catálogo"
        title="Onde a venda escapa"
        hint="Visitantes únicos (por sessão) em cada etapa, com a taxa de passagem."
        href="/admin/analise"
        hrefLabel="Ver análise"
      />
      {small && <SmallSampleNote />}

      <FunnelRow label="Visitantes" value={funnel.visitors} max={funnel.visitors} />
      <RateLine text="avançaram para um produto" rate={rates.visitToProduct} />
      <FunnelRow label="Viram produto" value={funnel.products} max={funnel.visitors} />
      <RateLine text="foram ao carrinho" rate={rates.productToCart} bad={leak} />
      <FunnelRow label="Carrinho" value={funnel.carts} max={funnel.visitors} thin />
      <RateLine text="seguiram ao checkout" rate={rates.cartToCheckout} />
      <FunnelRow label="Iniciou checkout" value={funnel.checkouts} max={funnel.visitors} thin />
      <RateLine text="fecharam o pedido" rate={rates.checkoutToOrder} />
      <FunnelRow label="Pedidos" value={funnel.orders} max={funnel.visitors} thin />

      <div className="mt-4 flex items-center justify-between rounded-xl bg-rosa/5 px-4 py-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-cinza">Conversão do catálogo</p>
          <p className="mt-1 text-xl font-extrabold text-rosa-profundo">
            {conversion === null ? "—" : pctText(conversion)}
          </p>
        </div>
        <p className="max-w-[11rem] text-right text-[10px] leading-4 text-cinza">
          {conversion === null
            ? `${funnel.orders} ${funnel.orders === 1 ? "pedido" : "pedidos"} em ${funnel.visitors} ${funnel.visitors === 1 ? "visitante" : "visitantes"}`
            : "pedidos ÷ visitantes únicos do período"}
        </p>
      </div>

      <p className="mt-3 rounded-xl border border-blue-100 bg-blue-50 p-3 text-[11px] leading-5 text-blue-900">
        <b>Funil do catálogo ≠ vendas da loja.</b> Neste período: {funnel.orders}{" "}
        {funnel.orders === 1 ? "pedido criado" : "pedidos criados"} pelo site e {finalizedSales}{" "}
        {finalizedSales === 1 ? "venda finalizada" : "vendas finalizadas"} em todos os canais. Venda lançada em
        Nova venda (balcão, WhatsApp) entra nas vendas, mas não no funil.
      </p>

      {leak && (
        <div className="mt-3 rounded-xl border border-red-100 bg-red-50 p-3">
          <p className="text-xs font-bold text-red-700">Leitura do período</p>
          <p className="mt-1 text-xs leading-5 text-texto">
            O problema não parece ser atrair visita, e sim transformar interesse em intenção. Confira, nesta
            ordem: estoque dos produtos mais vistos, clareza da retirada/entrega, preço e foto, e se o botão de
            compra aparece sem rolar a página.
          </p>
        </div>
      )}
    </section>
  );
}

export function TrafficPanel({ rows }: { rows: SourceRow[] }) {
  const totalVisitors = rows.reduce((sum, row) => sum + row.visitors, 0);
  const small = isSmallSample(totalVisitors);
  // Com amostra pequena a ordem por visitantes não significa nada: lista em ordem alfabética.
  const top = small
    ? [...rows].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")).slice(0, 6)
    : rows.slice(0, 6);
  return (
    <section className="rounded-2xl bg-white p-4 sm:p-5" style={CARD_SHADOW}>
      <SectionTitle
        eyebrow="Catálogo"
        title="Origem do tráfego"
        hint="De onde vieram os visitantes do período e quanto cada origem converteu."
      />
      {small && <SmallSampleNote />}
      {top.length === 0 ? (
        <p className="text-xs text-cinza">Sem visitas registradas neste período.</p>
      ) : (
        <div className="divide-y divide-rosa/10">
          {top.map((row) => (
            <div key={row.source || "sem-origem"} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-texto">{row.label}</p>
                <p className="text-[10px] text-cinza">
                  {row.visitors.toLocaleString("pt-BR")} {row.visitors === 1 ? "visitante" : "visitantes"}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs font-extrabold text-texto">
                  {row.orders} {row.orders === 1 ? "pedido" : "pedidos"}
                </p>
                <p className="text-[10px] text-cinza">
                  {small || isSmallSample(row.visitors) || row.conversion === null
                    ? "sem % (amostra pequena)"
                    : `${pctText(row.conversion)} de conversão`}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export type ViewedNoSale = { id: string; name: string; viewers: number; stockQty: number | null };

export function OpportunitiesPanel({ items, visitors }: { items: ViewedNoSale[]; visitors: number }) {
  const small = isSmallSample(visitors);
  const shown = small ? [...items].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) : items;
  return (
    <section className="rounded-2xl bg-white p-4 sm:p-5" style={CARD_SHADOW}>
      <SectionTitle
        eyebrow="Oportunidades"
        title="Mais vistos, sem compra"
        hint="Produtos com visita e nenhuma venda no período: revise foto, preço, descrição e estoque."
        href="/admin/analise/oportunidades"
        hrefLabel="Ver mais"
      />
      {small && <SmallSampleNote />}
      {items.length === 0 ? (
        <p className="text-xs text-cinza">
          Nenhum produto com visita e sem venda neste período (ou ainda não há visitas a produtos).
        </p>
      ) : (
        <div className="divide-y divide-rosa/10">
          {shown.map((item) => (
            <Link
              key={item.id}
              href={`/admin/produtos/${item.id}`}
              className="flex items-center justify-between gap-3 py-2.5 transition hover:bg-rosa/5"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Eye size={14} className="shrink-0 text-rosa-profundo" />
                <p className="truncate text-xs font-bold text-texto">{item.name}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs font-extrabold text-texto">
                  {item.viewers} {item.viewers === 1 ? "visitante" : "visitantes"}
                </p>
                {item.stockQty !== null && item.stockQty <= 0 && (
                  <p className="text-[10px] font-bold text-red-600">sem estoque</p>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export type OutOfStockRow = { id: string; name: string; viewers: number };

function StockNumber({
  href,
  value,
  label,
  hint,
  icon,
  tone = "normal",
}: {
  href: string;
  value: number;
  label: string;
  hint?: string;
  icon: ReactNode;
  tone?: "normal" | "warning" | "danger";
}) {
  const tones = {
    normal: "bg-creme text-texto",
    warning: "bg-amber-50 text-amber-700",
    danger: "bg-red-50 text-red-700",
  };
  return (
    <Link prefetch={false} href={href} className={`rounded-xl p-3 transition hover:-translate-y-0.5 ${tones[tone]}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-lg font-extrabold">{value.toLocaleString("pt-BR")}</p>
        {icon}
      </div>
      <p className="mt-1 text-[10px] font-bold">{label}</p>
      {hint && <p className="text-[9px] font-medium opacity-80">{hint}</p>}
    </Link>
  );
}

export function StockPanel({
  active,
  low,
  out,
  outList,
  visitors,
}: {
  active: number;
  low: number;
  out: number;
  outList: OutOfStockRow[];
  visitors: number;
}) {
  const small = isSmallSample(visitors);
  const orderedOut = small ? [...outList].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) : outList;
  const lowShare = active > 0 ? (low / active) * 100 : 0;
  return (
    <section className="rounded-2xl bg-white p-4 sm:p-5" style={CARD_SHADOW}>
      <SectionTitle
        eyebrow="Operação"
        title="Estoque que afeta venda"
        hint="Agora, fora do período selecionado. Só produtos ativos; estoque = soma das variantes ativas (ou o estoque do produto, se não houver variantes)."
      />
      <div className="grid grid-cols-3 gap-2">
        <StockNumber
          href="/admin/produtos?status=active"
          value={active}
          label="Ativos"
          icon={<Package size={17} />}
        />
        <StockNumber
          href="/admin/produtos?status=ATIVO_ULTIMAS"
          value={low}
          label="Últimas"
          hint="1 a 5 unidades"
          icon={<AlertTriangle size={17} />}
          tone={low > 0 ? "warning" : "normal"}
        />
        <StockNumber
          href="/admin/produtos?status=ATIVO_INDISPONIVEL"
          value={out}
          label="Sem estoque"
          icon={<ShoppingBag size={17} />}
          tone={out > 0 ? "danger" : "normal"}
        />
      </div>

      {lowShare >= 40 && (
        <p className="mt-3 rounded-xl border border-amber-100 bg-amber-50 p-3 text-[11px] leading-5 text-amber-800">
          {pctText(lowShare)} dos produtos ativos estão em “últimas unidades” (1 a 5). Quando mais de um terço do
          catálogo é urgente, nada parece urgente: priorize pelos que mais vendem na tela de Compras.
        </p>
      )}

      {outList.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-cinza">
            {small ? "Sem estoque (ordem alfabética: amostra pequena de visitas)" : "Sem estoque, por visitas no período"}
          </p>
          <div className="divide-y divide-rosa/10">
            {orderedOut.map((item) => (
              <Link
                key={item.id}
                href={`/admin/produtos/${item.id}`}
                className="flex items-center justify-between gap-3 py-2 transition hover:bg-rosa/5"
              >
                <p className="min-w-0 truncate text-xs font-bold text-texto">{item.name}</p>
                <p className="shrink-0 text-[11px] text-cinza">
                  {item.viewers > 0
                    ? `${item.viewers} ${item.viewers === 1 ? "visitante" : "visitantes"} no período`
                    : "sem visitas no período"}
                </p>
              </Link>
            ))}
          </div>
          {out > outList.length && (
            <Link
              href="/admin/produtos?status=ATIVO_INDISPONIVEL"
              className="mt-2 inline-block text-[11px] font-bold text-rosa-profundo"
            >
              Ver os {out} →
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

const GLOSSARY: { term: string; text: string }[] = [
  {
    term: "Visitante",
    text: "Sessão única (um navegador) que abriu o catálogo no período. “Viram produto”, carrinho, checkout e pedidos contam cada visitante uma vez por etapa.",
  },
  {
    term: "Conversão do catálogo",
    text: "Visitantes que criaram pedido pelo site ÷ visitantes do período. Não inclui vendas lançadas em Nova venda.",
  },
  {
    term: "Venda finalizada × pedido criado",
    text: "Venda finalizada é todo pedido concluído (site, balcão e WhatsApp). Pedido criado é só o que a cliente registrou pelo catálogo.",
  },
  {
    term: "Lucro conhecido",
    text: "Receita menos custo, só dos itens com custo real cadastrado. A cobertura aparece ao lado: sem custo cadastrado, o item não entra na conta.",
  },
  {
    term: "Estoque do dashboard",
    text: "Conta só produtos ativos, pela soma do estoque das variantes ativas (ou o estoque do produto, se não houver variantes) — a mesma regra da lista de produtos. “Últimas unidades” é de 1 a 5 unidades; “Sem estoque” é zero ou menos.",
  },
  {
    term: "Checkout (funil) × Checkouts que não concluíram",
    text: "No funil, “Iniciou checkout” são visitantes do período que tocaram em registrar pedido. Em “Checkouts que não concluíram” (dashboard e CRM) é a fila atual de contatos salvos que ainda não viraram pedido, sem limite de data: não muda com o período.",
  },
  {
    term: "Agora / fila atual",
    text: "Estoque, checkouts que não concluíram e clientes para reativação mostram a situação de agora. Não mudam quando você troca o período.",
  },
  {
    term: "Custo estimado",
    text: "Quando o produto não tem custo real cadastrado, qualquer custo mostrado é uma estimativa e não entra no lucro conhecido. Cadastre o custo em Custos e margem para o lucro ficar completo.",
  },
  {
    term: "Venda manual",
    text: "Venda lançada em Nova venda (balcão, WhatsApp, Instagram, presencial). Entra em vendas e faturamento, mas não no funil do catálogo.",
  },
  {
    term: "Data-base",
    text: "Venda finalizada conta na data em que foi finalizada; pedido pendente conta na data em que foi criado; cancelado, na data do cancelamento. Por isso um pedido criado em um dia pode vender em outro.",
  },
  {
    term: "Cancelados",
    text: "Pedidos cancelados no período (pela data do cancelamento). Não entram em vendas, ticket médio, lucro nem margem.",
  },
  {
    term: "Denominador da margem",
    text: "A margem conhecida divide o lucro pela receita só dos itens com custo cadastrado, não pela receita total. Por isso ela aparece junto da cobertura de custos.",
  },
  {
    term: "Amostra pequena",
    text: "Com menos de 10 visitantes no período, percentuais de conversão e rankings por visita não são mostrados: só as contagens.",
  },
  {
    term: "Comparação",
    text: "Sempre escrita ao lado do percentual: hoje compara com ontem até a mesma hora; mês compara com o mesmo número de dias do mês anterior; os demais, com o período anterior do mesmo tamanho.",
  },
];

export function MetricsGlossary() {
  return (
    <details className="mt-5 rounded-2xl bg-white" style={CARD_SHADOW}>
      <summary className="cursor-pointer list-none px-5 py-4 text-sm font-bold text-texto">
        O que cada número significa
        <span className="ml-2 text-[11px] font-medium text-cinza">(dicionário de métricas)</span>
      </summary>
      <dl className="grid gap-x-8 border-t border-rosa/10 px-5 pb-4 sm:grid-cols-2">
        {GLOSSARY.map((entry) => (
          <div key={entry.term} className="border-b border-rosa/10 py-3 last:border-b-0">
            <dt className="text-xs font-extrabold text-texto">{entry.term}</dt>
            <dd className="mt-0.5 text-[11px] leading-5 text-cinza">{entry.text}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
