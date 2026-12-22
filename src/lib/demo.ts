/* La demo pública (/demo): el panel de verdad, con datos inventados que viven
 * en el navegador de quien la abre. No lee ni escribe la base.
 *
 * La marca es una cookie de sesión porque la necesitan los dos lados: el
 * middleware, para dejar pasar a /panel sin cuenta, y el navegador, para que
 * `supabaseConfigured` dé false y todo el panel use los datos de ejemplo. */

export const DEMO_COOKIE = "cicalino-demo";

/* Los QR de la demo se reconocen por el token. Así un pedido real abierto en
 * un navegador que tiene la demo prendida sigue mostrando el pedido real. */
const DEMO_TOKEN_PREFIX = "de300000-";

export const DEMO_ORG_ID = "org-esquina";
export const DEMO_BRANCH_ID = "de300000-0000-4000-8000-000000000001";

export const newDemoToken = (): string =>
  DEMO_TOKEN_PREFIX + crypto.randomUUID().slice(DEMO_TOKEN_PREFIX.length);

export const isDemoToken = (token: string): boolean =>
  token.startsWith(DEMO_TOKEN_PREFIX);

export const isDemoSession = (cookies: string, path: string): boolean => {
  const guest = /^\/[pem]\/([^/]+)/.exec(path);
  if (guest) return isDemoToken(guest[1]);
  /* El superadmin trabaja siempre con la base real. */
  if (path.startsWith("/admin")) return false;
  return cookies.split(";").some((c) => c.trim() === `${DEMO_COOKIE}=1`);
};

/* Se resuelve una vez, al cargar la página: por eso entrar y salir de la demo
 * recargan en vez de navegar. */
export const demoMode: boolean =
  typeof document !== "undefined" &&
  isDemoSession(document.cookie, window.location.pathname);

const STORAGE_SUFFIX = ":demo";

/* En la demo los stores guardan aparte, para no pisar la sesión ni la
 * configuración de quien además usa Cicalino con su cuenta. */
export const storeKey = (name: string): string =>
  demoMode ? name + STORAGE_SUFFIX : name;

const clearDemoStorage = () => {
  try {
    Object.keys(localStorage)
      .filter((k) => k.endsWith(STORAGE_SUFFIX) || k.includes(DEMO_BRANCH_ID))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
  }
};

/* Cada entrada arranca de cero: los pedidos de ejemplo llevan la hora de
 * cuando se crearon, y los de ayer mostrarían "Lleva 1440 min". */
export const enterDemo = () => {
  clearDemoStorage();
  document.cookie = `${DEMO_COOKIE}=1; path=/; samesite=lax`;
  window.location.replace("/panel");
};

export const leaveDemo = (to = "/") => {
  clearDemoStorage();
  document.cookie = `${DEMO_COOKIE}=; path=/; max-age=0; samesite=lax`;
  window.location.replace(to);
};
