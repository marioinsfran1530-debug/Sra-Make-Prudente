"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ExternalLink, Menu, Plus, X } from "lucide-react";
import { LogoutButton } from "@/components/admin/LogoutButton";

type Item = { href: string; label: string; exact?: boolean; badge?: number };
type Group = { title: string; items: Item[] };

type Props = {
  isAdmin: boolean;
  email: string;
  roleLabel: string;
  pendingOrders: number;
};

function buildGroups(isAdmin: boolean, pendingOrders: number): Group[] {
  return [
    {
      title: "Vender",
      items: [
        { href: "/admin", label: "Dashboard", exact: true },
        { href: "/admin/vendas/nova", label: "Nova venda" },
        { href: "/admin/pedidos", label: "Pedidos", badge: pendingOrders },
        { href: "/admin/crm", label: "CRM" },
      ],
    },
    {
      title: "Catálogo",
      items: [
        { href: "/admin/produtos", label: "Produtos", exact: true },
        { href: "/admin/produtos/novo", label: "Novo produto" },
        { href: "/admin/produtos/promocoes", label: "Promoções" },
        { href: "/admin/categorias", label: "Categorias e subcategorias" },
      ],
    },
    {
      title: "Estoque e custos",
      items: [
        { href: "/admin/produtos/compras", label: "Compras (o que repor)" },
        { href: "/admin/produtos/entradas", label: "Entradas de estoque" },
        { href: "/admin/produtos/movimentacao", label: "Movimentação de estoque" },
        { href: "/admin/produtos/parado", label: "Estoque parado" },
        { href: "/admin/produtos/custos", label: "Custos e margem" },
      ],
    },
    {
      title: "Inteligência",
      items: [
        { href: "/admin/analise", label: "Análise" },
        { href: "/admin/financeiro", label: "Fechamento do mês" },
        { href: "/admin/divulgacao", label: "Divulgação" },
      ],
    },
    {
      title: "Loja",
      items: [
        { href: "/admin/loja", label: "Loja" },
        ...(isAdmin
          ? [
              { href: "/admin/ia", label: "IA" },
              { href: "/admin/usuarios", label: "Usuários" },
            ]
          : []),
      ],
    },
  ];
}

// Uma única página fica "ativa": a rota mais específica que combina com o endereço atual
// (ex.: em /admin/produtos/novo só "Novo produto" acende, e não "Produtos").
function activeHref(groups: Group[], pathname: string): string | null {
  let best: string | null = null;
  for (const group of groups) {
    for (const item of group.items) {
      const matches = item.exact
        ? pathname === item.href
        : pathname === item.href || pathname.startsWith(`${item.href}/`);
      if (matches && (best === null || item.href.length > best.length)) best = item.href;
    }
  }
  return best;
}

function Badge({ value, onDark = false }: { value: number; onDark?: boolean }) {
  if (!(value > 0)) return null;
  return (
    <span
      aria-label={`${value} pendentes`}
      className={`ml-auto inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-extrabold leading-5 ${
        onDark ? "bg-white text-rosa-profundo" : "bg-red-600 text-white"
      }`}
    >
      {value > 99 ? "99+" : value}
    </span>
  );
}

