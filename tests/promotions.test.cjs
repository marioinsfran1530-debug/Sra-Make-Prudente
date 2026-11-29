const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseMoney,
  formatMoneyInput,
  priceFromPercent,
  discountPercent,
  promoPriceError,
  parsePromotionItems,
} = require("../.tmp-tests/promotions.js");

test("lê valores no formato brasileiro e ignora texto inválido", () => {
  assert.equal(parseMoney("14,99"), 14.99);
  assert.equal(parseMoney("R$ 14,99"), 14.99);
  assert.equal(parseMoney("14.99"), 14.99);
  assert.equal(parseMoney("1.234,56"), 1234.56);
  assert.equal(parseMoney("15"), 15);
  assert.equal(parseMoney(""), null);
  assert.equal(parseMoney("abc"), null);
  assert.equal(parseMoney("0"), null);
  assert.equal(parseMoney("-5"), null);
});

test("formata para o campo e calcula desconto", () => {
  assert.equal(formatMoneyInput(14.9), "14,90");
  assert.equal(priceFromPercent(22, 30), 15.4);
  assert.equal(priceFromPercent(39.99, 10), 35.99);
  assert.equal(priceFromPercent(22, 0), null);
  assert.equal(priceFromPercent(22, 100), null);
  assert.equal(priceFromPercent(0, 10), null);
  assert.equal(discountPercent(22, 14.99), 32);
  assert.equal(discountPercent(0, 5), 0);
});

test("preço promocional precisa ser maior que zero e menor que o normal", () => {
  assert.equal(promoPriceError(22, 14.99), null);
  assert.match(promoPriceError(22, 22), /menor/);
  assert.match(promoPriceError(22, 30), /menor/);
  assert.match(promoPriceError(22, null), /Informe/);
  assert.match(promoPriceError(22, 0), /maior que zero/);
});

test("valida o corpo da API", () => {
  assert.deepEqual(parsePromotionItems({ items: [{ productId: "a", promoPrice: 9.999 }, { productId: "b", promoPrice: null }] }), {
    items: [
      { productId: "a", promoPrice: 10 },
      { productId: "b", promoPrice: null },
    ],
  });
  assert.ok(parsePromotionItems({}).error);
  assert.ok(parsePromotionItems({ items: [] }).error);
  assert.ok(parsePromotionItems({ items: [{ productId: "a", promoPrice: 1 }, { productId: "a", promoPrice: 2 }] }).error);
  assert.ok(parsePromotionItems({ items: [{ productId: "a", promoPrice: -1 }] }).error);
  assert.ok(parsePromotionItems({ items: [{ productId: "a", promoPrice: "5" }] }).error);
  assert.ok(parsePromotionItems({ items: [{ productId: "", promoPrice: 5 }] }).error);
  assert.ok(parsePromotionItems({ items: Array.from({ length: 201 }, (_, i) => ({ productId: `p${i}`, promoPrice: 1 })) }).error);
});
