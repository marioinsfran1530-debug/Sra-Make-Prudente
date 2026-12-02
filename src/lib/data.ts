import { prisma } from "@/lib/prisma";
import { cache } from "react";
import { productStockStatus, type StockStatus } from "@/lib/stock";
import { productIdFromLegacySlug, productSlug } from "@/lib/product-url";
import { searchProducts } from "@/lib/product-search";
import { createSlugIndex } from "@/lib/slug-index";
import { unstable_cache } from "next/cache";
import { CATALOG_TAG } from "@/lib/catalog-revalidate";
import { createTtlCache } from "@/lib/ttl-cache";
import { filterCatalog } from "@/lib/catalog-filter";
import { pickRelated } from "@/lib/related-products";

// Camada de leitura pública. Regra do plano (seção 3): o Prisma não passa
// pelas policies de RLS do Supabase, então TODO filtro de "ativo" precisa
// ser explícito aqui no código — nunca confiar só no banco.

export type PublicProduct = Awaited<ReturnType<typeof mapProduct>>;

const PRODUCT_INCLUDE = {
  category: true,
  subcategory: true,
  categories: { select: { categoryId: true, category: { select: { id: true, name: true, slug: true } } } },
  images: { select: { id: true, url: true, alt: true }, orderBy: { order: "asc" as const } },
  variants: {
    where: { active: true },
    select: { id: true, name: true, sku: true, stockQty: true, active: true, price: true, promoPrice: true },
    orderBy: { createdAt: "asc" as const },
  },
};

function mapProduct<
  T extends {
    id: string;
    name: string;
    brand: string;
    sku: string | null;
    description: string | null;
    price: unknown;
    promoPrice: unknown;
    stockQty: number;
    featured: boolean;
    isNew: boolean;
    bestSeller: boolean;
    category: { id: string; name: string; slug: string };
    subcategory: { id: string; name: string; slug: string } | null;
    categories: { category: { id: string; name: string; slug: string } }[];
    images: { id: string; url: string; alt: string | null }[];
    variants: { id: string; name: string; sku: string | null; stockQty: number; active: boolean; price: unknown; promoPrice: unknown }[];
  }
>(p: T) {
  const stock: StockStatus = productStockStatus(p);
  return {
    id: p.id,
    name: p.name,
    brand: p.brand,
    sku: p.sku,
    description: p.description,
    price: Number(p.price),
    promoPrice: p.promoPrice !== null ? Number(p.promoPrice) : null,
    stock,
    featured: p.featured,
    isNew: p.isNew,
    bestSeller: p.bestSeller,
    category: p.category,
    categories: p.categories.map((item) => item.category),
    subcategory: p.subcategory,
    images: p.images,
    variants: p.variants.map((v) => ({
      id: v.id,
      name: v.name,
      sku: v.sku,
      stock: productStockStatus({ stockQty: v.stockQty, variants: undefined }),
      price: v.price !== null ? Number(v.price) : null,
      promoPrice: v.promoPrice !== null ? Number(v.promoPrice) : null,
    })),
  };
}

// Categorias e dados da loja mudam raramente e são lidos em toda visita (menu, home,
// rodapé). Cada leitura é tráfego de saída do banco, então ficam em cache por 5 minutos.
const SHOP_DATA_CACHE_MS = 5 * 60_000;

const categoriesCache = createTtlCache(
  () =>
    prisma.category.findMany({
      where: { active: true },
      orderBy: { order: "asc" },
      include: {
        subcategories: { orderBy: { name: "asc" } },
      },
    }),
  SHOP_DATA_CACHE_MS
);

export async function getCategories() {
  return [...(await categoriesCache.get())];
}

export const getCategoryBySlug = cache(async (slug: string) => {
  const categories = await categoriesCache.get();
  return categories.find((category) => category.slug === slug) ?? null;
});

export type ProductFilters = {
  categoryId?: string;
  categorySlug?: string;
  subcategorySlug?: string;
  brand?: string;
  search?: string;
  featured?: boolean;
  isNew?: boolean;
  bestSeller?: boolean;
  maxPrice?: number;
};

function queryActiveProducts(where: Record<string, unknown>) {
  return prisma.product.findMany({
    where,
    include: PRODUCT_INCLUDE,
    orderBy: [
      { featured: "desc" },
      { bestSeller: "desc" },
      { isNew: "desc" },
      { createdAt: "desc" },
    ],
  });
}

// Quanto tempo (no máximo) uma alteração feita no painel leva para aparecer na home, nas
// categorias e nas listas. Cada releitura do catálogo (com fotos e descrições) conta como
// tráfego de saída do Supabase, que no plano gratuito tem limite; por isso o prazo é
// maior. O preço e o estoque são conferidos de novo na hora de fechar o pedido.
const CATALOG_CACHE_MS = 5 * 60_000;
// Cache compartilhado: só recarrega a cada 30 min (ou na hora, quando algo é salvo no painel
// ou o estoque muda por venda/entrada). O prazo é só uma rede de segurança.
const SHARED_CATALOG_REVALIDATE_S = 30 * 60;

