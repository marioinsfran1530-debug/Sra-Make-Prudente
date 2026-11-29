const test = require("node:test");
const assert = require("node:assert/strict");
const { optimizedImageSrc, optimizedImageSrcSet, isOptimizable } = require("../.tmp-tests/image-url.js");

const supa = "https://abc.supabase.co/storage/v1/object/public/product-images/p/1.webp";

test("só imagens do storage público são otimizadas", () => {
  assert.equal(isOptimizable(supa), true);
  assert.equal(isOptimizable("https://outro.com/a.jpg"), false);
  assert.equal(isOptimizable("/local.png"), false);
  assert.equal(isOptimizable(null), false);
  assert.equal(optimizedImageSrc("/local.png", 256), "/local.png");
  assert.equal(optimizedImageSrcSet("https://outro.com/a.jpg", [256]), undefined);
});

test("monta o endereço do otimizador com largura permitida", () => {
  assert.equal(optimizedImageSrc(supa, 256), `/_next/image?url=${encodeURIComponent(supa)}&w=256&q=75`);
  assert.match(optimizedImageSrc(supa, 300), /&w=384&q=75$/);
  assert.match(optimizedImageSrc(supa, 99999), /&w=1920&q=75$/);
});

test("srcset sem repetidos e em ordem crescente", () => {
  const set = optimizedImageSrcSet(supa, [640, 300, 384, 256]);
  const widths = set.split(", ").map((part) => part.split(" ").pop());
  assert.deepEqual(widths, ["256w", "384w", "640w"]);
});
