import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { buildCsp, cspEnforce } from "@/lib/security/csp";
import { isClosedApi, isClosedPage, serviceClosed } from "@/lib/closed";
import { DEMO_COOKIE, isDemoToken } from "@/lib/demo";

type CookieItem = { name: string; value: string; options?: CookieOptions };

const nuevoNonce = (): string => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
};

export const middleware = async (req: NextRequest) => {
  const path = req.nextUrl.pathname;

  if (isClosedApi(path)) {
    return NextResponse.json({ ok: false, reason: "closed" }, { status: 410 });
  }
  /* El cron se autoriza solo, con su token. */
  if (path.startsWith("/api/")) return NextResponse.next();

  const protegido = path.startsWith("/panel") || path.startsWith("/admin");
  const esLogin = path === "/login" || path === "/entrar";

  const nonce = nuevoNonce();
  const enforce = cspEnforce();
  /* La política sale distinta según la ruta: con nonce donde Next lo puede
   * estampar (páginas dinámicas) y sin él en las estáticas, que se generan en
   * el build. Ver el comentario largo en lib/security/csp.ts. */
  const csp = buildCsp(nonce, enforce, path);
  const cspHeader = enforce
    ? "Content-Security-Policy"
    : "Content-Security-Policy-Report-Only";

  const reqHeaders = new Headers(req.headers);
  reqHeaders.set("x-nonce", nonce);
  // Next lee esta cabecera del request para poner el nonce en sus scripts.
  reqHeaders.set("Content-Security-Policy", csp);

  const conCsp = <T extends NextResponse>(r: T): T => {
    r.headers.set(cspHeader, csp);
    return r;
  };

  const seguir = () =>
    conCsp(NextResponse.next({ request: { headers: reqHeaders } }));

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  /* La demo no lleva cuenta. Solo abre las pantallas de /panel, que no traen
   * datos: con la cookie puesta el navegador usa los de ejemplo, y lo real lo
   * sigue cuidando la base (RLS). /admin queda afuera. */
  if (path.startsWith("/panel") && req.cookies.get(DEMO_COOKIE)?.value === "1") {
    return seguir();
  }

  if ((!url || !anon) && process.env.NODE_ENV === "production" && protegido) {
    return conCsp(
      new NextResponse("Cicalino: faltan variables de Supabase en el deploy.", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8" },
      }),
    );
  }

  const irA = (destino: string) => {
    const to = req.nextUrl.clone();
    to.pathname = destino;
    to.search = "";
    return conCsp(NextResponse.redirect(to));
  };

  if (isClosedPage(path, isDemoToken)) return irA("/cerrado");

  /* /panel and /admin need a session. Public routes skip getUser(): it's a
   * network call to Supabase Auth, and customer screens poll every few
   * seconds, so keeping it off those routes keeps that traffic off Auth. */
  if (!protegido && !esLogin) return seguir();

  if (!url || !anon) return seguir();

  let res = NextResponse.next({ request: { headers: reqHeaders } });

  const supabase = createServerClient(url, anon, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list: CookieItem[]) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: { headers: reqHeaders } });
        list.forEach(({ name, value, options }) =>
          res.cookies.set({ name, value, ...options }),
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  /* Sin cuenta, /panel es la demo (por ejemplo, si venció su cookie). */
  if (serviceClosed && !user && path.startsWith("/panel")) return irA("/demo");

  if (protegido && !user) {
    const login = req.nextUrl.clone();
    login.pathname = "/login";
    login.searchParams.set("next", path);
    return conCsp(NextResponse.redirect(login));
  }

  if (user && (esLogin || (serviceClosed && protegido))) {
    const { data: perfil } = await supabase
      .from("usuarios")
      .select("rol")
      .eq("id", user.id)
      .maybeSingle();
    const superadmin = perfil?.rol === "superadmin";
    if (esLogin) {
      if (superadmin) return irA("/admin");
      /* Una sesión vieja de un local no tapa el login. */
      if (!serviceClosed) return irA("/panel");
    } else if (!superadmin) {
      return irA("/cerrado");
    }
  }

  return conCsp(res);
};

export const config = {
  matcher: [
    /* Las rutas de /api no llevan CSP ni nonce. Pasan por acá solo para
     * contestar que el servicio cerró; el cron se autoriza por su cuenta. */
    "/api/:path*",
    /*
     * /monitoring es el túnel de Sentry: reenvía eventos y no tiene por qué
     * pasar por acá. */
    "/((?!api/|monitoring|_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
