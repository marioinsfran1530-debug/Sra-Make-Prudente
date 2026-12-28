import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { CounterSaleError, createCounterSale } from "@/lib/counter-sale";
import { syncOrderToCrm } from "@/lib/crm-order-sync";

type Body = {
  idempotencyKey?: string;
  sourceOrderId?: string;
  items?: Array<{ productId?: string; variantId?: string | null; qty?: number }>;
  payments?: Array<{
    method?: "PIX" | "DINHEIRO" | "DEBITO" | "CREDITO";
    amount?: number;
    providerId?: string;
    channel?: "MACHINE" | "LINK";
    installments?: number;
  }>;
  discount?: number;
  deliveryFee?: number;
  miscDescription?: string;
  miscAmount?: number;
  customerName?: string;
  customerPhone?: string;
  notes?: string;
  salesChannel?: string;
  deliveryType?: string;
};

function sourceOrderFromRequest(request: NextRequest, body: Body) {
  if (typeof body.sourceOrderId === "string" && body.sourceOrderId.trim()) {
    return body.sourceOrderId.trim();
  }

  const referer = request.headers.get("referer");
  if (!referer) return undefined;

  try {
    const url = new URL(referer);
    if (url.origin !== request.nextUrl.origin || url.pathname !== "/admin/vendas/nova") return undefined;
    return url.searchParams.get("pedido")?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function POST(request: NextRequest) {
  const { session, error, status } = await requireAdmin("EDITOR");
  if (error || !session) return NextResponse.json({ error }, { status });

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Dados da venda inválidos." }, { status: 400 });
  }

  try {
    const order = await createCounterSale({
      idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : "",
      sourceOrderId: sourceOrderFromRequest(request, body),
      items: (body.items ?? []).map((item) => ({
        productId: typeof item.productId === "string" ? item.productId : "",
        variantId: typeof item.variantId === "string" ? item.variantId : null,
        qty: Number(item.qty ?? 0),
      })),
      payments: (body.payments ?? []).map((payment) => ({
        method: payment.method ?? "PIX",
        amount: Number(payment.amount ?? 0),
        providerId: typeof payment.providerId === "string" ? payment.providerId : undefined,
        channel: payment.channel === "LINK" ? "LINK" : payment.channel === "MACHINE" ? "MACHINE" : undefined,
        installments: Number(payment.installments ?? 1),
      })),
      discount: Number(body.discount ?? 0),
      deliveryFee: Number(body.deliveryFee ?? 0),
      miscDescription: typeof body.miscDescription === "string" ? body.miscDescription : "",
      miscAmount: Number(body.miscAmount ?? 0),
      customerName: typeof body.customerName === "string" ? body.customerName : "",
      customerPhone: typeof body.customerPhone === "string" ? body.customerPhone : "",
      notes: typeof body.notes === "string" ? body.notes : "",
      salesChannel: typeof body.salesChannel === "string" ? body.salesChannel : undefined,
      deliveryType: typeof body.deliveryType === "string" ? body.deliveryType : undefined,
      createdById: session.id,
    });

    try {
      await syncOrderToCrm(order.id);
    } catch (crmError) {
      console.error("Falha ao sincronizar venda de balcão com CRM:", crmError);
    }

    return NextResponse.json({
      order: {
        id: order.id,
        number: order.number,
        total: Number(order.total),
        customerName: order.customerName,
      },
    });
  } catch (err) {
    if (err instanceof CounterSaleError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    console.error("Erro ao registrar venda no balcão:", err);
    return NextResponse.json({ error: "Não foi possível finalizar a venda." }, { status: 500 });
  }
}
