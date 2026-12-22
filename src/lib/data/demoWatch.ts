/* El "realtime" de la demo. demoTables se carga solo cuando hace falta, así
 * que quien usa el panel con su cuenta no baja los datos de ejemplo. */
export const watchDemoTables = (
  onChange: () => void,
): { unsubscribe: () => void; isHealthy: () => boolean } => {
  let stopped = false;
  let stop = () => {};
  void import("@/lib/data/demoTables").then(({ subscribeDemoTables }) => {
    if (!stopped) stop = subscribeDemoTables(onChange);
  });
  return {
    unsubscribe: () => {
      stopped = true;
      stop();
    },
    isHealthy: () => true,
  };
};
