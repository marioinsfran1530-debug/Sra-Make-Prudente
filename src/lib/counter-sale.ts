import { prisma } from "@/lib/prisma";
import { invalidateCatalog } from "@/lib/catalog-revalidate";
import { tagStockChanges } from "@/lib/stock-ledger";
import { findPaymentRule, normalizePaymentSettings } from "@/lib/payment-settings";
import { stockWasDecremented } from "@/lib/order-rules";
import { normalizeCounterSaleChannel } from "@/lib/sales-channel";
import { normalizeCounterSaleDelivery } from "@/lib/counter-sale-delivery";

export class CounterSaleError extends Error {}

type CounterSaleItemInput = {
  productId: string;
  variantId?: string | null;
  qty: number;
};

type CounterSalePaymentInput = {
  method: "PIX" | "DINHEIRO" | "DEBITO" | "CREDITO";
  amount: number;
  providerId?: string;
  channel?: "MACHINE" | "LINK";
  installments?: number;
};

type CreateCounterSaleInput = {
  items: CounterSaleItemInput[];
  payments: CounterSalePaymentInput[];
  discount?: number;
  deliveryFee?: number;
  miscDescription?: string;
  miscAmount?: number;
  customerName?: string;
  customerPhone?: string;
  notes?: string;
  salesChannel?: string;
  deliveryType?: string;
  createdById: string;
  idempotencyKey: string;
  sourceOrderId?: string;
};

type StockRow = { id: string; stockQty: number };
type PaymentSettingsRow = { config: unknown };

type PaymentFinancialSnapshot = {
  providerId: string;
  providerName: string;
  channel: "MACHINE" | "LINK";
  installments: number;
  feeRate: number;
  feeAmount: number;
  netAmount: number;
  settlementStatus: "RECEBIDO" | "A_RECEBER";
  settlementDays: number;
  expectedAt: Date | null;
};

