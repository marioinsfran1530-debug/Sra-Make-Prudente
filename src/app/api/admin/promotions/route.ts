import { NextRequest, NextResponse } from "next/server";
import { invalidateCatalog } from "@/lib/catalog-revalidate";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { parsePromotionItems, promoPriceError } from "@/lib/promotions";

// Aplica ou encerra promoções de vários produtos de uma vez (preço promocional = promoPrice).
// `promoPrice: null` encerra a promoção do produto.
export async function PUT(request: NextRequest) {
  const auth = await requireAdmin("EDITOR");
  if (auth.error || !auth.session) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = parsePromotionItems(body);
  if (!parsed.items) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const products = await prisma.product.findMany({
    where: { id: { in: parsed.items.map((item) => item.productId) } },
    select: { id: true, name: true, price: true },
  });
  const byId = new Map(products.map((product) => [product.id, product]));

  for (const item of parsed.items) {
    const product = byId.get(item.productId);
    if (!product) return NextResponse.json({ error: "Produto não encontrado." }, { status: 404 });
    if (item.promoPrice === null) continue;
    const problem = promoPriceError(Number(product.price), item.promoPrice);
    if (problem) {
      return NextResponse.json({ error: `${product.name}: ${problem}` }, { status: 400 });
    }
  }

  try {
    await prisma.$transaction(
      parsed.items.map((item) =>
        prisma.product.update({ where: { id: item.productId }, data: { promoPrice: item.promoPrice } })
      )
    );
  } catch (error) {
    console.error("PUT /api/admin/promotions", error);
    return NextResponse.json({ error: "Não foi possível salvar as promoções." }, { status: 500 });
  }

  invalidateCatalog();
  return NextResponse.json({ updated: parsed.items.length });
}
