import { applicationDefault, cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { normalizeFirebasePrivateKey } from "@/lib/firebase-private-key";

function getCredential() {
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL?.trim();
  const privateKey = normalizeFirebasePrivateKey(process.env.FIREBASE_ADMIN_PRIVATE_KEY);

  if (projectId && clientEmail && privateKey) {
    return cert({ projectId, clientEmail, privateKey });
  }

  return applicationDefault();
}

// Inicialização sob demanda (não no import): uma credencial errada não pode derrubar o build
// nem o carregamento das rotas; quem chama já trata o erro (push nunca bloqueia pedido).
export function getFirebaseAdminApp(): App {
  const existing = getApps();
  if (existing.length > 0) return existing[0];
  return initializeApp({
    credential: getCredential(),
    projectId:
      process.env.FIREBASE_ADMIN_PROJECT_ID?.trim() || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
}
