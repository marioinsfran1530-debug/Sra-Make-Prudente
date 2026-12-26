import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getAdminSession } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { AdminNav } from "@/components/admin/AdminNav";
import { AdminImageUploadOptimizer } from "@/components/admin/AdminImageUploadOptimizer";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// Mesmos status que a tela Pedidos e o dashboard tratam como "pendente".
const PENDING_STATUSES = [
  "NOVO",
  "EM_CONFIRMACAO",
  "CONFIRMADO",
  "SEPARANDO",
  "PRONTO_RETIRADA",
  "SAIU_ENTREGA",
] as const;

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const adminSession = await getAdminSession();

  if (!adminSession) {
    redirect("/admin/login");
  }

  // O selo de pendências aparece no menu de qualquer tela. Se a contagem falhar, o painel segue sem selo.
  const pendingOrders = await prisma.order
    .count({ where: { status: { in: [...PENDING_STATUSES] } } })
    .catch(() => 0);

  return (
    <div className="min-h-screen bg-creme lg:flex">
      <AdminImageUploadOptimizer />

      <AdminNav
        isAdmin={adminSession.role === "ADMIN"}
        email={adminSession.email}
        roleLabel={adminSession.role === "ADMIN" ? "Administrador" : "Editor"}
        pendingOrders={pendingOrders}
      />

      <div className="min-w-0 flex-1 p-4 sm:p-6">{children}</div>
    </div>
  );
}
