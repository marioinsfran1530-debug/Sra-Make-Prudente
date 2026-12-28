const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseProductListState,
  serializeProductListState,
  resolveProductListState,
  DEFAULT_PRODUCT_LIST_STATE,
} = require("../.tmp-tests/product-list-state.js");

test("vazio, inválido ou lixo volta ao padrão", () => {
  assert.deepEqual(parseProductListState(undefined), DEFAULT_PRODUCT_LIST_STATE);
  assert.deepEqual(parseProductListState("{nao-json"), DEFAULT_PRODUCT_LIST_STATE);
  assert.deepEqual(parseProductListState("42"), DEFAULT_PRODUCT_LIST_STATE);
});

test("guarda e restaura busca, filtros, visualização e página", () => {
  const state = { query: "cilios", categoryId: "c1", status: "ULTIMAS", tag: "offer", viewMode: "grid", perPage: 30, page: 3 };
  assert.deepEqual(parseProductListState(serializeProductListState(state)), state);
});

test("valores fora da lista são descartados", () => {
  const parsed = parseProductListState(JSON.stringify({ status: "hack", tag: "x", perPage: 999, page: -4, viewMode: "y" }));
  assert.deepEqual(parsed, DEFAULT_PRODUCT_LIST_STATE);
});

test("link com ?status vence o que estava guardado, mas mantém a visualização", () => {
  const stored = serializeProductListState({ query: "a", categoryId: "c", status: "", tag: "new", viewMode: "grid", perPage: 50, page: 4 });
  const resolved = resolveProductListState(stored, "INDISPONIVEL");
  assert.equal(resolved.status, "INDISPONIVEL");
  assert.equal(resolved.query, "");
  assert.equal(resolved.page, 1);
  assert.equal(resolved.viewMode, "grid");
  assert.equal(resolved.perPage, 50);
  assert.deepEqual(resolveProductListState(stored, undefined), parseProductListState(stored));
});

test("filtros de estoque só de ativos (vindos do dashboard) são aceitos", () => {
  for (const status of ["ATIVO_INDISPONIVEL", "ATIVO_ULTIMAS"]) {
    assert.equal(parseProductListState(JSON.stringify({ status })).status, status);
    assert.equal(resolveProductListState(undefined, status).status, status);
  }
});
