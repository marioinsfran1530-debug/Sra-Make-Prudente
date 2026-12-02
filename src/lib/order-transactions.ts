import { prisma } from "@/lib/prisma";
import { invalidateCatalog } from "@/lib/catalog-revalidate";
import { tagStockChanges } from "@/lib/stock-ledger";
import { stockWasDecremented } from "@/lib/order-rules";
import type { OrderCancelReasonCode, RefundStatus } from "@/lib/order-cancellation";

export class OrderError extends Error {}

type StockRow = { id: string; stockQty: number };

type CancelOrderAudit = {
  reasonCode: OrderCancelReasonCode;
  reasonText?: string | null;
  cancelledById: string;
  refundStatus: RefundStatus;
};

// Confirmação transacional (plano seção 7): verifica e desconta estoque de
// cada item numa única transação, com lock de linha (`FOR UPDATE`), para
// nunca vender duas vezes a última unidade em pedidos concorrentes.
async function confirmOrderInner(orderId: string) {
  return prisma.$transaction(async (tx) => {
    await tagStockChanges(tx, "PEDIDO_CONFIRMADO");
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!order) throw new OrderError("Pedido não encontrado.");
    if (stockWasDecremented(order.status)) {
      throw new OrderError(
        "O estoque deste pedido já foi descontado anteriormente."
      );
    }

    if (order.status === "CANCELADO") {
      throw new OrderError(
        "Não é possível confirmar um pedido cancelado."
      );
    }

    for (const item of order.items) {
      if (item.variantId) {
        const rows = await tx.$queryRaw<StockRow[]>`
          SELECT id, "stockQty" FROM "ProductVariant" WHERE id = ${item.variantId} FOR UPDATE
        `;
        const variant = rows[0];
        if (!variant || variant.stockQty < item.qty) {
          throw new OrderError(
            `Estoque insuficiente para ${item.name}${
              item.variantName ? ` (${item.variantName})` : ""
            }. Disponível: ${variant?.stockQty ?? 0}, pedido: ${item.qty}.`
          );
        }
        await tx.productVariant.update({
          where: { id: item.variantId },
          data: { stockQty: { decrement: item.qty } },
        });
      } else {
        const rows = await tx.$queryRaw<StockRow[]>`
          SELECT id, "stockQty" FROM "Product" WHERE id = ${item.productId} FOR UPDATE
        `;
        const product = rows[0];
        if (!product || product.stockQty < item.qty) {
          throw new OrderError(
            `Estoque insuficiente para ${item.name}. Disponível: ${
              product?.stockQty ?? 0
            }, pedido: ${item.qty}.`
          );
        }
        await tx.product.update({
          where: { id: item.productId },
          data: { stockQty: { decrement: item.qty } },
        });
      }
    }

    return tx.order.update({
      where: { id: orderId },
      data: { status: "CONFIRMADO" },
    });
  });
}

// Cancelamento: se o estoque já tinha sido descontado (inclusive venda
// FINALIZADA), devolve a quantidade e grava a auditoria na mesma transação.
async function cancelOrderInner(orderId: string, audit?: CancelOrderAudit) {
  return prisma.$transaction(async (tx) => {
    await tagStockChanges(tx, "PEDIDO_CANCELADO");
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!order) throw new OrderError("Pedido não encontrado.");
    if (order.status === "CANCELADO") throw new OrderError("Este pedido já foi cancelado.");

    const needsRestock = stockWasDecremented(order.status);

    if (needsRestock) {
      for (const item of order.items) {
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

    const now = new Date();
    return tx.order.update({
      where: { id: orderId },
      data: {
        status: "CANCELADO",
        cancelReasonCode: audit?.reasonCode ?? null,
        cancelReasonText: audit?.reasonText?.trim() || null,
        cancelledAt: now,
        cancelledById: audit?.cancelledById ?? null,
        refundStatus: audit?.refundStatus ?? "NOT_REQUIRED",
        refundUpdatedAt: audit?.refundStatus === "REFUNDED" ? now : null,
      },
    });
  });
}

// Depois de gravar, o catálogo em cache expira para mostrar o estoque novo.
export async function confirmOrder(...args: Parameters<typeof confirmOrderInner>): ReturnType<typeof confirmOrderInner> {
  const result = await confirmOrderInner(...args);
  invalidateCatalog();
  return result;
}

// Depois de gravar, o catálogo em cache expira para mostrar o estoque novo.
export async function cancelOrder(...args: Parameters<typeof cancelOrderInner>): ReturnType<typeof cancelOrderInner> {
  const result = await cancelOrderInner(...args);
  invalidateCatalog();
  return result;
}
