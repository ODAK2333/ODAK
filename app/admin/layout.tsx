
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "ODAK Admin",
  description: "ODAK yönetim paneli",
  manifest: "/admin-manifest.webmanifest",
};

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
