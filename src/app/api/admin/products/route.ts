import { NextRequest, NextResponse } from "next/server";
import { invalidateCatalog } from "@/lib/catalog-revalidate";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { markAiSuggestionUsed } from "@/lib/ai-metrics";
import { indexNowPaths, notifyIndexNow } from "@/lib/indexnow";
import { validateProductInput } from "@/lib/product-input";
import { findProductSlugConflict } from "@/lib/product-url";

function normalizeCategoryIds(primaryCategoryId: string, categoryIds: unknown) {
  const ids = Array.isArray(categoryIds)
    ? categoryIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [];

  return Array.from(new Set([primaryCategoryId, ...ids]));
}

export async function GET() {
  const { error, status } = await requireAdmin("EDITOR");
  if (error) return NextResponse.json({ error }, { status });

  const products = await prisma.product.findMany({
    include: {
      category: true,
      subcategory: true,
      categories: { include: { category: true } },
      variants: true,
      images: true,
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ products });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin("EDITOR");
  if (auth.error || !auth.session) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = (await request.json()) as Record<string, unknown>;
  const validation = validateProductInput(body);
  if (!validation.ok) {
    return NextResponse.json(
      { error: validation.errors[0], errors: validation.errors },
      { status: 400 }
    );
  }

  const categoryId = String(body.categoryId ?? "").trim();
  if (!categoryId) {
    return NextResponse.json({ error: "Selecione a categoria principal." }, { status: 400 });
  }

  const categoryIds = normalizeCategoryIds(categoryId, body.categoryIds);
  const validCategories = await prisma.category.findMany({
    where: { id: { in: categoryIds }, active: true },
    select: { id: true },
  });
  if (validCategories.length !== categoryIds.length) {
    return NextResponse.json(
      { error: "Uma ou mais categorias selecionadas são inválidas ou estão inativas." },
      { status: 400 }
    );
  }

  const subcategoryId =
    typeof body.subcategoryId === "string" && body.subcategoryId
      ? body.subcategoryId
      : null;
  if (subcategoryId) {
    const subcategory = await prisma.subcategory.findFirst({
      where: { id: subcategoryId, categoryId, active: true },
      select: { id: true },
    });
    if (!subcategory) {
      return NextResponse.json(
        { error: "A subcategoria selecionada não pertence à categoria principal." },
        { status: 400 }
      );
    }
  }

  const { data } = validation;
  const existingProducts = await prisma.product.findMany({
    select: { id: true, name: true, brand: true },
  });
  const slugConflict = findProductSlugConflict(data, existingProducts);
  if (slugConflict) {
    return NextResponse.json(
      {
        error:
          "Já existe um produto com o mesmo nome e marca. Acrescente a cor, o modelo ou outra característica ao nome para criar uma página própria.",
      },
      { status: 409 },
    );
  }

  const variants = Array.isArray(body.variants)
    ? body.variants
        .map((variant) => {
          if (!variant || typeof variant !== "object") return null;
          const raw = variant as { name?: unknown; stockQty?: unknown };
          const name = typeof raw.name === "string" ? raw.name.trim() : "";
          const stockQty = Number(raw.stockQty ?? 0);
          if (!name || !Number.isInteger(stockQty) || stockQty < 0) return null;
          return { name, stockQty };
        })
        .filter((variant): variant is { name: string; stockQty: number } => Boolean(variant))
    : [];

  const product = await prisma.product.create({
    data: {
      name: data.name,
      brand: data.brand,
      sku: data.sku,
      description: data.description,
      price: data.price,
      promoPrice: data.promoPrice,
      costPrice: data.costPrice,
      stockQty: data.stockQty,
      featured: !!body.featured,
      isNew: !!body.isNew,
      bestSeller: !!body.bestSeller,
      active: typeof body.active === "boolean" ? body.active : true,
      categoryId,
      subcategoryId,
      categories: {
        create: categoryIds.map((id) => ({ categoryId: id })),
      },
      variants: variants.length ? { create: variants } : undefined,
    },
    include: {
      categories: { include: { category: true } },
    },
  });

  const aiSuggestionId =
    typeof body.aiSuggestionId === "string" ? body.aiSuggestionId.trim() : "";
  if (aiSuggestionId) {
    await markAiSuggestionUsed({
      suggestionId: aiSuggestionId,
      adminId: auth.session.id,
      productId: product.id,
      edited: body.aiSuggestionEdited === true,
      selectedIndex: 0,
    });
  }

  await notifyIndexNow([
    indexNowPaths.product(product),
    indexNowPaths.catalog,
    indexNowPaths.sitemap,
    ...product.categories.map(({ category }) => indexNowPaths.category(category.slug)),
  ]);

  invalidateCatalog();
  return NextResponse.json({ product });
}
