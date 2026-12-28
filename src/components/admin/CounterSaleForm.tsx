"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  activePaymentProviders,
  findPaymentRule,
  type PaymentSettingsConfig,
} from "@/lib/payment-settings";
import { matchesCounterSaleQuery } from "@/lib/counter-sale-search";
import {
  COUNTER_SALE_CHANNELS,
  DEFAULT_COUNTER_SALE_CHANNEL,
  normalizeCounterSaleChannel,
  type CounterSaleChannel,
} from "@/lib/sales-channel";
import { COUNTER_SALE_DELIVERY_OPTIONS, type CounterSaleDelivery } from "@/lib/counter-sale-delivery";

type Variant = {
  id: string;
  name: string;
  sku: string | null;
  price: number | null;
  promoPrice: number | null;
  stockQty: number;
};

type Product = {
  id: string;
  name: string;
  brand: string;
  sku: string | null;
  price: number;
  promoPrice: number | null;
  stockQty: number;
  imageUrl: string | null;
  category: { id: string; name: string; slug: string } | null;
  variants: Variant[];
};

type CartLine = {
  key: string;
  productId: string;
  variantId: string | null;
  name: string;
  variantName: string | null;
  sku: string | null;
  qty: number;
  stockQty: number;
  unitPrice: number;
  imageUrl: string | null;
};

export type InitialCounterSale = {
  orderId: string;
  orderNumber: number;
  customerName: string;
  customerPhone: string;
  notes: string;
  items: Array<{
    productId: string;
    variantId: string | null;
    qty: number;
  }>;
};

type PaymentMethod = "PIX" | "DINHEIRO" | "DEBITO" | "CREDITO" | "LINK";
type LastAddition = { key: string; previousQty: number } | null;
type Tab = "FAVORITOS" | "TODOS" | string;
type Toast = { text: string; tone: "ok" | "error"; undo: boolean };

