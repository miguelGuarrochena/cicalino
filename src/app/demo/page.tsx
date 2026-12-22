"use client";

import { useEffect } from "react";
import { MascotLoader } from "@/components/ui/MascotLoader";
import { enterDemo } from "@/lib/demo";

/* El link para compartir. Prende la demo y entra al panel. */
const DemoPage = () => {
  useEffect(() => {
    enterDemo();
  }, []);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-crema">
      <MascotLoader className="h-16" />
    </div>
  );
};
export default DemoPage;
