"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { AdminNotice, ConfirmDialog } from "@/components/admin/AdminUx";
import { matchesCounterSaleQuery } from "@/lib/counter-sale-search";
import { money } from "@/lib/money";
import { marginPct } from "@/lib/pricing";
import {
  discountPercent,
  formatMoneyInput,
  parseMoney,
  priceFromPercent,
  promoPriceError,
} from "@/lib/promotions";

export type PromoProduct = {
  id: string;
  name: string;
  brand: string;
  sku: string | null;
  image: string | null;
  price: number;
  promoPrice: number | null;
  cost: number | null;
  stockQty: number;
  hasVariantPrices: boolean;
  variantTerms: string[];
};

type DraftRow = { productId: string; text: string };
type Notice = { tone: "success" | "error"; message: string } | null;

const MAX_RESULTS = 8;

function isOnOffer(product: PromoProduct) {
  return product.promoPrice !== null && product.promoPrice > 0 && product.promoPrice < product.price;
}

function Thumb({ src }: { src: string | null }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-xl border border-rosa/10 object-cover" />
  ) : (
    <span
      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-rosa/10 text-[10px] text-cinza"
      aria-hidden="true"
    >
      sem foto
    </span>
  );
}

// Tela de promoções em lote: monta a lista (produto + preço promocional) e aplica tudo
// de uma vez. As promoções ativas aparecem embaixo, com opção de alterar ou encerrar.
export function PromotionsManager({ products }: { products: PromoProduct[] }) {
  const router = useRouter();
  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);

  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<DraftRow[]>([]);
  const [percent, setPercent] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState<PromoProduct[] | null>(null);

  const inDraft = useMemo(() => new Set(draft.map((row) => row.productId)), [draft]);
  const trimmed = query.trim();

  const matches = useMemo(() => {
    if (!trimmed) return [];
    return products.filter(
      (product) =>
        !inDraft.has(product.id) &&
        matchesCounterSaleQuery([product.name, product.brand, product.sku, ...product.variantTerms], trimmed)
    );
  }, [products, trimmed, inDraft]);
  const shown = matches.slice(0, MAX_RESULTS);

  const active = useMemo(
    () => products.filter((product) => isOnOffer(product) && !inDraft.has(product.id)),
    [products, inDraft]
  );

  function addToDraft(product: PromoProduct) {
    setNotice(null);
    setDraft((current) => [
      { productId: product.id, text: isOnOffer(product) ? formatMoneyInput(product.promoPrice as number) : "" },
      ...current,
    ]);
    setQuery("");
  }

  function setText(productId: string, text: string) {
    setDraft((current) => current.map((row) => (row.productId === productId ? { ...row, text } : row)));
  }

  function removeRow(productId: string) {
    setDraft((current) => current.filter((row) => row.productId !== productId));
  }

  function applyPercent() {
    const value = parseMoney(percent);
    if (value === null || value >= 100) {
      setNotice({ tone: "error", message: "Informe um desconto entre 1 e 99%." });
      return;
    }
    setNotice(null);
    setDraft((current) =>
      current.map((row) => {
        const product = byId.get(row.productId);
        const next = product ? priceFromPercent(product.price, value) : null;
        return next === null ? row : { ...row, text: formatMoneyInput(next) };
      })
    );
  }

  function rowError(row: DraftRow) {
    const product = byId.get(row.productId);
    if (!product) return "Produto não encontrado.";
    return promoPriceError(product.price, parseMoney(row.text));
  }

  const errorCount = draft.filter((row) => rowError(row) !== null).length;

  async function send(items: { productId: string; promoPrice: number | null }[]) {
    const response = await fetch("/api/admin/promotions", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? "Não foi possível salvar as promoções.");
  }

  async function saveDraft() {
    setShowErrors(true);
    if (draft.length === 0 || errorCount > 0) return;
    setSaving(true);
    setNotice(null);
    try {
      await send(draft.map((row) => ({ productId: row.productId, promoPrice: parseMoney(row.text) })));
      setNotice({
        tone: "success",
        message: `${draft.length} promoç${draft.length === 1 ? "ão aplicada" : "ões aplicadas"}. Já valem no site e no balcão.`,
      });
      setDraft([]);
      setShowErrors(false);
      router.refresh();
    } catch (error) {
      setNotice({ tone: "error", message: error instanceof Error ? error.message : "Erro ao salvar." });
    } finally {
      setSaving(false);
    }
  }

  async function endPromotions(targets: PromoProduct[]) {
    setSaving(true);
    setNotice(null);
    try {
      await send(targets.map((product) => ({ productId: product.id, promoPrice: null })));
      setNotice({
        tone: "success",
        message: `${targets.length} promoç${targets.length === 1 ? "ão encerrada" : "ões encerradas"}. Os produtos voltaram ao preço normal.`,
      });
      setConfirmEnd(null);
      router.refresh();
    } catch (error) {
      setNotice({ tone: "error", message: error instanceof Error ? error.message : "Erro ao encerrar." });
      setConfirmEnd(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="pb-28">
      {notice && (
        <AdminNotice tone={notice.tone} className="mb-3">
          {notice.message}
        </AdminNotice>
      )}

      {/* Busca com foto */}
      <div className="relative">
        <Search
          size={18}
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cinza"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar produto para a promoção (nome, marca ou código)"
          aria-label="Buscar produto para a promoção"
          autoComplete="off"
          className="input min-h-[48px] w-full !pl-10 !pr-10 !text-base"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Limpar busca"
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-cinza"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      {trimmed && (
        <div className="mt-2">
          {shown.length === 0 ? (
            <p className="rounded-2xl bg-white p-4 text-center text-sm text-cinza shadow-sm">
              Nenhum produto encontrado para “{trimmed}”.
            </p>
          ) : (
            <>
              <p className="mb-1.5 text-[11px] text-cinza" aria-live="polite">
                {matches.length > MAX_RESULTS
                  ? `Mostrando ${MAX_RESULTS} de ${matches.length}. Digite mais letras para refinar.`
                  : `${matches.length} produto(s). Toque no certo para adicionar.`}
              </p>
              <ul className="grid gap-2">
                {shown.map((product) => (
                  <li key={product.id}>
                    <button
                      type="button"
                      onClick={() => addToDraft(product)}
                      className="flex w-full items-center gap-3 rounded-2xl bg-white p-2.5 text-left shadow-sm transition hover:shadow-md"
                    >
                      <Thumb src={product.image} />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-sm font-bold leading-snug text-texto">{product.name}</span>
                        <span className="mt-0.5 block truncate text-[11px] text-cinza">
                          {product.brand}
                          {product.sku ? ` · ${product.sku}` : ""}
                        </span>
                        <span className="mt-0.5 block text-xs font-bold text-rosa-profundo">
                          {isOnOffer(product) ? (
                            <>
                              {money(product.promoPrice as number)}{" "}
                              <span className="font-normal text-cinza line-through">{money(product.price)}</span>{" "}
                              <span className="font-normal text-cinza">(já em promoção)</span>
                            </>
                          ) : (
                            money(product.price)
                          )}
                        </span>
                      </span>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rosa-profundo text-white">
                        <Plus size={18} aria-hidden="true" />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {/* Lista da nova promoção */}
      <section className="mt-5" aria-label="Nova promoção">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-sm font-bold text-texto">
            Nova promoção {draft.length > 0 && <span className="font-normal text-cinza">({draft.length} item(ns))</span>}
          </h2>
          {draft.length > 1 && (
            <div className="flex items-center gap-1.5">
              <label htmlFor="promo-percent" className="text-[11px] text-cinza">
                Mesmo desconto em todos
              </label>
              <input
                id="promo-percent"
                inputMode="decimal"
                value={percent}
                onChange={(event) => setPercent(event.target.value)}
                placeholder="%"
                className="input !w-16 !px-2 !py-1.5 text-center text-sm"
              />
              <button
                type="button"
                onClick={applyPercent}
                className="rounded-xl border border-rosa/30 px-3 py-1.5 text-xs font-bold text-rosa-profundo"
              >
                Aplicar
              </button>
            </div>
          )}
        </div>

        {draft.length === 0 ? (
          <p className="mt-2 rounded-2xl border border-dashed border-rosa/20 bg-white p-6 text-center text-xs text-cinza">
            Busque um produto acima e toque nele para entrar na lista. Depois é só colocar o preço promocional de cada um.
          </p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {draft.map((row) => {
              const product = byId.get(row.productId);
              if (!product) return null;
              const promo = parseMoney(row.text);
              const error = showErrors ? rowError(row) : null;
              const validPromo = promo !== null && promo < product.price;
              const belowCost = validPromo && product.cost !== null && promo < product.cost;
              return (
                <li key={row.productId} className="rounded-2xl bg-white p-3 shadow-sm">
                  <div className="flex items-start gap-3">
                    <Thumb src={product.image} />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-bold leading-snug text-texto">{product.name}</p>
                      <p className="mt-0.5 text-[11px] text-cinza">
                        Preço normal {money(product.price)} · estoque {product.stockQty}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeRow(row.productId)}
                      aria-label={`Tirar ${product.name} da lista`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-cinza hover:bg-rosa/10"
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <label className="text-xs font-bold text-texto" htmlFor={`promo-${row.productId}`}>
                      Preço promocional
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-cinza">R$</span>
                      <input
                        id={`promo-${row.productId}`}
                        inputMode="decimal"
                        value={row.text}
                        onChange={(event) => setText(row.productId, event.target.value)}
                        placeholder="0,00"
                        aria-invalid={error ? true : undefined}
                        className="input !w-28 !pl-8 !pr-2 !py-2 text-base font-bold"
                      />
                    </div>
                    {validPromo && (
                      <span className="rounded-full bg-rosa/10 px-2 py-0.5 text-[11px] font-bold text-rosa-profundo">
                        −{discountPercent(product.price, promo)}%
                      </span>
                    )}
                  </div>
                  {belowCost && (
                    <p className="mt-1.5 text-[11px] font-bold text-red-700">
                      Abaixo do custo ({money(product.cost as number)}): você vende com prejuízo.
                    </p>
                  )}
                  {validPromo && !belowCost && product.cost !== null && (
                    <p className="mt-1.5 text-[11px] text-cinza">
                      Margem com a promoção: {Math.round(marginPct(promo, product.cost))}%
                    </p>
                  )}
                  {product.hasVariantPrices && (
                    <p className="mt-1.5 text-[11px] text-amber-800">
                      Este produto tem variações com preço próprio; elas não mudam por aqui.
                    </p>
                  )}
                  {error && <p className="mt-1.5 text-[11px] font-bold text-red-700">{error}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Promoções ativas */}
      <section className="mt-8" aria-label="Promoções ativas">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-texto">
            Promoções ativas <span className="font-normal text-cinza">({active.length})</span>
          </h2>
          {active.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmEnd(active)}
              disabled={saving}
              className="rounded-xl border border-red-200 px-3 py-1.5 text-xs font-bold text-red-700 disabled:opacity-50"
            >
              Encerrar todas
            </button>
          )}
        </div>
        {active.length === 0 ? (
          <p className="mt-2 rounded-2xl bg-white p-5 text-center text-xs text-cinza shadow-sm">
            Nenhum produto em promoção agora.
          </p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {active.map((product) => (
              <li key={product.id} className="flex items-center gap-3 rounded-2xl bg-white p-2.5 shadow-sm">
                <Thumb src={product.image} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-bold leading-snug text-texto">{product.name}</p>
                  <p className="mt-0.5 text-xs">
                    <span className="font-extrabold text-rosa-profundo">{money(product.promoPrice as number)}</span>{" "}
                    <span className="text-cinza line-through">{money(product.price)}</span>{" "}
                    <span className="font-bold text-rosa-profundo">
                      −{discountPercent(product.price, product.promoPrice as number)}%
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => addToDraft(product)}
                  aria-label={`Alterar a promoção de ${product.name}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-rosa/20 text-rosa-profundo"
                >
                  <Pencil size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEnd([product])}
                  disabled={saving}
                  aria-label={`Encerrar a promoção de ${product.name}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-red-200 text-red-700 disabled:opacity-50"
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Barra fixa para aplicar */}
      {draft.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-rosa/10 bg-white/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <p className="min-w-0 flex-1 text-xs text-cinza">
              {showErrors && errorCount > 0 ? (
                <span className="font-bold text-red-700">Corrija {errorCount} preço(s) acima.</span>
              ) : (
                <>
                  <span className="font-bold text-texto">{draft.length}</span> produto(s) na promoção
                </>
              )}
            </p>
            <button
              type="button"
              onClick={saveDraft}
              disabled={saving}
              className="min-h-[44px] rounded-full bg-rosa-profundo px-6 text-sm font-bold text-white disabled:opacity-50"
            >
              {saving ? "Aplicando…" : "Aplicar promoção"}
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmEnd !== null}
        title={confirmEnd && confirmEnd.length > 1 ? "Encerrar todas as promoções?" : "Encerrar esta promoção?"}
        message={
          confirmEnd && confirmEnd.length > 1
            ? `${confirmEnd.length} produtos voltam ao preço normal, no site e no balcão.`
            : confirmEnd?.[0]
              ? `${confirmEnd[0].name} volta ao preço normal (${money(confirmEnd[0].price)}).`
              : ""
        }
        confirmLabel="Encerrar"
        danger
        busy={saving}
        onConfirm={async () => {
          if (confirmEnd) await endPromotions(confirmEnd);
        }}
        onCancel={() => setConfirmEnd(null)}
      />
    </div>
  );
}
