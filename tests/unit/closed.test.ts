import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { newDemoToken } from "@/lib/demo";

const session = vi.hoisted(() => ({ rol: null as string | null }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabase: () => null }));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: session.rol ? { id: "u1" } : null } }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { rol: session.rol } }) }),
      }),
    }),
  }),
}));

import { middleware } from "@/middleware";

const REAL = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

const visit = async (path: string, cookie = "") => {
  const res = await middleware(
    new NextRequest(`https://cicalino.test${path}`, { headers: { cookie } }),
  );
  const to = res.headers.get("location");
  return to ? new URL(to).pathname : res.status;
};

describe("Servicio cerrado: queda solo la demo", () => {
  beforeEach(() => {
    session.rol = null;
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  });

  it("los QR y links reales llevan al aviso, con o sin la demo prendida", async () => {
    for (const p of [`/p/${REAL}`, `/e/${REAL}`, `/m/${REAL}`, "/aceptar/abc"]) {
      expect(await visit(p), p).toBe("/cerrado");
      expect(await visit(p, "cicalino-demo=1"), p).toBe("/cerrado");
    }
    expect(await visit(`/p/${newDemoToken()}`)).toBe(200);
    expect(await visit("/cerrado")).toBe(200);
  });

  it("las APIs contestan 410, salvo el cron de limpieza", async () => {
    for (const p of [`/api/m/${REAL}/pedidos`, "/api/mp/webhook", "/api/push/subscribe"]) {
      expect(await visit(p), p).toBe(410);
    }
    expect(await visit("/api/cron/cobros")).toBe(200);
  });

  it("sin cuenta: el panel es la demo y /admin pide entrar", async () => {
    expect(await visit("/panel/pagos")).toBe("/demo");
    expect(await visit("/panel/pagos", "cicalino-demo=1")).toBe(200);
    expect(await visit("/admin", "cicalino-demo=1")).toBe("/login");
    expect(await visit("/")).toBe(200);
  });

  it.each(["admin", "supervisor", "empleado"])("la cuenta de un local (%s) no entra", async (rol) => {
    session.rol = rol;
    expect(await visit("/panel")).toBe("/cerrado");
    expect(await visit("/admin")).toBe("/cerrado");
    expect(await visit("/login")).toBe(200);
  });

  it("el superadmin entra a /admin y puede ver un local", async () => {
    session.rol = "superadmin";
    expect(await visit("/login")).toBe("/admin");
    expect(await visit("/admin")).toBe(200);
    expect(await visit("/panel")).toBe(200);
  });
});

describe("Servicio cerrado: no sale nada a los locales", () => {
  it("solo sale el mail de recuperar la contraseña", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.resetModules();
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { sendEmail } = await import("@/lib/email/resend");
    const mail = { to: "a@b.test", subject: "s", html: "h" };
    expect(await sendEmail({ ...mail, tipo: "overdue" })).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await sendEmail({ ...mail, tipo: "recuperacion" })).toBe(true);
    vi.unstubAllGlobals();
  });
});
