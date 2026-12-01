import type { Metadata, Viewport } from "next";
import { Lora, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const lora = Lora({
  variable: "--font-serif-wood",
  subsets: ["latin"],
});

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-sans-wood",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Ring Blast",
  description: "Color-ring matching wooden puzzle game",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${lora.variable} ${plusJakarta.variable} h-full antialiased`}>
      <body className="h-full overflow-hidden select-none overscroll-none">{children}</body>
    </html>
  );
}
