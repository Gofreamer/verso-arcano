import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Site em preparação" };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