// Dois níveis: o cache compartilhado da Vercel (vale para todos os servidores, então o banco
// é lido uma vez a cada 5 minutos no total, não uma vez por servidor) e uma cópia curta na
// memória de cada servidor. As rotas do painel expiram o compartilhado na hora (ver
// catalog-revalidate.ts). Datas e preços voltam como texto do cache; o catálogo só usa
// preços (convertidos com Number) e a ordem já vem pronta do banco.
const loadSharedCatalog = unstable_cache(
  () => queryActiveProducts({ active: true }),
  ["active-catalog-v1"],
  { revalidate: SHARED_CATALOG_REVALIDATE_S, tags: [CATALOG_TAG] }
);

const activeCatalogCache = createTtlCache(() => loadSharedCatalog(), 30_000);

// Índice dos endereços dos produtos (ver src/lib/slug-index.ts).
const productSlugIndex = createSlugIndex({
  // Sai do catálogo em cache (uma leitura só para tudo).
  load: async () =>
    (await activeCatalogCache.get()).map((product) => ({
      id: product.id,
      name: product.name,
      brand: product.brand,
    })),
  slugOf: productSlug,
  ttlMs: 5 * 60_000,
  missRefreshMs: 30_000,
});

async function loadProducts(filters: ProductFilters, allowApproximate: boolean) {
  // Tudo sai do catálogo em cache; os filtros são aplicados em memória.
  const catalog = await activeCatalogCache.get();
  const products = filterCatalog(catalog, filters);

  if (!filters.search) return { products, approximate: false };

  const result = searchProducts(products, filters.search, { allowApproximate });
  return { products: result.items, approximate: result.approximate };
}

// Listagens de página (categorias, SEO) nunca recebem resultados aproximados.
export async function getProducts(filters: ProductFilters = {}) {
  const { products } = await loadProducts(filters, false);
  return products.map(mapProduct);
}

// Igual ao getProducts, mas informa quando o resultado é aproximado (a pessoa
// digitou com erro ou a palavra incompleta e nada bateu exatamente).
export async function searchPublicProducts(filters: ProductFilters = {}) {
  const { products, approximate } = await loadProducts(filters, true);
  return { products: products.map(mapProduct), approximate };
}

export const getProductById = cache(async (id: string) => {
  // Produto que já está no catálogo em cache não precisa de nova ida ao banco.
  try {
    const cached = (await activeCatalogCache.get()).find((item) => item.id === id);
    if (cached) return mapProduct(cached);
  } catch {
    // sem cache, segue para o banco
  }

  const product = await prisma.product.findFirst({
    where: { id, active: true },
    include: PRODUCT_INCLUDE,
  });

  return product ? mapProduct(product) : null;
});

export const getProductByIdentifier = cache(async (identifier: string) => {
  const productById = await getProductById(identifier);
  if (productById) return productById;

  const legacyProductId = productIdFromLegacySlug(identifier);
  if (legacyProductId) return getProductById(legacyProductId);

  const candidate = await productSlugIndex.find(identifier);
  if (!candidate) return null;

  return getProductById(candidate.id);
});

// Só vale como "comprou junto" o que aconteceu em pelo menos 2 pedidos: com 1 só pode ser
// coincidência (ex.: um kit de cílios e um adesivo de espinhas na mesma sacola).
const CO_PURCHASE_MIN_ORDERS = 2;

// Produtos que aparecem nos mesmos pedidos que `productId` (balcão e site, pedidos não
// cancelados). Pedido grande pesa menos: uma cesta de 26 itens não diz que um item
// "combina" com outro, já um pedido de 2 itens diz.
async function coPurchasedProductIds(productId: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ productId: string }>>`
    with mine as (
      select distinct oi."orderId"
      from "OrderItem" oi
      join "Order" o on o."id" = oi."orderId"
      where oi."productId" = ${productId} and o."status"::text <> 'CANCELADO'
    ),
    sizes as (
      select oi."orderId", count(distinct oi."productId") as n
      from "OrderItem" oi
      where oi."orderId" in (select "orderId" from mine)
      group by oi."orderId"
    )
    select oi."productId" as "productId"
    from "OrderItem" oi
    join sizes s on s."orderId" = oi."orderId"
    where oi."productId" <> ${productId}
    group by oi."productId"
    having count(distinct oi."orderId") >= ${CO_PURCHASE_MIN_ORDERS}::int
    order by sum(1.0 / (s.n - 1)) desc, count(distinct oi."orderId") desc
    limit 20
  `;
  return rows.map((row) => row.productId);
}

// Sugestões da página do produto. Nunca derruba a página: se algo falhar, não mostra.
export async function getRelatedProducts(product: PublicProduct) {
  try {
    const [coPurchased, catalog] = await Promise.all([
      coPurchasedProductIds(product.id),
      activeCatalogCache.get(),
    ]);
    return pickRelated(product, coPurchased, catalog.map(mapProduct));
  } catch (error) {
    console.error("getRelatedProducts", error);
    return { together: [], similar: [] };
  }
}

const storeSettingsCache = createTtlCache(() => prisma.storeSettings.findFirst(), SHOP_DATA_CACHE_MS);

export const getStoreSettings = cache(async () => storeSettingsCache.get());

export async function getBrands() {
  const catalog = await activeCatalogCache.get();
  return Array.from(new Set(catalog.map((product) => product.brand))).sort((a, b) => a.localeCompare(b));
}