function NavGroups({
  groups,
  current,
  onNavigate,
}: {
  groups: Group[];
  current: string | null;
  onNavigate?: () => void;
}) {
  return (
    <div className="grid gap-5">
      {groups.map((group) => (
        <div key={group.title}>
          <p className="px-3 text-[10px] font-extrabold uppercase tracking-[0.14em] text-cinza/80">
            {group.title}
          </p>
          <ul className="mt-1.5 grid gap-0.5">
            {group.items.map((item) => {
              const active = current === item.href;
              return (
                <li key={`${item.href}-${item.label}`}>
                  <Link
                    prefetch={false}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={onNavigate}
                    className={`flex min-h-10 items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-bold transition ${
                      active
                        ? "bg-rosa-profundo text-white shadow-sm"
                        : "text-texto/80 hover:bg-rosa/5 hover:text-rosa-profundo"
                    }`}
                  >
                    {item.label}
                    {item.badge !== undefined && <Badge value={item.badge} onDark={active} />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function CatalogLink({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      prefetch={false}
      href="/?preview=admin"
      target="_blank"
      rel="noopener noreferrer"
      onClick={onNavigate}
      className="flex items-center justify-center gap-1.5 rounded-xl border border-rosa/20 px-3 py-2.5 text-xs font-bold text-rosa-profundo transition hover:bg-creme"
    >
      Ver catálogo
      <ExternalLink size={13} />
    </Link>
  );
}

export function AdminNav({ isAdmin, email, roleLabel, pendingOrders }: Props) {
  const pathname = usePathname();
  const groups = buildGroups(isAdmin, pendingOrders);
  const current = activeHref(groups, pathname);

  // A gaveta guarda em qual página foi aberta: ao navegar, o endereço muda e ela fecha sozinha,
  // sem precisar de efeito para recolher.
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const drawerOpen = drawerPath === pathname;
  const closeRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  function openDrawer() {
    setDrawerPath(pathname);
  }

  function closeDrawer() {
    setDrawerPath(null);
  }

  useEffect(() => {
    if (!drawerOpen) return;

    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const menuButton = menuButtonRef.current;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDrawerPath(null);
        menuButton?.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerOpen]);

  return (
    <>
      {/* Computador: barra lateral fixa com tudo à vista, agrupado. */}
      <aside
        aria-label="Navegação do painel"
        className="hidden w-64 shrink-0 flex-col border-r border-rosa/15 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen"
      >
        <div className="border-b border-rosa/10 px-5 py-4">
          <p className="font-serif text-lg font-bold leading-tight text-texto">Sra Make</p>
          <p className="mt-0.5 truncate text-[11px] text-cinza">{email}</p>
          <p className="text-[10px] font-bold uppercase tracking-wide text-rosa-profundo">{roleLabel}</p>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <NavGroups groups={groups} current={current} />
        </nav>

        <div className="grid gap-2 border-t border-rosa/10 p-3">
          <CatalogLink />
          <div className="flex justify-center">
            <LogoutButton />
          </div>
        </div>
      </aside>

      {/* Celular e tablet: barra de topo enxuta (não fixa, para não cobrir as barras próprias de cada tela)
          com atalho para Nova venda e a gaveta com todas as telas. */}
      <header className="flex items-center justify-between gap-3 border-b border-rosa/15 bg-white px-4 py-2.5 lg:hidden">
        <p className="font-serif text-base font-bold text-texto">Sra Make — Painel</p>
        <div className="flex items-center gap-2">
          <Link
            prefetch={false}
            href="/admin/vendas/nova"
            className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-rosa-profundo px-3 text-xs font-bold text-white"
          >
            <Plus size={15} />
            Nova venda
          </Link>
          <button
            ref={menuButtonRef}
            type="button"
            onClick={openDrawer}
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rosa/20 px-3 text-xs font-bold text-rosa-profundo"
          >
            <Menu size={16} />
            Menu
            <Badge value={pendingOrders} />
          </button>
        </div>
      </header>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu do painel">
          <button
            type="button"
            aria-label="Fechar menu"
            tabIndex={-1}
            onClick={closeDrawer}
            className="absolute inset-0 bg-texto/50"
          />
          <div className="absolute inset-y-0 left-0 flex w-[min(20rem,88vw)] flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-rosa/10 px-4 py-3">
              <div className="min-w-0">
                <p className="font-serif text-base font-bold text-texto">Sra Make</p>
                <p className="truncate text-[11px] text-cinza">{email}</p>
                <p className="text-[10px] font-bold uppercase tracking-wide text-rosa-profundo">{roleLabel}</p>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={closeDrawer}
                aria-label="Fechar menu"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rosa/20 text-rosa-profundo"
              >
                <X size={18} />
              </button>
            </div>

            <nav aria-label="Todas as telas do painel" className="flex-1 overflow-y-auto px-3 py-4">
              <NavGroups groups={groups} current={current} onNavigate={closeDrawer} />
            </nav>

            <div className="grid gap-2 border-t border-rosa/10 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <CatalogLink onNavigate={closeDrawer} />
              <div className="flex justify-center">
                <LogoutButton />
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
