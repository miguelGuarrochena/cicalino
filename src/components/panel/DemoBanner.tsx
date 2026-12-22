"use client";

import { useApp } from "@/components/providers/Providers";
import { demoMode, leaveDemo } from "@/lib/demo";

export const DemoBanner = () => {
  const { t } = useApp();
  if (!demoMode) return null;

  return (
    <div className="bg-carbon text-crema print:hidden">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <p className="min-w-0 text-xs font-medium sm:text-sm">{t("demo.aviso")}</p>
        <button
          type="button"
          onClick={() => leaveDemo()}
          className="min-h-9 shrink-0 rounded-full bg-crema/15 px-4 text-xs font-semibold transition hover:bg-crema/25"
        >
          {t("demo.salir")}
        </button>
      </div>
    </div>
  );
};