function cents(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function expectedSettlementDate(days: number) {
  if (days <= 0) return null;
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date;
}

async function createCounterSaleInner(input: CreateCounterSaleInput) {
  if (input.items.length === 0) throw new CounterSaleError("Adicione pelo menos um produto.");
  if (input.items.length > 100) throw new CounterSaleError("A venda possui itens demais.");

  const idempotencyKey = input.idempotencyKey.trim().slice(0, 160);
  if (idempotencyKey.length < 8) {
    throw new CounterSaleError("Identificador da venda inválido. Atualize a tela e tente novamente.");
  }
  const sourceOrderId = input.sourceOrderId?.trim() || null;
  const saleSessionId = `counter-sale:${idempotencyKey}`;
  const lockKey = sourceOrderId ? `counter-sale-source:${sourceOrderId}` : saleSessionId;

  const normalizedItems = input.items.map((item) => ({
    productId: item.productId.trim(),
    variantId: item.variantId?.trim() || null,
    qty: Math.floor(Number(item.qty)),
  }));

  for (const item of normalizedItems) {
    if (!item.productId || !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 999) {
      throw new CounterSaleError("Há um item com quantidade inválida.");
    }
  }

  const discount = cents(Number(input.discount ?? 0));
  if (!Number.isFinite(discount) || discount < 0) {
    throw new CounterSaleError("Desconto inválido.");
  }
  const deliveryFee = cents(Number(input.deliveryFee ?? 0));
  if (!Number.isFinite(deliveryFee) || deliveryFee < 0) {
    throw new CounterSaleError("Taxa de entrega inválida.");
  }
  const miscAmount = cents(Number(input.miscAmount ?? 0));
  if (!Number.isFinite(miscAmount) || miscAmount < 0 || miscAmount > 99999.99) {
    throw new CounterSaleError("Valor de diversos inválido.");
  }
  const miscDescription = input.miscDescription?.trim().slice(0, 120) || "Diversos";

  return prisma.$transaction(async (tx) => {
    await tagStockChanges(tx, "VENDA", input.createdById);
    await tx.$queryRaw<Array<{ locked: number }>>`
      SELECT 1::int AS locked
      FROM (
        SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
      ) AS advisory_lock
    `;

    if (!sourceOrderId) {
      const existingOrder = await tx.order.findFirst({
        where: { sessionId: saleSessionId },
        include: { items: true, payments: true },
      });
      if (existingOrder) return existingOrder;
    }

    const sourceOrder = sourceOrderId
      ? await tx.order.findUnique({
          where: { id: sourceOrderId },
          include: { items: true, payments: true },
        })
      : null;

    if (sourceOrderId && !sourceOrder) {
      throw new CounterSaleError("O pedido original não foi encontrado.");
    }
    if (sourceOrder?.status === "FINALIZADO") {
      return sourceOrder;
    }
    if (sourceOrder?.status === "CANCELADO") {
      throw new CounterSaleError("O pedido original já foi cancelado.");
    }
    if (sourceOrder?.channel === "LOJA_FISICA") {
      throw new CounterSaleError("Esta venda de balcão já foi registrada anteriormente.");
    }

    // Se o pedido já tinha sido confirmado, o estoque já estava baixado.
    // Devolvemos os itens originais dentro da mesma transação e, em seguida,
    // aplicamos exatamente o carrinho final revisado no balcão/WhatsApp.
    if (sourceOrder && stockWasDecremented(sourceOrder.status)) {
      for (const item of sourceOrder.items) {
        if (item.variantId) {
          await tx.productVariant.update({
            where: { id: item.variantId },
            data: { stockQty: { increment: item.qty } },
          });
        } else {
          await tx.product.update({
            where: { id: item.productId },
            data: { stockQty: { increment: item.qty } },
          });
        }
      }
    }

    const productIds = Array.from(new Set(normalizedItems.map((item) => item.productId)));
    const products = await tx.product.findMany({
      where: { id: { in: productIds }, active: true },
      include: { variants: true },
    });
    const productById = new Map(products.map((product) => [product.id, product]));

    if (products.length !== productIds.length) {
      throw new CounterSaleError("Um dos produtos não existe ou está inativo.");
    }

    const requestedByLine = new Map<string, number>();
    const prepared = normalizedItems.map((item) => {
      const product = productById.get(item.productId)!;
      const activeVariants = product.variants.filter((variant) => variant.active);

      if (activeVariants.length > 0 && !item.variantId) {
        throw new CounterSaleError(`Escolha a variação de ${product.name}.`);
      }

      const variant = item.variantId
        ? activeVariants.find((candidate) => candidate.id === item.variantId)
        : null;

      if (item.variantId && !variant) {
        throw new CounterSaleError(`Variação inválida ou inativa para ${product.name}.`);
      }

      const lineKey = variant ? `v:${variant.id}` : `p:${product.id}`;
      requestedByLine.set(lineKey, (requestedByLine.get(lineKey) ?? 0) + item.qty);

      // No catálogo atual, as variantes representam cor/tonalidade e estoque.
      // O preço principal do produto é a fonte de verdade da venda.
      const unitPrice = product.promoPrice === null ? Number(product.price) : Number(product.promoPrice);

      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new CounterSaleError(`Preço inválido para ${product.name}.`);
      }

      return {
        product,
        variant,
        lineKey,
        qty: item.qty,
        unitPrice: cents(unitPrice),
      };
    });

    const lines = Array.from(requestedByLine.entries()).sort(([a], [b]) => a.localeCompare(b));
    for (const [lineKey, qty] of lines) {
      if (lineKey.startsWith("v:")) {
        const id = lineKey.slice(2);
        const rows = await tx.$queryRaw<StockRow[]>`
          SELECT id, "stockQty" FROM "ProductVariant" WHERE id = ${id} FOR UPDATE
        `;
        const row = rows[0];
        if (!row || row.stockQty < qty) {
          throw new CounterSaleError(`Estoque insuficiente. Disponível: ${row?.stockQty ?? 0}.`);
        }
      } else {
        const id = lineKey.slice(2);
        const rows = await tx.$queryRaw<StockRow[]>`
          SELECT id, "stockQty" FROM "Product" WHERE id = ${id} FOR UPDATE
        `;
        const row = rows[0];
        if (!row || row.stockQty < qty) {
          throw new CounterSaleError(`Estoque insuficiente. Disponível: ${row?.stockQty ?? 0}.`);
        }
      }
    }

    const orderItems = prepared.map(({ product, variant, qty, unitPrice }) => ({
      productId: product.id,
      variantId: variant?.id ?? null,
      name: product.name,
      brand: product.brand,
      sku: variant?.sku ?? product.sku,
      variantName: variant?.name ?? null,
      qty,
      unitPrice,
      unitCost: product.costPrice,
      subtotal: cents(unitPrice * qty),
    }));

    const productSubtotal = cents(orderItems.reduce((sum, item) => sum + item.subtotal, 0));
    const subtotal = cents(productSubtotal + miscAmount);
    if (discount > subtotal) throw new CounterSaleError("O desconto não pode ser maior que o subtotal.");
    const total = cents(subtotal - discount + deliveryFee);

    if (!Array.isArray(input.payments) || input.payments.length === 0) {
      throw new CounterSaleError("Informe a forma de pagamento.");
    }

    const settingsRows = await tx.$queryRaw<PaymentSettingsRow[]>`
      SELECT "config"
      FROM app_security."PaymentSettings"
      WHERE "id" = 'default'
      LIMIT 1
    `;
    const paymentSettings = normalizePaymentSettings(settingsRows[0]?.config);

    const payments = input.payments.map((payment) => {
      const method = payment.method;
      const amount = cents(Number(payment.amount));
      const installments = Math.max(1, Math.min(24, Math.floor(Number(payment.installments ?? 1))));
      const channel = payment.channel;

      let financial: PaymentFinancialSnapshot | null = null;
      if (channel) {
        if (method !== "DEBITO" && method !== "CREDITO") {
          throw new CounterSaleError("Detalhes de maquininha ou link só podem ser usados em pagamentos com cartão.");
        }
        if (method === "DEBITO" && channel !== "MACHINE") {
          throw new CounterSaleError("Pagamento no débito deve usar a maquininha.");
        }

        const providerId = payment.providerId?.trim() || "";
        const provider = paymentSettings.providers.find((item) => item.id === providerId && item.active);
        if (!provider) {
          throw new CounterSaleError("Selecione uma operadora ativa. Confira Pagamentos e taxas nas configurações da loja.");
        }

        const rule = findPaymentRule(
          provider,
          method === "DEBITO" ? "DEBIT" : channel === "LINK" ? "LINK" : "CREDIT",
          method === "DEBITO" ? 1 : installments
        );
        const feeRate = Number(rule.feeRate.toFixed(4));
        const feeAmount = cents(amount * (feeRate / 100));
        const netAmount = cents(amount - feeAmount);
        const settlementDays = Math.max(0, Math.floor(rule.settlementDays));
        const settlementStatus: "RECEBIDO" | "A_RECEBER" =
          channel === "LINK" || settlementDays > 0 ? "A_RECEBER" : "RECEBIDO";

        financial = {
          providerId: provider.id,
          providerName: provider.name,
          channel,
          installments: method === "DEBITO" ? 1 : installments,
          feeRate,
          feeAmount,
          netAmount,
          settlementStatus,
          settlementDays,
          expectedAt: settlementStatus === "A_RECEBER" ? expectedSettlementDate(settlementDays) : null,
        };
      }

      return { method, amount, financial };
    });

    for (const payment of payments) {
      if (!["PIX", "DINHEIRO", "DEBITO", "CREDITO"].includes(payment.method)) {
        throw new CounterSaleError("Forma de pagamento inválida para venda de balcão.");
      }
      if (!Number.isFinite(payment.amount) || payment.amount <= 0) {
        throw new CounterSaleError("Valor de pagamento inválido.");
      }
      if ((payment.method === "DEBITO" || payment.method === "CREDITO") && !payment.financial) {
        throw new CounterSaleError("Informe a operadora e as condições do pagamento com cartão.");
      }
    }

    const paid = cents(payments.reduce((sum, payment) => sum + payment.amount, 0));
    if (paid !== total) {
      throw new CounterSaleError(`O total dos pagamentos (${paid.toFixed(2)}) deve ser igual à venda (${total.toFixed(2)}).`);
    }

    for (const [lineKey, qty] of lines) {
      if (lineKey.startsWith("v:")) {
        await tx.productVariant.update({
          where: { id: lineKey.slice(2) },
          data: { stockQty: { decrement: qty } },
        });
      } else {
        await tx.product.update({
          where: { id: lineKey.slice(2) },
          data: { stockQty: { decrement: qty } },
        });
      }
    }

    const primaryPayment = payments[0].method;
    const customerName = input.customerName?.trim().slice(0, 120) || "Consumidor final";
    const customerPhone = input.customerPhone?.replace(/\D/g, "").slice(0, 20) || "";
    const notes = input.notes?.trim().slice(0, 500) || null;

    if (sourceOrder) {
      await tx.$executeRaw`
        DELETE FROM app_security."OrderPaymentFinancial"
        WHERE "orderPaymentId" IN (
          SELECT id FROM "OrderPayment" WHERE "orderId" = ${sourceOrder.id}
        )
      `;
      await tx.orderPayment.deleteMany({ where: { orderId: sourceOrder.id } });
      await tx.orderItem.deleteMany({ where: { orderId: sourceOrder.id } });
    }

    const order = sourceOrder
      ? await tx.order.update({
          where: { id: sourceOrder.id },
          data: {
            customerName,
            customerPhone,
            subtotal,
            discount,
            deliveryFee,
            total,
            payment: primaryPayment,
            createdById: input.createdById,
            notes,
            status: "FINALIZADO",
            items: { create: orderItems },
            payments: { create: payments.map(({ method, amount }) => ({ method, amount })) },
          },
          include: { items: true, payments: true },
        })
      : await tx.order.create({
          data: {
            customerName,
            customerPhone,
            subtotal,
            discount,
            deliveryFee: 0,
            total,
            deliveryType: normalizeCounterSaleDelivery(input.deliveryType),
            payment: primaryPayment,
            channel: "LOJA_FISICA",
            createdById: input.createdById,
            notes,
            origin: normalizeCounterSaleChannel(input.salesChannel),
            sessionId: saleSessionId,
            status: "FINALIZADO",
            items: { create: orderItems },
            payments: { create: payments.map(({ method, amount }) => ({ method, amount })) },
          },
          include: { items: true, payments: true },
        });

    await tx.$executeRaw`
      DELETE FROM app_security."OrderMiscCharge"
      WHERE "orderId" = ${order.id}
    `;

    if (miscAmount > 0) {
      await tx.$executeRaw`
        INSERT INTO app_security."OrderMiscCharge" ("orderId", "description", "amount", "createdAt", "updatedAt")
        VALUES (${order.id}, ${miscDescription}, ${miscAmount}, NOW(), NOW())
        ON CONFLICT ("orderId") DO UPDATE
        SET "description" = EXCLUDED."description",
            "amount" = EXCLUDED."amount",
            "updatedAt" = NOW()
      `;
    }

    for (let index = 0; index < payments.length; index += 1) {
      const financial = payments[index].financial;
      const orderPayment = order.payments[index];
      if (!financial || !orderPayment) continue;

      await tx.$executeRaw`
        INSERT INTO app_security."OrderPaymentFinancial" (
          "orderPaymentId", "providerId", "providerName", "channel", "installments",
          "feeRate", "feeAmount", "netAmount", "settlementStatus", "settlementDays", "expectedAt"
        ) VALUES (
          ${orderPayment.id}, ${financial.providerId}, ${financial.providerName}, ${financial.channel}, ${financial.installments},
          ${financial.feeRate}, ${financial.feeAmount}, ${financial.netAmount}, ${financial.settlementStatus}, ${financial.settlementDays}, ${financial.expectedAt}
        )
      `;
    }

    await tx.analyticsEvent.create({
      data: {
        event: "order_finalized",
        sessionId: order.sessionId ?? saleSessionId,
        value: total,
        context: sourceOrder ? `pedido:${order.number}:fechado-na-nova-venda` : `pedido:${order.number}`,
        origin: order.origin,
        landingPage: order.landingPage,
        utmSource: order.utmSource,
        utmMedium: order.utmMedium,
        utmCampaign: order.utmCampaign,
        utmContent: order.utmContent,
      },
    });

    return order;
  });
}

// Depois de gravar, o catálogo em cache expira para mostrar o estoque novo.
export async function createCounterSale(...args: Parameters<typeof createCounterSaleInner>): ReturnType<typeof createCounterSaleInner> {
  const result = await createCounterSaleInner(...args);
  invalidateCatalog();
  return result;
}
