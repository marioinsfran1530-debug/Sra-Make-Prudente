const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeFirebasePrivateKey } = require("../.tmp-tests/firebase-private-key.js");

const body = "-----BEGIN PRIVATE KEY-----\nABC\nDEF\n-----END PRIVATE KEY-----\n";

test("chave com \\n literais vira quebras de linha reais", () => {
  assert.equal(normalizeFirebasePrivateKey(body.replace(/\n/g, "\\n")), body.trim());
});
test("chave com aspas é desembrulhada", () => {
  assert.equal(normalizeFirebasePrivateKey(`"${body.replace(/\n/g, "\\n")}"`), body.trim());
});
test("chave já com quebras reais é mantida", () => {
  assert.equal(normalizeFirebasePrivateKey(body), body.trim());
});
test("JSON inteiro da conta de serviço é aceito", () => {
  assert.equal(normalizeFirebasePrivateKey(JSON.stringify({ private_key: body, client_email: "a@b" })), body.trim());
});
test("valores inválidos retornam undefined em vez de quebrar", () => {
  assert.equal(normalizeFirebasePrivateKey(undefined), undefined);
  assert.equal(normalizeFirebasePrivateKey(""), undefined);
  assert.equal(normalizeFirebasePrivateKey("abc123"), undefined);
  assert.equal(normalizeFirebasePrivateKey("{quebrado"), undefined);
});