const FAVORITES_KEY = "sramake_counter_sale_favorites_v1";
const SALES_CHANNEL_KEY = "sramake_counter_sale_channel_v1";
const PAGE_SIZE = 16;

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function money(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function parseMoney(value: string) {
  let normalized = value.trim().replace(/\s/g, "");
  if (normalized.includes(",") && normalized.includes(".")) {
    normalized = normalized.replace(/\./g, "").replace(",", ".");
  } else if (normalized.includes(",")) {
    normalized = normalized.replace(",", ".");
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function productPrice(product: Product) {
  return product.promoPrice ?? product.price;
}

function productAvailable(product: Product) {
  return product.variants.length > 0
    ? product.variants.reduce((sum, variant) => sum + Math.max(0, variant.stockQty), 0)
    : Math.max(0, product.stockQty);
}

function buildInitialCart(products: Product[], initialSale?: InitialCounterSale | null): CartLine[] {
  if (!initialSale) return [];

  return initialSale.items.flatMap((item) => {
    const product = products.find((candidate) => candidate.id === item.productId);
    if (!product) return [];

    const variant = item.variantId
      ? product.variants.find((candidate) => candidate.id === item.variantId) ?? null
      : null;
    if (item.variantId && !variant) return [];

    const stockQty = variant ? variant.stockQty : product.stockQty;
    const qty = Math.min(Math.max(0, stockQty), Math.max(1, item.qty));
    if (qty <= 0) return [];

    return [{
      key: `${product.id}:${variant?.id ?? "base"}`,
      productId: product.id,
      variantId: variant?.id ?? null,
      name: product.name,
      variantName: variant?.name ?? null,
      sku: variant?.sku ?? product.sku,
      qty,
      stockQty,
      unitPrice: productPrice(product),
      imageUrl: product.imageUrl,
    }];
  });
}

function newSaleToken() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `sale-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// Campo de quantidade: o texto só vira quantidade ao sair do campo ou apertar
// Enter. Antes, apagar o número (ou digitar uma letra) removia o item da venda.
function QtyInput({ value, max, onCommit }: { value: number; max: number; onCommit: (next: number) => void }) {
  const [text, setText] = useState(String(value));
  const [seen, setSeen] = useState(value);

  if (seen !== value) {
    setSeen(value);
    setText(String(value));
  }

  const commit = () => {
    if (text.trim() === "") {
      setText(String(value));
      return;
    }
    const next = Number(text);
    if (!Number.isFinite(next)) {
      setText(String(value));
      return;
    }
    onCommit(next);
    // Passou do estoque: o campo mostra o limite, que é o que a venda guarda.
    setText(String(Math.min(max, Math.max(0, Math.floor(next)))));
  };

  return (
    <input
      value={text}
      onChange={(event) => setText(event.target.value.replace(/\D/g, "").slice(0, 4))}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        }
      }}
      inputMode="numeric"
      aria-label="Quantidade"
      className="h-9 w-12 rounded-lg border border-rosa/15 text-center text-xs font-bold"
    />
  );
}

export function CounterSaleForm({
  products,
  paymentSettings,
  initialSale = null,
}: {
  products: Product[];
  paymentSettings: PaymentSettingsConfig;
  initialSale?: InitialCounterSale | null;
}) {
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const providers = useMemo(() => activePaymentProviders(paymentSettings), [paymentSettings]);

  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<CartLine[]>(() => buildInitialCart(products, initialSale));
  const [discount, setDiscount] = useState("0");
  const [miscDescription, setMiscDescription] = useState("");
  const [miscAmount, setMiscAmount] = useState("");
  // Sem forma de pagamento nem retirada/entrega pré-marcadas: a escolha é sempre da operadora do caixa.
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
  const [deliveryType, setDeliveryType] = useState<CounterSaleDelivery | "">("");
  const [selectedProviderId, setSelectedProviderId] = useState(() => providers[0]?.id ?? "");
  const [installments, setInstallments] = useState(1);
  const [cashReceived, setCashReceived] = useState("");
  const [customerName, setCustomerName] = useState(initialSale?.customerName ?? "");
  const [customerPhone, setCustomerPhone] = useState(initialSale?.customerPhone ?? "");
  const [notes, setNotes] = useState(initialSale?.notes ?? "");
  // Venda nova começa SEM canal marcado: um padrão (antes "WhatsApp") entortava o relatório de canais.
  // O último canal escolhido neste aparelho é lembrado (efeito abaixo); sem isso, é preciso escolher.
  // Ao converter um pedido já existente o seletor não aparece, então mantém o padrão de antes.
  const [salesChannel, setSalesChannel] = useState<CounterSaleChannel | "">(
    initialSale ? DEFAULT_COUNTER_SALE_CHANNEL : ""
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>("TODOS");
  const [lastAddition, setLastAddition] = useState<LastAddition>(null);
  const [saleToken, setSaleToken] = useState(() => newSaleToken());
  const [cartOpen, setCartOpen] = useState(false);
  const [variantPicker, setVariantPicker] = useState<Product | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(FAVORITES_KEY);
      const parsed = stored ? JSON.parse(stored) : [];
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (id): id is string => typeof id === "string" && products.some((product) => product.id === id)
        );
        setFavoriteIds(valid);
        if (valid.length > 0) setActiveTab("FAVORITOS");
      }
    } catch {
      // Favoritos são apenas uma conveniência local.
    }
  }, [products]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SALES_CHANNEL_KEY);
      if (saved) setSalesChannel(normalizeCounterSaleChannel(saved));
    } catch {
      // O canal lembrado é apenas uma conveniência local.
    }
  }, []);

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [activeTab, query]);

  useEffect(() => {
    if (providers.length === 0) {
      setSelectedProviderId("");
      return;
    }
    if (!providers.some((provider) => provider.id === selectedProviderId)) {
      setSelectedProviderId(providers[0].id);
    }
  }, [providers, selectedProviderId]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.tone === "error" ? 4000 : 2800);
    return () => clearTimeout(timer);
  }, [toast]);

  // Esc fecha a venda aberta ou a escolha de variação.
  useEffect(() => {
    if (!cartOpen && !variantPicker) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (variantPicker) setVariantPicker(null);
      else setCartOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [cartOpen, variantPicker]);

  useEffect(() => {
    if (!cartOpen && !variantPicker) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [cartOpen, variantPicker]);

  const categories = useMemo(() => {
    const map = new Map<string, { id: string; name: string; slug: string }>();
    products.forEach((product) => {
      if (product.category) map.set(product.category.id, product.category);
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [products]);

  const filtered = useMemo(() => {
    const q = normalize(query);
    let base = products;

    if (activeTab === "FAVORITOS") {
      base = products.filter((product) => favoriteIds.includes(product.id));
    } else if (activeTab !== "TODOS") {
      base = products.filter((product) => product.category?.id === activeTab);
    }

    if (!q) return base;

    return base.filter((product) =>
      matchesCounterSaleQuery(
        [
          product.name,
          product.brand,
          product.sku,
          ...product.variants.map((variant) => `${variant.name} ${variant.sku ?? ""}`),
        ],
        query
      )
    );
  }, [activeTab, favoriteIds, products, query]);

  const visibleProducts = filtered.slice(0, visibleCount);
  const productsSubtotal = cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
  const miscValue = Math.max(0, parseMoney(miscAmount));
  const subtotal = productsSubtotal + miscValue;
  const discountValue = Math.max(0, parseMoney(discount));
  const total = Math.max(0, subtotal - discountValue);
  const itemCount = cart.reduce((sum, item) => sum + item.qty, 0);
  const receivedValue = Math.max(0, parseMoney(cashReceived));
  const cashShort = paymentMethod === "DINHEIRO" && receivedValue + 0.0001 < total;
  const change = paymentMethod === "DINHEIRO" ? Math.max(0, receivedValue - total) : 0;

  const selectedProvider = useMemo(
    () => providers.find((provider) => provider.id === selectedProviderId),
    [providers, selectedProviderId]
  );
  const paymentNeedsProvider = paymentMethod === "DEBITO" || paymentMethod === "CREDITO" || paymentMethod === "LINK";
  const paymentRule = paymentNeedsProvider
    ? findPaymentRule(
        selectedProvider,
        paymentMethod === "DEBITO" ? "DEBIT" : paymentMethod === "LINK" ? "LINK" : "CREDIT",
        paymentMethod === "DEBITO" ? 1 : installments
      )
    : { feeRate: 0, settlementDays: 0 };
  const feeAmount = roundMoney(total * (paymentRule.feeRate / 100));
  const netAmount = roundMoney(Math.max(0, total - feeAmount));
  const installmentOptions = useMemo(() => {
    if (!selectedProvider || paymentMethod === "DEBITO") return [1];
    const rules = paymentMethod === "LINK" ? selectedProvider.linkRules : selectedProvider.creditRules;
    const values = rules.map((rule) => rule.installments).filter((value) => value >= 1 && value <= 24);
    return values.length > 0 ? Array.from(new Set(values)).sort((a, b) => a - b) : [1];
  }, [paymentMethod, selectedProvider]);
  const configuredInstallment =
    paymentMethod === "DEBITO" || !selectedProvider
      ? true
      : (paymentMethod === "LINK" ? selectedProvider.linkRules : selectedProvider.creditRules).some(
          (rule) => rule.installments === installments
        );

  const cartQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    cart.forEach((item) => map.set(item.productId, (map.get(item.productId) ?? 0) + item.qty));
    return map;
  }, [cart]);

  // No celular a venda atual fica escondida atrás do botão "Ver venda", então
  // erros e confirmações aparecem num aviso por cima da barra de baixo.
  function notify(text: string, tone: Toast["tone"], undo = false) {
    setToast({ text, tone, undo });
  }

  function focusSearch(select = false) {
    requestAnimationFrame(() => {
      searchRef.current?.focus();
      if (select) searchRef.current?.select();
    });
  }

  function clearSearch() {
    setQuery("");
    focusSearch();
  }

  function chooseSalesChannel(next: CounterSaleChannel) {
    setSalesChannel(next);
    try {
      localStorage.setItem(SALES_CHANNEL_KEY, next);
    } catch {
      // Não bloqueia o PDV.
    }
  }

  function persistFavorites(next: string[]) {
    setFavoriteIds(next);
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
    } catch {
      // Não bloqueia o PDV.
    }
  }

  function toggleFavorite(productId: string) {
    const next = favoriteIds.includes(productId)
      ? favoriteIds.filter((id) => id !== productId)
      : [...favoriteIds, productId];
    persistFavorites(next);
    if (activeTab === "FAVORITOS" && next.length === 0) setActiveTab("TODOS");
  }

  function addLine(
    product: Product,
    variant: Variant | null,
    options: { focusAfter?: boolean; selectSearch?: boolean } = {}
  ) {
    const stockQty = variant ? variant.stockQty : product.stockQty;
    if (stockQty <= 0) {
      setError("Este item está sem estoque.");
      notify("Este item está sem estoque.", "error");
      if (options.focusAfter) focusSearch(options.selectSearch);
      return;
    }

    const key = `${product.id}:${variant?.id ?? "base"}`;
    const existing = cart.find((item) => item.key === key);
    if (existing && existing.qty >= stockQty) {
      setError("A quantidade já atingiu o estoque disponível.");
      notify("A quantidade já atingiu o estoque disponível.", "error");
      if (options.focusAfter) focusSearch(options.selectSearch);
      return;
    }

    setLastAddition({ key, previousQty: existing?.qty ?? 0 });
    setCart((current) => {
      const currentLine = current.find((item) => item.key === key);
      if (currentLine) {
        return current.map((item) => item.key === key ? { ...item, qty: item.qty + 1 } : item);
      }
      return [...current, {
        key,
        productId: product.id,
        variantId: variant?.id ?? null,
        name: product.name,
        variantName: variant?.name ?? null,
        sku: variant?.sku ?? product.sku,
        qty: 1,
        stockQty,
        unitPrice: productPrice(product),
        imageUrl: product.imageUrl,
      }];
    });

    setError("");
    setVariantPicker(null);
    notify(`${product.name}${variant ? ` · ${variant.name}` : ""} adicionado`, "ok", true);
    if (options.focusAfter) focusSearch(options.selectSearch);
  }

  function chooseProduct(product: Product) {
    if (productAvailable(product) <= 0) {
      setError("Este produto está sem estoque.");
      notify("Este produto está sem estoque.", "error");
      return;
    }
    if (product.variants.length === 0) {
      addLine(product, null);
      return;
    }
    if (product.variants.length === 1) {
      addLine(product, product.variants[0]);
      return;
    }
    setVariantPicker(product);
    setError("");
  }

  function updateQty(key: string, next: number) {
    setLastAddition(null);
    setCart((current) => current
      .map((item) => item.key === key ? { ...item, qty: Math.min(item.stockQty, Math.max(0, next)) } : item)
      .filter((item) => item.qty > 0));
  }

  function undoLastAddition() {
    if (!lastAddition) return;
    setCart((current) => {
      if (lastAddition.previousQty <= 0) return current.filter((item) => item.key !== lastAddition.key);
      return current.map((item) => item.key === lastAddition.key ? { ...item, qty: lastAddition.previousQty } : item);
    });
    setLastAddition(null);
    setError("");
    setToast(null);
  }

  function tryExactScan() {
    const exact = normalize(query);
    if (!exact) return false;

    const matches: Array<{ product: Product; variant: Variant | null }> = [];
    products.forEach((product) => {
      if (product.sku && normalize(product.sku) === exact) matches.push({ product, variant: null });
      product.variants.forEach((variant) => {
        if (variant.sku && normalize(variant.sku) === exact) matches.push({ product, variant });
      });
    });

    if (matches.length !== 1) return false;
    const match = matches[0];
    if (match.variant) {
      addLine(match.product, match.variant, { focusAfter: true, selectSearch: true });
      return true;
    }
    if (match.product.variants.length > 0) {
      setVariantPicker(match.product);
      setError("");
      return true;
    }
    addLine(match.product, null, { focusAfter: true, selectSearch: true });
    return true;
  }

  function setPayment(method: PaymentMethod) {
    setPaymentMethod(method);
    setInstallments(1);
    if (method !== "DINHEIRO") setCashReceived("");
  }

  function setReceivedPreset(value: number) {
    setCashReceived(value.toFixed(2).replace(".", ","));
  }

  async function finalize() {
    if (saving) return;
    setError("");

    if (cart.length === 0) {
      setError("Adicione produtos antes de finalizar.");
      return;
    }
    if (!initialSale && !salesChannel) {
      setError("Escolha de onde veio esta venda (WhatsApp, Instagram, Presencial…) antes de finalizar.");
      return;
    }
    if (!initialSale && !deliveryType) {
      setError("Escolha se a venda é retirada ou entrega antes de finalizar.");
      return;
    }
    if (!paymentMethod) {
      setError("Escolha a forma de pagamento (Pix, Dinheiro, Débito, Crédito ou Link) antes de finalizar.");
      return;
    }
    if (miscValue > 99999.99) {
      setError("O valor de diversos é muito alto.");
      return;
    }
    if (discountValue > subtotal) {
      setError("O desconto não pode ser maior que o subtotal.");
      return;
    }
    if (paymentMethod === "DINHEIRO" && receivedValue + 0.0001 < total) {
      setError("O valor recebido é menor que o total da venda.");
      return;
    }
    if (paymentNeedsProvider && !selectedProvider) {
      setError("Cadastre e selecione uma operadora em Loja > Pagamentos e taxas.");
      return;
    }
    if ((paymentMethod === "CREDITO" || paymentMethod === "LINK") && !configuredInstallment) {
      setError("A taxa deste parcelamento ainda não foi configurada para a operadora selecionada.");
      return;
    }

    setSaving(true);
    try {
      const cardPayment = paymentNeedsProvider
        ? {
            method: paymentMethod === "LINK" ? "CREDITO" : paymentMethod,
            amount: Number(total.toFixed(2)),
            providerId: selectedProvider?.id,
            channel: paymentMethod === "LINK" ? "LINK" : "MACHINE",
            installments: paymentMethod === "DEBITO" ? 1 : installments,
          }
        : { method: paymentMethod, amount: Number(total.toFixed(2)) };

      const response = await fetch("/api/admin/counter-sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: saleToken,
          sourceOrderId: initialSale?.orderId,
          items: cart.map((item) => ({
            productId: item.productId,
            variantId: item.variantId,
            qty: item.qty,
          })),
          payments: [cardPayment],
          discount: Number(discountValue.toFixed(2)),
          miscDescription: miscDescription.trim(),
          miscAmount: Number(miscValue.toFixed(2)),
          customerName,
          customerPhone,
          notes,
          salesChannel,
          deliveryType: deliveryType || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível finalizar a venda.");

      setCart([]);
      setDiscount("0");
      setMiscDescription("");
      setMiscAmount("");
      setPaymentMethod("");
      setDeliveryType("");
      setInstallments(1);
      setCashReceived("");
      setCustomerName("");
      setCustomerPhone("");
      setNotes("");
      setLastAddition(null);
      setSaleToken(newSaleToken());
      setCartOpen(false);
      router.push(`/admin/pedidos/${data.order.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao finalizar venda.");
    } finally {
      setSaving(false);
    }
  }

  function renderCartLines() {
    if (cart.length === 0) {
      return <p className="py-6 text-center text-xs text-cinza">Nenhum produto adicionado.</p>;
    }

    return cart.map((item) => (
      <div key={item.key} className="flex gap-3 py-3">
        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-creme">
          {item.imageUrl ? (
            <img src={item.imageUrl} alt="" className="h-full w-full object-contain p-1" loading="lazy" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[9px] font-bold text-cinza">Sem foto</div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex justify-between gap-2">
            <div className="min-w-0">
              <p className="line-clamp-2 text-xs font-bold text-texto">{item.name}</p>
              {item.variantName && <p className="mt-0.5 text-[10px] text-cinza">{item.variantName}</p>}
              <p className="mt-1 text-[10px] font-bold text-rosa-profundo">{money(item.unitPrice)}</p>
            </div>
            <p className="shrink-0 text-xs font-extrabold text-texto">{money(item.unitPrice * item.qty)}</p>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <button type="button" onClick={() => updateQty(item.key, item.qty - 1)} aria-label={`Diminuir quantidade de ${item.name}`} className="h-9 w-9 rounded-lg border border-rosa/15 font-bold">−</button>
            <QtyInput value={item.qty} max={item.stockQty} onCommit={(next) => updateQty(item.key, next)} />
            <button type="button" onClick={() => updateQty(item.key, item.qty + 1)} aria-label={`Aumentar quantidade de ${item.name}`} className="h-9 w-9 rounded-lg border border-rosa/15 font-bold">+</button>
            <button type="button" onClick={() => updateQty(item.key, 0)} className="ml-auto px-1 text-[10px] font-bold text-red-600">Remover</button>
          </div>
        </div>
      </div>
    ));
  }

  function renderSalePanel(mobile = false) {
    return (
      <div className={mobile ? "flex min-h-0 flex-1 flex-col" : ""}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-texto">Venda atual</h2>
            <span className="text-xs text-cinza">{itemCount} item(ns)</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!lastAddition}
              onClick={undoLastAddition}
              className="rounded-lg border border-rosa/15 px-2 py-1.5 text-[10px] font-bold text-rosa-profundo disabled:opacity-35"
            >
              ↶ Desfazer último
            </button>
            {mobile && (
              <button type="button" onClick={() => setCartOpen(false)} aria-label="Fechar venda atual" className="flex h-9 w-9 items-center justify-center rounded-full border border-rosa/10 text-lg text-cinza">×</button>
            )}
          </div>
        </div>

        <div className={`${mobile ? "max-h-[34dvh]" : "max-h-[34vh] lg:max-h-[36vh]"} mt-3 divide-y divide-rosa/10 overflow-y-auto pr-1`}>
          {renderCartLines()}
        </div>

        <div className="mt-3 rounded-xl border border-rosa/15 bg-creme/30 p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-extrabold text-texto">Diversos</p>
              <p className="mt-0.5 text-[10px] leading-4 text-cinza">Para caixa, embalagem, laço ou outro adicional que não deve aparecer no catálogo.</p>
            </div>
            {miscValue > 0 && <span className="shrink-0 rounded-full bg-rosa/10 px-2 py-1 text-[10px] font-bold text-rosa-profundo">{money(miscValue)}</span>}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_110px]">
            <input
              value={miscDescription}
              onChange={(event) => setMiscDescription(event.target.value)}
              maxLength={120}
              placeholder="Ex.: Caixa + embalagem"
              className="min-w-0 rounded-xl border border-rosa/15 bg-white px-3 py-2 text-xs"
            />
            <input
              value={miscAmount}
              onChange={(event) => setMiscAmount(event.target.value)}
              inputMode="decimal"
              placeholder="R$ 0,00"
              className="rounded-xl border border-rosa/15 bg-white px-3 py-2 text-xs font-bold"
            />
          </div>
          <p className="mt-1.5 text-[9px] text-cinza">Esse valor entra no total da venda, mas não cria produto nem movimenta estoque.</p>
        </div>

        <div className="mt-3 border-t border-rosa/10 pt-3">
          <label className="text-[10px] font-bold uppercase text-cinza">Desconto em R$</label>
          <input value={discount} onChange={(event) => setDiscount(event.target.value)} inputMode="decimal" className="mt-1 w-full rounded-xl border border-rosa/15 px-3 py-2 text-sm" />
        </div>

        <div className="mt-3 rounded-xl bg-creme/60 p-3 text-sm">
          <div className="flex justify-between"><span className="text-cinza">Produtos</span><strong>{money(productsSubtotal)}</strong></div>
          {miscValue > 0 && <div className="mt-1 flex justify-between"><span className="text-cinza">Diversos</span><strong>+ {money(miscValue)}</strong></div>}
          {miscValue > 0 && <div className="mt-1 flex justify-between border-t border-rosa/10 pt-1"><span className="text-cinza">Subtotal</span><strong>{money(subtotal)}</strong></div>}
          {discountValue > 0 && <div className="mt-1 flex justify-between"><span className="text-cinza">Desconto</span><strong>- {money(discountValue)}</strong></div>}
          <div className="mt-2 flex justify-between border-t border-rosa/10 pt-2 text-lg"><span className="font-bold">Total</span><strong className="text-rosa-profundo">{money(total)}</strong></div>
        </div>

        <div className="mt-3">
          <p className="text-[10px] font-bold uppercase text-cinza">
            Pagamento {!paymentMethod && <span className="text-red-600">(escolha uma)</span>}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {(["PIX", "DINHEIRO", "DEBITO", "CREDITO", "LINK"] as PaymentMethod[]).map((method) => (
              <button
                key={method}
                type="button"
                onClick={() => setPayment(method)}
                className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${paymentMethod === method ? "border-rosa-profundo bg-rosa-profundo text-white" : "border-rosa/15 text-cinza"}`}
              >
                {method === "DEBITO" ? "Débito" : method === "CREDITO" ? "Crédito" : method === "DINHEIRO" ? "Dinheiro" : method === "LINK" ? "Link de pagamento" : "Pix"}
              </button>
            ))}
          </div>
        </div>

        {paymentMethod === "DINHEIRO" && (
          <div className="mt-3 rounded-xl border border-rosa/15 p-3">
            <label className="text-[10px] font-bold uppercase text-cinza">Valor recebido</label>
            <input value={cashReceived} onChange={(event) => setCashReceived(event.target.value)} inputMode="decimal" placeholder="0,00" className="mt-1 w-full rounded-xl border border-rosa/15 px-3 py-2.5 text-base font-bold" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setReceivedPreset(total)} className="rounded-lg bg-creme px-2 py-1.5 text-[10px] font-bold">Valor exato</button>
              {[5, 10, 20].map((extra) => (
                <button key={extra} type="button" onClick={() => setReceivedPreset(total + extra)} className="rounded-lg bg-creme px-2 py-1.5 text-[10px] font-bold">+ R$ {extra}</button>
              ))}
            </div>
            <div className={`mt-3 rounded-lg px-3 py-2 ${cashShort ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}`}>
              {cashShort ? <p className="text-xs font-bold">Faltam {money(Math.max(0, total - receivedValue))}</p> : (
                <div className="flex items-center justify-between"><span className="text-xs font-bold">Troco</span><strong className="text-lg">{money(change)}</strong></div>
              )}
            </div>
          </div>
        )}

        {paymentNeedsProvider && (
          <div className="mt-3 rounded-xl border border-rosa/15 p-3">
            {providers.length === 0 ? (
              <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">Nenhuma operadora ativa. <a href="/admin/loja" className="font-bold underline">Configure em Loja → Pagamentos e taxas</a> antes de finalizar no cartão.</div>
            ) : (
              <>
                <label className="text-[10px] font-bold uppercase text-cinza">Operadora / banco</label>
                <select
                  value={selectedProviderId}
                  onChange={(event) => { setSelectedProviderId(event.target.value); setInstallments(1); }}
                  className="mt-1 w-full rounded-xl border border-rosa/15 bg-white px-3 py-2.5 text-sm font-bold text-texto"
                >
                  {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
                </select>

                {(paymentMethod === "CREDITO" || paymentMethod === "LINK") && (
                  <div className="mt-3">
                    <label className="text-[10px] font-bold uppercase text-cinza">Parcelas</label>
                    <select value={installments} onChange={(event) => setInstallments(Number(event.target.value))} className="mt-1 w-full rounded-xl border border-rosa/15 bg-white px-3 py-2.5 text-sm font-bold text-texto">
                      {installmentOptions.map((value) => <option key={value} value={value}>{value}x de {money(total / value)}</option>)}
                    </select>
                  </div>
                )}

                <div className="mt-3 rounded-xl bg-creme/60 p-3 text-xs">
                  <div className="flex justify-between gap-3"><span className="text-cinza">Taxa da operadora</span><strong>{paymentRule.feeRate.toFixed(2).replace(".", ",")}%</strong></div>
                  <div className="mt-1 flex justify-between gap-3"><span className="text-cinza">Valor da taxa</span><strong>- {money(feeAmount)}</strong></div>
                  <div className="mt-1 flex justify-between gap-3"><span className="text-cinza">Líquido previsto</span><strong className="text-rosa-profundo">{money(netAmount)}</strong></div>
                  <div className="mt-2 border-t border-rosa/10 pt-2 text-[10px] font-bold">
                    {paymentMethod === "LINK"
                      ? `A receber${paymentRule.settlementDays > 0 ? ` · previsão em ${paymentRule.settlementDays} dia(s)` : ""}`
                      : paymentRule.settlementDays > 0 ? `A receber em ${paymentRule.settlementDays} dia(s)` : "Recebido na hora"}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {!initialSale && (
          <div
            className={`mt-3 rounded-xl border p-3 ${
              !deliveryType && error ? "border-red-300 bg-red-50/40" : "border-rosa/10"
            }`}
          >
            <p className="text-xs font-bold text-texto">
              Retirada ou entrega? {!deliveryType && <span className="text-red-600">(escolha uma)</span>}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {COUNTER_SALE_DELIVERY_OPTIONS.map((item) => {
                const active = item.value === deliveryType;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setDeliveryType(item.value)}
                    aria-pressed={active}
                    className={`rounded-xl border px-3 py-2 text-[11px] font-bold ${
                      active
                        ? "border-rosa-profundo bg-rosa-profundo text-white"
                        : "border-rosa/15 bg-white text-cinza"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {!initialSale && (
          <div
            className={`mt-3 rounded-xl border p-3 ${
              !salesChannel && error ? "border-red-300 bg-red-50/40" : "border-rosa/10"
            }`}
          >
            <p className="text-xs font-bold text-texto">
              De onde veio esta venda? {!salesChannel && <span className="text-red-600">(escolha uma)</span>}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {COUNTER_SALE_CHANNELS.map((item) => {
                const active = item.value === salesChannel;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => chooseSalesChannel(item.value)}
                    aria-pressed={active}
                    className={`rounded-xl border px-3 py-2 text-[11px] font-bold ${
                      active
                        ? "border-rosa-profundo bg-rosa-profundo text-white"
                        : "border-rosa/15 bg-white text-cinza"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <details className="mt-3 rounded-xl border border-rosa/10 p-3" open={Boolean(initialSale)}>
          <summary className="cursor-pointer text-xs font-bold text-texto">Cliente e observações (opcional)</summary>
          <div className="mt-3 grid gap-2">
            <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="Nome do cliente" className="rounded-xl border border-rosa/15 px-3 py-2 text-xs" />
            <input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder="Telefone/WhatsApp" inputMode="tel" className="rounded-xl border border-rosa/15 px-3 py-2 text-xs" />
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Observações da venda" rows={2} className="rounded-xl border border-rosa/15 px-3 py-2 text-xs" />
          </div>
        </details>

        {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}

        <div className={mobile ? "sticky bottom-0 -mx-4 mt-4 border-t border-rosa/10 bg-white px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3" : ""}>
          <button
            type="button"
            disabled={saving || cart.length === 0 || cashShort || (paymentNeedsProvider && providers.length === 0)}
            onClick={finalize}
            className="w-full rounded-xl bg-rosa-profundo px-4 py-3.5 text-sm font-extrabold text-white disabled:opacity-50"
          >
            {saving ? "Finalizando..." : `Finalizar venda · ${money(total)}`}
          </button>
          <p className="mt-2 text-center text-[10px] text-cinza">Estoque baixado e venda registrada ao finalizar.</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {initialSale && (
        <div className="mb-4 rounded-2xl border border-rosa/20 bg-white p-4 shadow-sm">
          <p className="text-xs font-extrabold text-rosa-profundo">Pedido #{initialSale.orderNumber} carregado na venda</p>
          <p className="mt-1 text-[11px] leading-5 text-cinza">Revise os itens, acrescente o que foi combinado no WhatsApp e escolha o pagamento antes de finalizar. O pedido original permanece no histórico.</p>
        </div>
      )}

      <div className="grid gap-4 pb-24 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:pb-0">
        <section className="min-w-0 overflow-visible rounded-2xl bg-white shadow-sm">
          <div className="sticky top-0 z-20 rounded-t-2xl border-b border-rosa/10 bg-white p-3 sm:p-4">
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-cinza">⌕</span>
              <input
                ref={searchRef}
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (!tryExactScan() && filtered.length === 1) chooseProduct(filtered[0]);
                  }
                }}
                placeholder="Buscar produto, marca, SKU ou EAN"
                aria-label="Buscar produto, marca, SKU ou EAN"
                className="w-full rounded-xl border border-rosa/20 py-3 pl-9 pr-10 text-sm outline-none focus:border-rosa-profundo"
              />
              {query && <button type="button" onClick={clearSearch} aria-label="Limpar busca" className="absolute inset-y-0 right-2 my-auto flex h-8 w-8 items-center justify-center rounded-full text-lg text-cinza hover:bg-creme">×</button>}
            </div>
            <p className="mt-1 hidden text-[10px] text-cinza sm:block">EAN/SKU exato + Enter adiciona. A busca permanece para incluir novamente sem pesquisar de novo.</p>

            <div className="mt-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {favoriteIds.length > 0 && (
                <button type="button" onClick={() => setActiveTab("FAVORITOS")} className={`whitespace-nowrap rounded-full px-3 py-2 text-[11px] font-bold ${activeTab === "FAVORITOS" ? "bg-rosa-profundo text-white" : "bg-creme text-cinza"}`}>★ Favoritos</button>
              )}
              <button type="button" onClick={() => setActiveTab("TODOS")} className={`whitespace-nowrap rounded-full px-3 py-2 text-[11px] font-bold ${activeTab === "TODOS" ? "bg-rosa-profundo text-white" : "bg-creme text-cinza"}`}>Todos</button>
              {categories.map((category) => (
                <button key={category.id} type="button" onClick={() => setActiveTab(category.id)} className={`whitespace-nowrap rounded-full px-3 py-2 text-[11px] font-bold ${activeTab === category.id ? "bg-rosa-profundo text-white" : "bg-creme text-cinza"}`}>{category.name}</button>
              ))}
            </div>
          </div>

          <div className="p-3 sm:p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-xs font-bold text-texto">
                {activeTab === "FAVORITOS" ? "Favoritos" : activeTab === "TODOS" ? "Todos os produtos" : categories.find((category) => category.id === activeTab)?.name ?? "Produtos"}
              </p>
              <span className="text-[10px] text-cinza">{filtered.length} encontrado(s)</span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {visibleProducts.map((product) => {
                const available = productAvailable(product);
                const isFavorite = favoriteIds.includes(product.id);
                const quantityInSale = cartQtyByProduct.get(product.id) ?? 0;

                return (
                  <article key={product.id} className={`relative isolate overflow-hidden rounded-xl border bg-white ${available > 0 ? "border-rosa/10" : "border-gray-200 opacity-60"}`}>
                    <button type="button" disabled={available <= 0} onClick={() => chooseProduct(product)} aria-label={`Selecionar ${product.name}`} className="absolute inset-0 z-0 disabled:cursor-not-allowed" />
                    <button type="button" onClick={() => toggleFavorite(product.id)} aria-label={isFavorite ? "Remover dos favoritos" : "Adicionar aos favoritos"} className="absolute right-2 top-2 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-base text-rosa-profundo shadow">{isFavorite ? "★" : "☆"}</button>

                    <div className="pointer-events-none relative z-[1]">
                      <div className="aspect-[4/3] w-full bg-creme/70">
                        {product.imageUrl ? <img src={product.imageUrl} alt={product.name} loading="lazy" className="h-full w-full object-contain p-2" /> : <div className="flex h-full items-center justify-center text-[10px] font-semibold text-cinza">Sem foto</div>}
                      </div>
                      <div className="p-2.5 pb-12">
                        <p className="line-clamp-2 min-h-9 text-xs font-bold leading-4 text-texto">{product.name}</p>
                        <p className="mt-0.5 truncate text-[10px] text-cinza">{product.brand}</p>
                        <div className="mt-2 flex items-end justify-between gap-1">
                          <span className="text-sm font-extrabold text-rosa-profundo">{money(productPrice(product))}</span>
                          <span className={`text-[9px] font-bold ${available > 0 ? "text-green-700" : "text-red-600"}`}>{available > 0 ? `Est. ${available}` : "Sem estoque"}</span>
                        </div>
                        {product.variants.length > 1 && available > 0 && <p className="mt-1.5 text-[9px] font-bold text-rosa-profundo">Escolher entre {product.variants.length} opções</p>}
                      </div>
                    </div>

                    {available > 0 && (
                      <>
                        {quantityInSale > 0 && <span className="absolute bottom-3 left-2.5 z-20 rounded-full bg-rosa/10 px-2 py-1 text-[9px] font-extrabold text-rosa-profundo">{quantityInSale} na venda</span>}
                        <button type="button" onClick={() => chooseProduct(product)} aria-label={`Adicionar mais uma unidade de ${product.name}`} className="absolute bottom-2 right-2 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-rosa-profundo text-xl font-bold leading-none text-white shadow-md active:scale-95">+</button>
                      </>
                    )}
                  </article>
                );
              })}
            </div>

            {filtered.length === 0 && <div className="rounded-xl border border-dashed border-rosa/20 p-8 text-center text-xs text-cinza">Nenhum produto encontrado nesta seção.</div>}

            {visibleCount < filtered.length && (
              <div className="mt-4 flex justify-center">
                <button type="button" onClick={() => setVisibleCount((current) => current + PAGE_SIZE)} className="rounded-full border border-rosa-profundo/20 bg-white px-5 py-2.5 text-xs font-bold text-rosa-profundo">Carregar mais produtos</button>
              </div>
            )}
          </div>
        </section>

        <aside className="hidden h-fit rounded-2xl bg-white p-4 shadow-sm lg:sticky lg:top-4 lg:block">{renderSalePanel(false)}</aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-rosa/15 bg-white/95 px-3 pb-[calc(0.65rem+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-8px_24px_rgba(35,20,42,0.08)] backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-lg items-center gap-3">
          <button type="button" onClick={() => setCartOpen(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-creme text-lg">
              🛍️
              {itemCount > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rosa-profundo px-1 text-[9px] font-bold text-white">{itemCount}</span>}
            </div>
            <div className="min-w-0"><p className="text-[10px] text-cinza">{itemCount} item(ns)</p><p className="truncate text-sm font-extrabold text-rosa-profundo">{money(total)}</p></div>
          </button>
          <button type="button" onClick={() => setCartOpen(true)} className="shrink-0 rounded-xl bg-rosa-profundo px-5 py-3 text-xs font-bold text-white">Ver venda</button>
        </div>
      </div>

      {toast && !cartOpen && !variantPicker && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3 lg:hidden">
          <div
            role={toast.tone === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex max-w-sm items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs font-bold shadow-lg ${
              toast.tone === "error" ? "bg-red-600 text-white" : "bg-texto text-white"
            }`}
          >
            <span className="min-w-0 flex-1">{toast.text}</span>
            {toast.undo && lastAddition && (
              <button type="button" onClick={undoLastAddition} className="shrink-0 rounded-lg bg-white/15 px-2.5 py-1.5 text-[11px] font-extrabold">
                Desfazer
              </button>
            )}
          </div>
        </div>
      )}

      {cartOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Venda atual">
          <button type="button" aria-label="Fechar venda atual" onClick={() => setCartOpen(false)} className="absolute inset-0 bg-black/35" />
          <section className="absolute inset-x-0 bottom-0 flex max-h-[90dvh] flex-col rounded-t-3xl bg-white p-4 shadow-2xl">
            <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-gray-300" />
            <div className="min-h-0 overflow-y-auto">{renderSalePanel(true)}</div>
          </section>
        </div>
      )}

      {variantPicker && (
        <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Escolha a opção">
          <button type="button" aria-label="Fechar seleção de variação" onClick={() => setVariantPicker(null)} className="absolute inset-0 bg-black/35" />
          <section className="absolute inset-x-0 bottom-0 mx-auto max-h-[80dvh] max-w-lg overflow-y-auto rounded-t-3xl bg-white p-4 shadow-2xl sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,520px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
            <div className="flex items-start gap-3">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-creme">
                {variantPicker.imageUrl ? <img src={variantPicker.imageUrl} alt={variantPicker.name} className="h-full w-full object-contain p-1.5" /> : <div className="flex h-full items-center justify-center text-[9px] text-cinza">Sem foto</div>}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-wide text-rosa-profundo">Escolha a opção</p>
                <h3 className="mt-1 text-sm font-bold text-texto">{variantPicker.name}</h3>
                <p className="mt-0.5 text-[10px] text-cinza">{variantPicker.brand}</p>
              </div>
              <button type="button" onClick={() => setVariantPicker(null)} aria-label="Fechar" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-rosa/10 text-lg text-cinza">×</button>
            </div>

            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {variantPicker.variants.map((variant) => {
                const lineKey = `${variantPicker.id}:${variant.id}`;
                const currentQty = cart.find((item) => item.key === lineKey)?.qty ?? 0;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    disabled={variant.stockQty <= 0 || currentQty >= variant.stockQty}
                    onClick={() => addLine(variantPicker, variant)}
                    className="flex items-center justify-between gap-3 rounded-xl border border-rosa/15 px-3 py-3 text-left disabled:cursor-not-allowed disabled:bg-gray-50 disabled:opacity-50"
                  >
                    <div className="min-w-0"><p className="truncate text-xs font-bold text-texto">{variant.name}</p><p className="mt-0.5 text-[10px] text-cinza">Estoque {variant.stockQty}{currentQty > 0 ? ` · ${currentQty} na venda` : ""}</p></div>
                    <div className="flex shrink-0 items-center gap-2"><strong className="text-xs text-rosa-profundo">{money(productPrice(variantPicker))}</strong><span className="flex h-7 w-7 items-center justify-center rounded-full bg-rosa-profundo text-base font-bold text-white">+</span></div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
