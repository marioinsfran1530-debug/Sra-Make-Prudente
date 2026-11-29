"use client";

import { useEffect, useState } from "react";
import { ImageOff, Sparkles } from "lucide-react";
import { optimizedImageSrc, optimizedImageSrcSet } from "@/lib/image-url";

export function ProductImage({
  name,
  imageUrl,
  className = "",
  loading = "eager",
  fit = "cover",
  widths = [256, 384, 640],
  sizes = "(min-width: 1024px) 25vw, 50vw",
}: {
  name: string;
  imageUrl?: string | null;
  className?: string;
  loading?: "eager" | "lazy";
  // "contain" mostra a foto inteira (artes e fotos não quadradas); "cover" preenche o quadro.
  fit?: "cover" | "contain";
  // Larguras (px) pedidas ao otimizador e o espaço que a foto ocupa na tela.
  widths?: readonly number[];
  sizes?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [imageUrl]);

  if (imageUrl && !failed) {
    // Mantemos <img> porque as fotos já chegam do storage público, mas
    // listagens podem adiar downloads fora da viewport para não competir
    // com o conteúdo principal da página.
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={optimizedImageSrc(imageUrl, widths[Math.min(1, widths.length - 1)])}
        srcSet={optimizedImageSrcSet(imageUrl, widths)}
        sizes={optimizedImageSrcSet(imageUrl, widths) ? sizes : undefined}
        alt={name}
        loading={loading}
        decoding="async"
        fetchPriority={loading === "lazy" ? "low" : "auto"}
        onError={() => setFailed(true)}
        className={`${fit === "contain" ? "object-contain" : "object-cover"} bg-white ${className}`}
      />
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center relative overflow-hidden text-center ${className}`}
      style={{
        background: "linear-gradient(150deg, #FFF6FA 0%, #FBE4EF 55%, #F3D9EA 100%)",
      }}
      aria-label={`Imagem indisponível para ${name}`}
    >
      <ImageOff size={20} className="text-rosa-profundo/55" />
      <span className="mt-1 px-2 text-[9px] font-semibold leading-tight text-rosa-profundo/65">
        Imagem indisponível
      </span>
      <Sparkles
        className="absolute"
        style={{ color: "#C9972E", opacity: 0.3, width: 14, height: 14, top: 7, right: 8 }}
      />
    </div>
  );
}
