import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "zKorp Wallet (devnet)",
  description: "Wallet web zKorp pour les devnets Starknet L1. Pas de fonds réels.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
