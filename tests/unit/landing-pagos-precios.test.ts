import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { translate } from "@/lib/i18n";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const landing = read("src/components/landing/SplitBillSection.tsx");

describe("Landing — Pagos divididos", () => {
  it("explica el flujo del cliente y lo que ve el local", () => {
    expect(landing).toContain("home.pagos.ladoCliente");
    expect(landing).toContain("home.pagos.ladoLocal");
    expect(landing).toContain("home.pagos.cliente.${k}");
    expect(landing).toContain('"suyo"');
    expect(landing).toContain('"iguales"');
    expect(landing).toContain('"porcentaje"');
    expect(landing).toContain("home.pagos.local.${k}");
    expect(landing).toContain("home.pagos.cierra");
  });
});

describe("Sitio público — sin planes ni prueba gratis", () => {
  const publicos = [
    "src/app/page.tsx",
    "src/app/faq/page.tsx",
    "src/components/ui/SiteFooter.tsx",
    "src/components/showroom/scenes.tsx",
    ...readdirSync(join(root, "src/components/landing")).map((f) => `src/components/landing/${f}`),
  ];

  it("ninguna pantalla pública linkea a precios ni a la prueba", () => {
    for (const rel of publicos) {
      expect(read(rel), rel).not.toMatch(/\/pricing|\/probar|lib\/pricing|[Pp]robá gratis/);
    }
    expect(existsSync(join(root, "src/app/pricing"))).toBe(false);
    expect(existsSync(join(root, "src/app/probar"))).toBe(false);
  });

  it("los links viejos llevan a la demo", () => {
    const config = read("next.config.ts");
    expect(config).toContain('source: "/pricing", destination: "/demo"');
    expect(config).toContain('source: "/probar", destination: "/demo"');
  });

  it("el botón principal ofrece la demo en los dos idiomas", () => {
    expect(translate("es", "home.ctaProbar")).toBe("Probar la demo");
    expect(translate("en", "home.ctaProbar")).toBe("Try the demo");
  });
});
