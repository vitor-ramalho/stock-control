import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";
import { SwRegister } from "@/components/sw-register";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const description = "Caixa, estoque e vendas para o seu negócio";

export const metadata: Metadata = {
  metadataBase: new URL("https://erp.softv.cloud"),
  title: { default: "softV Caixa", template: "%s | softV Caixa" },
  description,
  icons: { icon: "/icon.svg", apple: "/icons/apple-touch-icon.png" },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "softV Caixa",
    title: "softV Caixa — estoque, PDV, caixa e NFC-e",
    description,
    images: [{ url: "/icons/icon-512.png", width: 512, height: 512, alt: "softV Caixa" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <Providers>{children}</Providers>
        <SwRegister />
      </body>
    </html>
  );
}
