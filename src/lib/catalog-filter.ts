// Filtros do catálogo feitos em memória (lógica pura, para ser testada).
//
// Antes, cada página de categoria/marca/subcategoria relia do banco os produtos com fotos,
// variações e descrição, e cada leitura é tráfego de saída cobrado pelo Supabase. Como o
// catálogo inteiro já fica em cache, os filtros passam a ser aplicados nele.

export type CatalogFilterInput = {
  categoryId?: string;
  categorySlug?: string;
  subcategorySlug?: string;
  brand?: string;
  featured?: boolean;
  isNew?: boolean;
  bestSeller?: boolean;
  maxPrice?: number;
};

export type CatalogFilterable = {
  brand: string;
  price: unknown;
  featured: boolean;
  isNew: boolean;
  bestSeller: boolean;
  categoryId: string;
  category: { slug: string };
  subcategory: { slug: string } | null;
  categories: Array<{ categoryId: string; category: { slug: string } }>;
};

export function filterCatalog<T extends CatalogFilterable>(products: readonly T[], filters: CatalogFilterInput): T[] {
  return products.filter((product) => {
    if (filters.categoryId) {
      const inCategory =
        product.categoryId === filters.categoryId ||
        product.categories.some((link) => link.categoryId === filters.categoryId);
      if (!inCategory) return false;
    } else if (filters.categorySlug) {
      const inCategory =
        product.category.slug === filters.categorySlug ||
        product.categories.some((link) => link.category.slug === filters.categorySlug);
      if (!inCategory) return false;
    }
    if (filters.subcategorySlug && product.subcategory?.slug !== filters.subcategorySlug) return false;
    if (filters.brand && product.brand !== filters.brand) return false;
    if (filters.featured && !product.featured) return false;
    if (filters.isNew && !product.isNew) return false;
    if (filters.bestSeller && !product.bestSeller) return false;
    if (filters.maxPrice && !(Number(product.price) <= filters.maxPrice)) return false;
    return true;
  });
}
