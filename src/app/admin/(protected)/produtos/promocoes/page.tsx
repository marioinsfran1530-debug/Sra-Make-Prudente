import { prisma } from "@/lib/prisma";
import { PromotionsManager, type PromoProduct } from "@/components/admin/PromotionsManager";

export const dynamic = "force-dynamic";

export default async function PromocoesPage() {
  const catalog = await prisma.product.findMany({
    where: { active: true },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      brand: true,
      sku: true,
      price: true,
      promoPrice: true,
      costPrice: true,
      stockQty: true,
      images: { orderBy: { order: "asc" }, take: 1, select: { url: true } },
      variants: {
        where: { active: true },
        select: { name: true, sku: true, stockQty: true, price: true, promoPrice: true },
      },
    },
  });

  const products: PromoProduct[] = catalog.map((item) => ({
    id: item.id,
    name: item.name,
    brand: item.brand,
    sku: item.sku,
    image: item.images[0]?.url ?? null,
    price: Number(item.price),
    promoPrice: item.promoPrice ? Number(item.promoPrice) : null,
    cost: item.costPrice ? Number(item.costPrice) : null,
    stockQty: item.variants.length
      ? item.variants.reduce((total, variant) => total + variant.stockQty, 0)
      : item.stockQty,
    hasVariantPrices: item.variants.some((variant) => variant.price !== null || variant.promoPrice !== null),
    variantTerms: item.variants.flatMap((variant) => [variant.name, variant.sku ?? ""]).filter(Boolean),
  }));

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4">
        <p className="text-[10px] font-bold uppercase tracking-wider text-rosa-profundo sm:text-xs">Produtos</p>
        <h1 className="font-serif text-xl font-bold leading-tight text-texto sm:text-2xl">Promoções</h1>
        <p className="mt-1 text-xs text-cinza sm:text-sm">
          Busque os produtos, coloque o preço promocional de cada um e aplique tudo de uma vez, sem abrir o cadastro.
        </p>
      </div>
      <PromotionsManager products={products} />
    </div>
  );
}
