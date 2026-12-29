// Aceita a chave privada do Firebase como foi colada na Vercel: com aspas, com "\n" literais,
// com quebras de linha reais ou até o JSON inteiro da conta de serviço.
export function normalizeFirebasePrivateKey(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  let value = raw.trim();
  if (value.startsWith("{")) {
    try {
      const parsed = JSON.parse(value) as { private_key?: string };
      if (!parsed.private_key) return undefined;
      value = parsed.private_key.trim();
    } catch {
      return undefined;
    }
  }
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }
  value = value.replace(/\\r\\n|\\n/g, "\n").replace(/\r\n/g, "\n").trim();
  return value.includes("BEGIN PRIVATE KEY") ? value : undefined;
}
