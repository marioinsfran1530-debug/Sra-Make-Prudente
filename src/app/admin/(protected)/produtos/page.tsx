import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { PRODUCT_LIST_COOKIE, resolveProductListState } from "@/lib/product-list-state";
import { ProductsTable } from "@/components/admin/ProductsTable";

export default async function AdminProdutosPage({
  searchParams,
}: {
  searchParams?: Promise<{ status?: string }>;
}) {
  const params = searchParams ? await searchParams : undefined;
  const cookieStore = await cookies();
  const initialState = resolveProductListState(cookieStore.get(PRODUCT_LIST_COOKIE)?.value, params?.status);
  const products = await prisma.product.findMany({
    include: {
      category: true,
      images: {
        orderBy: { order: "asc" },
        take: 1,
        select: { url: true },
      },
      variants: {
        where: { active: true },
        select: { stockQty: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const rows = products.map((product) => ({
    id: product.id,
    name: product.name,
    brand: product.brand,
    sku: product.sku,
    imageUrl: product.images[0]?.url ?? null,
    price: Number(product.price),
    promoPrice: product.promoPrice ? Number(product.promoPrice) : null,
    stockQty: product.variants.length
      ? product.variants.reduce((total, variant) => total + variant.stockQty, 0)
      : product.stockQty,
    active: product.active,
    featured: product.featured,
    isNew: product.isNew,
    bestSeller: product.bestSeller,
    categoryId: product.categoryId,
    category: { name: product.category.name },
  }));

  return (
    <div>
      <div className="mb-4">
        <h1 className="font-serif text-xl font-bold text-texto">Produtos</h1>
        <p className="mt-1 text-xs text-cinza">
          Cadastre produtos e mantenha preços, estoque e disponibilidade atualizados.
        </p>
      </div>
      <ProductsTable key={params?.status ?? ""} products={rows} initialState={initialState} />
    </div>
  );
}
