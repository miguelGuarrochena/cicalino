"use client";

import Link from "next/link";
import { Controls } from "@/components/ui/Controls";
import { Logo } from "@/components/ui/Logo";
import { SiteFooter } from "@/components/ui/SiteFooter";
import { useApp } from "@/components/providers/Providers";

/* Adonde llega quien abre un QR, un link o una cuenta de cuando Cicalino
 * estaba en servicio. */
const CerradoPage = () => {
  const { t } = useApp();
  return (
    <div className="flex min-h-dvh flex-col bg-crema">
      <main className="relative flex flex-1 flex-col items-center justify-center px-5 py-16 text-center">
        <Controls className="absolute right-4 top-4 sm:right-6 sm:top-6" />
        <Logo className="h-12" />
        <h1 className="mt-8 font-display text-3xl uppercase tracking-tight text-carbon sm:text-4xl">
          {t("cerrado.titulo")}
        </h1>
        <p className="mt-3 max-w-md text-sm text-carbon/65 sm:text-base">
          {t("cerrado.texto")}
        </p>
        <Link
          href="/demo"
          className="mt-8 flex min-h-12 items-center justify-center rounded-full bg-marca px-8 text-sm font-semibold text-crema transition hover:bg-marca-fuerte active:scale-95"
        >
          {t("home.ctaProbar")}
        </Link>
        <p className="mt-6 text-xs text-carbon/55">
          {t("cerrado.contacto")}{" "}
          <a
            href="mailto:info@cicalino.net"
            className="font-semibold text-marca hover:underline"
          >
            info@cicalino.net
          </a>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
};
export default CerradoPage;
