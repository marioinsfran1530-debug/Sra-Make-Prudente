// Endereços de imagem otimizados (lógica pura, para ser testada).
//
// As fotos ficam no storage público do Supabase, e cada download sai da cota de tráfego
// (egress) dele. Passando pelo otimizador do Next (/_next/image) a foto é reduzida para o
// tamanho que a tela usa e fica em cache na Vercel, então o Supabase só entrega uma vez.

const STORAGE_MARKER = "/storage/v1/object/public/";

// Larguras aceitas pelo Next por padrão (imageSizes + deviceSizes).
export const ALLOWED_IMAGE_WIDTHS = [16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920] as const;

export function isOptimizable(url: string | null | undefined): url is string {
  return typeof url === "string" && url.startsWith("https://") && url.includes(STORAGE_MARKER);
}

function nearestAllowed(width: number): number {
  return ALLOWED_IMAGE_WIDTHS.find((allowed) => allowed >= width) ?? ALLOWED_IMAGE_WIDTHS[ALLOWED_IMAGE_WIDTHS.length - 1];
}

export function optimizedImageSrc(url: string, width: number): string {
  if (!isOptimizable(url)) return url;
  return `/_next/image?url=${encodeURIComponent(url)}&w=${nearestAllowed(width)}&q=75`;
}

export function optimizedImageSrcSet(url: string, widths: readonly number[]): string | undefined {
  if (!isOptimizable(url)) return undefined;
  const unique = Array.from(new Set(widths.map(nearestAllowed))).sort((a, b) => a - b);
  return unique.map((w) => `${optimizedImageSrc(url, w)} ${w}w`).join(", ");
}
