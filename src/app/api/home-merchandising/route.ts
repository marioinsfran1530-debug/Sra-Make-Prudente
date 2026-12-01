import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createTtlCache } from "@/lib/ttl-cache";
import {
  getHomeBrandSettings,
  mergeBrandGroups,
  orderBrandsForHome,
} from "@/lib/home-merchandising";

export const dynamic = "force-dynamic";

// Chamada a cada visita à home e igual para todo mundo: guarda o resultado por 5 minutos
// (aqui e na CDN) para não consultar o banco, que cobra tráfego de saída, a cada visita.
const CACHE_MS = 5 * 60_000;

async function loadHomeMerchandising() {
  const [categoryRows, brandGroups, brandSettings] = await Promise.all([
    prisma.$queryRaw<Array<{ slug: string; order: number; showOnHome: boolean }>>`
      SELECT "slug", "order", "showOnHome"
      FROM "Category"
      WHERE "active" = true
      ORDER BY "order" ASC, "name" ASC
    `,
    prisma.product.groupBy({
      by: ["brand"],
      where: { active: true },
      _count: { _all: true },
    }),
    getHomeBrandSettings(),
  ]);

  const mergedBrands = mergeBrandGroups(
    brandGroups.map((item) => ({ brand: item.brand, count: item._count._all }))
  );
  const brandCounts = new Map(mergedBrands.map((brand) => [brand.name, brand.count]));

  return {
    categories: categoryRows,
    brands: orderBrandsForHome(brandCounts, brandSettings, 10),
  };
}

const homeCache = createTtlCache(loadHomeMerchandising, CACHE_MS);

export async function GET() {
  return NextResponse.json(await homeCache.get(), {
    headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" },
  });
}
