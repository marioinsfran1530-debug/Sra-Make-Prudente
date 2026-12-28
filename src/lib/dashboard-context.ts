// Contexto de datas do dashboard: horário, intervalo do período, comparação e feriados.
// Tudo em horário de São Paulo, sem depender de bibliotecas externas.

const TZ = "America/Sao_Paulo";

export type DateRange = { gte: Date; lt: Date };

function parts(date: Date) {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(formatted.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

const pad = (n: number) => String(n).padStart(2, "0");

export function formatClock(date: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatShortDate(date: Date, withYear = false): string {
  const p = parts(date);
  return `${pad(p.day)}/${pad(p.month)}${withYear ? `/${p.year}` : ""}`;
}

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export function weekdayName(date: Date): string {
  const p = parts(date);
  return WEEKDAYS[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()];
}

// Páscoa (algoritmo de Meeus/Jones/Butcher).
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const FIXED_HOLIDAYS: Record<string, string> = {
  "01-01": "Confraternização Universal",
  "04-21": "Tiradentes",
  "05-01": "Dia do Trabalho",
  "09-07": "Independência",
  "10-12": "Nossa Senhora Aparecida",
  "11-02": "Finados",
  "11-15": "Proclamação da República",
  "11-20": "Consciência Negra",
  "12-25": "Natal",
};

// Feriados nacionais (fixos e móveis). Feriado municipal/ponto facultativo não entra:
// a loja pode ter fechado por outros motivos, e o painel não sabe.
export function brazilHolidayName(year: number, month: number, day: number): string | null {
  const fixed = FIXED_HOLIDAYS[`${pad(month)}-${pad(day)}`];
  if (fixed) return fixed;
  const base = easter(year).getTime();
  const key = Date.UTC(year, month - 1, day);
  const offsets: [number, string][] = [
    [-48, "Carnaval (segunda)"],
    [-47, "Carnaval (terça)"],
    [-2, "Sexta-feira Santa"],
    [60, "Corpus Christi"],
  ];
  for (const [offset, name] of offsets) {
    if (base + offset * 86400000 === key) return name;
  }
  return null;
}

// Ex.: "sex 25/12 · Natal (feriado)" ou "dom 27/12 · domingo". Vazio de contexto em dia comum.
export function dayContext(date: Date): { text: string; unusual: boolean } {
  const p = parts(date);
  const weekday = weekdayName(date);
  const holiday = brazilHolidayName(p.year, p.month, p.day);
  const base = `${weekday} ${pad(p.day)}/${pad(p.month)}`;
  if (holiday) return { text: `${base} · ${holiday} (feriado, loja possivelmente fechada)`, unusual: true };
  if (weekday === "domingo") return { text: `${base} · domingo (loja costuma fechar)`, unusual: true };
  return { text: base, unusual: false };
}

// Intervalo [gte, lt) em texto: "26/12/2026" ou "20/12 a 26/12/2026".
export function formatRangeDates(range: DateRange): string {
  const last = new Date(range.lt.getTime() - 1);
  const first = formatShortDate(range.gte, true);
  const end = formatShortDate(last, true);
  if (first === end) return first;
  const sameYear = parts(range.gte).year === parts(last).year;
  return `${formatShortDate(range.gte, !sameYear)} a ${end}`;
}

// Primeiro nome + inicial do sobrenome ("Maria Souza Lima" → "Maria S."), para listas sem expor o nome completo.
export function shortCustomerName(fullName: string | null | undefined): string {
  const words = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "Cliente";
  const first = words[0];
  const rest = words.slice(1).find((word) => /^\p{L}/u.test(word) && !/^(da|de|do|das|dos|e)$/i.test(word));
  return rest ? `${first} ${rest[0].toUpperCase()}.` : first;
}
