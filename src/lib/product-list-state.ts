// Memória dos filtros da lista de produtos do admin (lógica pura, para ser testada).
//
// Ao abrir um produto e voltar, a lista precisa reaparecer como estava (busca, filtros,
// visualização e página). O estado fica num cookie curto, lido pelo servidor, assim a
// primeira tela já vem pronta, sem piscar e sem divergir entre servidor e navegador.

export const PRODUCT_LIST_COOKIE = "smp_produtos_lista";

export const PRODUCT_LIST_STATUSES = ["", "active", "inactive", "DISPONIVEL", "ULTIMAS", "INDISPONIVEL", "ATIVO_INDISPONIVEL", "ATIVO_ULTIMAS"] as const;
export const PRODUCT_LIST_TAGS = ["", "featured", "new", "bestSeller", "offer"] as const;
export const PRODUCT_LIST_PER_PAGE = [10, 30, 50] as const;

export type ProductListState = {
  query: string;
  categoryId: string;
  status: string;
  tag: string;
  viewMode: "list" | "grid";
  perPage: number;
  page: number;
};

export const DEFAULT_PRODUCT_LIST_STATE: ProductListState = {
  query: "",
  categoryId: "",
  status: "",
  tag: "",
  viewMode: "list",
  perPage: 10,
  page: 1,
};

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

// Lê o valor do cookie (JSON em texto). Qualquer coisa estranha vira o padrão.
export function parseProductListState(raw: string | null | undefined): ProductListState {
  if (!raw) return { ...DEFAULT_PRODUCT_LIST_STATE };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_PRODUCT_LIST_STATE };
  }
  if (!data || typeof data !== "object") return { ...DEFAULT_PRODUCT_LIST_STATE };
  const value = data as Record<string, unknown>;

  const status = text(value.status, 20);
  const tag = text(value.tag, 20);
  const perPage = Number(value.perPage);
  const page = Number(value.page);
  return {
    query: text(value.query, 80),
    categoryId: text(value.categoryId, 60),
    status: (PRODUCT_LIST_STATUSES as readonly string[]).includes(status) ? status : "",
    tag: (PRODUCT_LIST_TAGS as readonly string[]).includes(tag) ? tag : "",
    viewMode: value.viewMode === "grid" ? "grid" : "list",
    perPage: (PRODUCT_LIST_PER_PAGE as readonly number[]).includes(perPage) ? perPage : 10,
    page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1,
  };
}

export function serializeProductListState(state: ProductListState): string {
  return JSON.stringify(state);
}

// Um link com ?status=... (ex.: painel "sem estoque") é uma pergunta nova: vale o link,
// sem os filtros antigos. Sem o parâmetro, vale o que ficou guardado.
export function resolveProductListState(
  stored: string | null | undefined,
  statusParam: string | undefined
): ProductListState {
  if (statusParam !== undefined && statusParam !== "") {
    const fresh = parseProductListState(JSON.stringify({ status: statusParam }));
    const previous = parseProductListState(stored);
    return { ...DEFAULT_PRODUCT_LIST_STATE, viewMode: previous.viewMode, perPage: previous.perPage, status: fresh.status };
  }
  return parseProductListState(stored);
}
