import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "zKorp Wallet (devnet)",
  description: "zKorp web wallet for Starknet L1 devnets. No real funds.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
