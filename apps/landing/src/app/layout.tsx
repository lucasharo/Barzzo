import type { Metadata, Viewport } from "next";
import { Roboto } from "next/font/google";
import "./globals.css";
import "./landing.css";
import { AuthCallbackBridge } from "../components/auth-callback-bridge";
import { Cabecalho } from "../components/landing/cabecalho";
import { Rodape } from "../components/landing/rodape";

const roboto = Roboto({
  weight: ["400", "500", "700", "900"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-roboto",
});

export const metadata: Metadata = {
  title: "Barzzo — Encontre e Agende Barbearias",
  description:
    "Descubra as melhores barbearias perto de você. Agende serviços de corte, barba e muito mais de forma rápida e fácil.",
  metadataBase: new URL("https://barzzo.io"),
  openGraph: {
    title: "Barzzo — Encontre e Agende Barbearias",
    description:
      "Descubra as melhores barbearias perto de você. Agende serviços de corte, barba e muito mais.",
    url: "https://barzzo.io",
    siteName: "Barzzo",
    locale: "pt_BR",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Barzzo — Encontre e Agende Barbearias",
    description: "Descubra as melhores barbearias perto de você.",
  },
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-48x48.png", sizes: "48x48", type: "image/png" },
      { url: "/favicon-64x64.png", sizes: "64x64", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#B45A2B",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={roboto.variable} suppressHydrationWarning>
      <head>
        {/* Aplica o tema salvo (ou o do sistema) antes da primeira pintura, para não piscar. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("barzzo-tema");if(t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches)){document.documentElement.classList.add("dark")}}catch(e){}`,
          }}
        />
      </head>
      <body className="lp min-h-screen flex flex-col bg-[--fundo] text-[--texto] transition-colors duration-150">
        <AuthCallbackBridge />
        <Cabecalho />
        <main className="flex-1 flex flex-col">{children}</main>
        <Rodape />
      </body>
    </html>
  );
}
