import type { Metadata } from "next";
import { Source_Sans_3 } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { MainLayout } from "@/components/layout/MainLayout";
import { GlobalModalContainer } from "@/components/dashboard/GlobalModalContainer";

const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SMIAB — Alimentación para el Bienestar",
  description: "Monitoreo de impresoras institucionales",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className={`${sourceSans.variable} font-sans antialiased`}>
        <Providers>
          <MainLayout>
            {children}
          </MainLayout>
          <GlobalModalContainer />
        </Providers>
      </body>
    </html>
  );
}
