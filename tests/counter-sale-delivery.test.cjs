const test = require("node:test");
const assert = require("node:assert/strict");
const { isCounterSaleDelivery, normalizeCounterSaleDelivery, COUNTER_SALE_DELIVERY_OPTIONS } = require("../.tmp-tests/counter-sale-delivery.js");

test("aceita só retirada ou entrega", () => {
  assert.equal(isCounterSaleDelivery("RETIRADA"), true);
  assert.equal(isCounterSaleDelivery("ENTREGA"), true);
  assert.equal(isCounterSaleDelivery(""), false);
  assert.equal(isCounterSaleDelivery("entrega"), false);
  assert.equal(isCounterSaleDelivery(undefined), false);
});

test("valor ausente ou inválido volta para retirada (compatível com vendas antigas)", () => {
  assert.equal(normalizeCounterSaleDelivery(undefined), "RETIRADA");
  assert.equal(normalizeCounterSaleDelivery("x"), "RETIRADA");
  assert.equal(normalizeCounterSaleDelivery("ENTREGA"), "ENTREGA");
});

test("duas opções, sem pré-seleção embutida", () => {
  assert.deepEqual(COUNTER_SALE_DELIVERY_OPTIONS.map((o) => o.value), ["RETIRADA", "ENTREGA"]);
});
