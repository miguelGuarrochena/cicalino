import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDemoSession, isDemoToken, newDemoToken } from "@/lib/demo";
import { qrTokenSchema } from "@/lib/schemas";
import {
  demoBills,
  demoClosings,
  demoOrderStatus,
  demoRpc,
  demoStaffPayment,
} from "@/lib/data/demoTables";
import { demoOrdersPage, ordersDemo } from "@/lib/mock";

const bill = (table: number) =>
  demoBills().find((b) => b.session.tableNumber === table && b.orders.length > 0)!;

describe("Demo — cuándo está prendida", () => {
  const on = "otra=1; cicalino-demo=1";

  it("solo con la cookie, y nunca en /admin", () => {
    expect(isDemoSession(on, "/panel/pagos")).toBe(true);
    expect(isDemoSession("", "/panel/pagos")).toBe(false);
    expect(isDemoSession("cicalino-demo=0", "/panel")).toBe(false);
    expect(isDemoSession(on, "/admin")).toBe(false);
  });

  it("un pedido real sigue siendo real aunque la demo esté prendida", () => {
    const real = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
    expect(isDemoSession(on, `/p/${real}`)).toBe(false);
    expect(isDemoSession("", `/p/${newDemoToken()}`)).toBe(true);
  });

  it("los tokens de la demo pasan la validación de los QR", () => {
    const token = newDemoToken();
    expect(isDemoToken(token)).toBe(true);
    expect(qrTokenSchema.safeParse(token).success).toBe(true);
    for (const o of ordersDemo()) expect(isDemoToken(o.qrToken), o.id).toBe(true);
  });

  it("el middleware abre /panel pero no /admin", () => {
    const src = readFileSync(join(process.cwd(), "src/middleware.ts"), "utf8");
    expect(src).toContain('path.startsWith("/panel") && req.cookies.get(DEMO_COOKIE)');
  });
});

describe("Demo — pedidos", () => {
  it("filtra, busca, cuenta y numera", () => {
    const q = { filtro: "todos" as const, busqueda: "", pagina: 1, tam: 20 };
    const all = demoOrdersPage(ordersDemo(), q);
    expect(all.conteos).toEqual({ todos: 5, creado: 2, listo: 1, retirado: 1, cancelado: 1 });
    expect(all.proximoNumero).toBe(43);
    expect(all.items[0].status).toBe("listo");
    expect(demoOrdersPage(ordersDemo(), { ...q, filtro: "listo" }).items).toHaveLength(1);
    expect(demoOrdersPage(ordersDemo(), { ...q, busqueda: "sof" }).items[0].reference).toBe("Sofia");
    expect(demoOrdersPage(ordersDemo(), { ...q, pagina: 2, tam: 4 }).items).toHaveLength(1);
  });
});

describe("Demo — mesas", () => {
  it("los totales cierran en todas las cuentas de ejemplo", () => {
    for (const b of demoBills()) {
      const items = b.orders.flatMap((o) => o.items).reduce((s, i) => s + i.subtotal, 0);
      expect(b.totals.consumption).toBe(items);
      expect(b.totals.paid + b.totals.pendingConfirmation).toBeLessThanOrEqual(b.totals.total);
    }
  });

  it("confirmar el último pago cierra la mesa y la pasa al historial", () => {
    const id = bill(3).session.id;
    const pago = bill(3).payments.find((p) => p.status === "pendiente")!;
    expect(demoRpc("confirmar_pago_mesa", { p_pago: pago.id, p_monto_esperado: 1 })).toEqual({
      ok: false,
      reason: "monto-cambio",
    });
    expect(
      demoRpc("confirmar_pago_mesa", { p_pago: pago.id, p_monto_esperado: pago.total }).ok,
    ).toBe(true);
    expect(demoBills().find((b) => b.session.id === id)!.session.status).toBe("cerrada");
    const rango = {
      desde: new Date(Date.now() - 3_600_000).toISOString(),
      hasta: new Date(Date.now() + 3_600_000).toISOString(),
    };
    expect(demoClosings(rango).items.map((c) => c.id)).toContain(id);
  });

  it("cobrar en caja toma el importe exacto y no cobra dos veces", () => {
    const b = bill(8);
    const pago = {
      key: crypto.randomUUID(),
      mode: "uno" as const,
      method: "efectivo" as const,
      payerName: "Diego",
      confirmed: true,
      expectedTotal: b.totals.uncovered,
    };
    expect(demoStaffPayment(b.session.id, { ...pago, expectedTotal: 1 }).ok).toBe(false);
    expect(demoStaffPayment(b.session.id, pago).ok).toBe(true);
    expect(demoStaffPayment(b.session.id, pago).ok).toBe(false);
  });

  it("una comanda no vuelve para atrás", () => {
    const o = bill(1).orders[0];
    expect(demoOrderStatus(o.id, "en_preparacion").ok).toBe(true);
    expect(demoOrderStatus(o.id, "en_preparacion").ok).toBe(false);
  });
});
