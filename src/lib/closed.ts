/* Cicalino quedó solo como demo. Con esto en true:
 * - el único que entra con cuenta es el superadmin, a /admin;
 * - los QR y links reales llevan a /cerrado y sus APIs contestan 410;
 * - no se cobra, no se avisa ni se da de alta a nadie.
 * Los datos siguen en la base: volver a false reabre todo. */
export const serviceClosed: boolean = true;

export const CLOSED_ERROR = "Cicalino quedó solo como demo: esto ya no está disponible.";

/* Lo único de /api que sigue vivo es el cron, que ahora solo limpia. */
export const isClosedApi = (path: string): boolean =>
  serviceClosed && path.startsWith("/api/") && !path.startsWith("/api/cron/");

/* Pantallas de clientes reales. Las de la demo se reconocen por el token. */
export const isClosedPage = (
  path: string,
  isDemoToken: (token: string) => boolean,
): boolean => {
  if (!serviceClosed) return false;
  if (path.startsWith("/aceptar/")) return true;
  const guest = /^\/[pem]\/([^/]+)/.exec(path);
  return guest !== null && !isDemoToken(guest[1]);
};
