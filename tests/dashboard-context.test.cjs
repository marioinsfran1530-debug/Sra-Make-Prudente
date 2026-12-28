const test = require("node:test");
const assert = require("node:assert/strict");
const { brazilHolidayName, dayContext, formatRangeDates, formatClock, weekdayName, shortCustomerName } = require("../.tmp-tests/dashboard-context.js");

const sp = (y, m, d, h = 12) => new Date(Date.UTC(y, m - 1, d, h + 3));

test("feriados fixos e móveis de 2026", () => {
  assert.equal(brazilHolidayName(2026, 12, 25), "Natal");
  assert.equal(brazilHolidayName(2026, 2, 16), "Carnaval (segunda)");
  assert.equal(brazilHolidayName(2026, 2, 17), "Carnaval (terça)");
  assert.equal(brazilHolidayName(2026, 4, 3), "Sexta-feira Santa");
  assert.equal(brazilHolidayName(2026, 6, 4), "Corpus Christi");
  assert.equal(brazilHolidayName(2026, 12, 26), null);
});

test("dia da semana e contexto de ontem (25/12/2026 é sexta e Natal)", () => {
  assert.equal(weekdayName(sp(2026, 12, 25)), "sexta");
  const ctx = dayContext(sp(2026, 12, 25));
  assert.equal(ctx.unusual, true);
  assert.match(ctx.text, /sexta 25\/12 · Natal \(feriado/);
});

test("domingo é sinalizado e dia comum não", () => {
  assert.equal(dayContext(sp(2026, 12, 27)).unusual, true);
  assert.deepEqual(dayContext(sp(2026, 12, 28)), { text: "segunda 28/12", unusual: false });
});

test("intervalo em texto usa o último dia inclusivo", () => {
  assert.equal(formatRangeDates({ gte: sp(2026, 12, 26, 0), lt: sp(2026, 12, 27, 0) }), "26/12/2026");
  assert.equal(formatRangeDates({ gte: sp(2026, 12, 20, 0), lt: sp(2026, 12, 27, 0) }), "20/12 a 26/12/2026");
});

test("relógio em horário de São Paulo", () => {
  assert.equal(formatClock(new Date(Date.UTC(2026, 11, 26, 22, 51))), "19:51");
});

test("nome curto: primeiro nome + inicial do sobrenome", () => {
  assert.equal(shortCustomerName("Maria Souza Lima"), "Maria S.");
  assert.equal(shortCustomerName("  joão   da Silva "), "joão S.");
  assert.equal(shortCustomerName("Ana"), "Ana");
  assert.equal(shortCustomerName(""), "Cliente");
  assert.equal(shortCustomerName(null), "Cliente");
});
