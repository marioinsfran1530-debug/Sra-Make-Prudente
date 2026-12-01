const test = require("node:test");
const assert = require("node:assert/strict");
const { filterCatalog } = require("../.tmp-tests/catalog-filter.js");

const make = (id, o = {}) => ({
  id, brand: "A", price: 10, featured: false, isNew: false, bestSeller: false,
  categoryId: "c1", category: { slug: "cilios" }, subcategory: null, categories: [], ...o,
});
const list = [
  make("1"),
  make("2", { categoryId: "c2", category: { slug: "unhas" }, categories: [{ categoryId: "c1", category: { slug: "cilios" } }] }),
  make("3", { categoryId: "c3", category: { slug: "pele" }, brand: "B", featured: true, price: "25.50", subcategory: { slug: "serum" } }),
];
const ids = (r) => r.map((p) => p.id);

test("sem filtro devolve tudo, na mesma ordem", () => {
  assert.deepEqual(ids(filterCatalog(list, {})), ["1", "2", "3"]);
});
test("categoria por id inclui categoria secundária", () => {
  assert.deepEqual(ids(filterCatalog(list, { categoryId: "c1" })), ["1", "2"]);
});
test("categoria por slug inclui categoria secundária", () => {
  assert.deepEqual(ids(filterCatalog(list, { categorySlug: "cilios" })), ["1", "2"]);
});
test("subcategoria, marca, destaque e preço máximo (preço pode vir como texto)", () => {
  assert.deepEqual(ids(filterCatalog(list, { subcategorySlug: "serum" })), ["3"]);
  assert.deepEqual(ids(filterCatalog(list, { brand: "B" })), ["3"]);
  assert.deepEqual(ids(filterCatalog(list, { featured: true })), ["3"]);
  assert.deepEqual(ids(filterCatalog(list, { maxPrice: 20 })), ["1", "2"]);
});
