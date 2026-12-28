const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const adminDir = path.join(root, "src/app/admin/(protected)");

function routeExists(href) {
  const clean = href.split("#")[0].split("?")[0];
  const segments = clean.replace(/^\/admin\/?/, "").split("/").filter(Boolean);
  function walk(dir, rest) {
    if (rest.length === 0) return fs.existsSync(path.join(dir, "page.tsx"));
    const [head, ...tail] = rest;
    if (fs.existsSync(path.join(dir, head)) && walk(path.join(dir, head), tail)) return true;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && /^\[.+\]$/.test(entry.name) && walk(path.join(dir, entry.name), tail)) return true;
    }
    return false;
  }
  return walk(adminDir, segments);
}

function hrefsIn(file) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  return [...source.matchAll(/href:\s*"(\/admin[^"]*)"/g)].map((m) => m[1]);
}

test("toda rota da barra lateral existe como página", () => {
  const hrefs = hrefsIn("src/components/admin/AdminNav.tsx");
  assert.ok(hrefs.length >= 15);
  for (const href of hrefs) assert.ok(routeExists(href), `rota inexistente: ${href}`);
});

test("toda ação do centro de ações aponta para página existente", () => {
  const hrefs = hrefsIn("src/lib/dashboard-insights.ts");
  assert.ok(hrefs.length >= 5);
  for (const href of hrefs) assert.ok(routeExists(href), `rota inexistente: ${href}`);
});

test("links fixos do painel (dashboard) apontam para páginas existentes", () => {
  const source = fs.readFileSync(path.join(root, "src/components/admin/DashboardParts.tsx"), "utf8");
  const hrefs = [...source.matchAll(/"(\/admin[^"?#]*)/g)].map((m) => m[1]);
  for (const href of new Set(hrefs)) assert.ok(routeExists(href), `rota inexistente: ${href}`);
});

test("Custos e margem aponta para /admin/produtos/custos", () => {
  assert.ok(hrefsIn("src/components/admin/AdminNav.tsx").includes("/admin/produtos/custos"));
  assert.ok(hrefsIn("src/lib/dashboard-insights.ts").includes("/admin/produtos/custos"));
});
