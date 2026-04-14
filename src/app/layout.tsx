import type { Metadata } from "next";
import { Geist, Geist_Mono, Lora } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Lora serves as the serif substitute for Anthropic Serif — weight 500 only,
// matching the single-weight principle in the design system.
const lora = Lora({
  variable: "--font-lora",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "DataViz AI — Intelligent Data Visualization",
  description:
    "Upload your datasets and generate beautiful, interactive Plotly charts through natural language conversation. Powered by local Ollama models.",
  keywords: ["data visualization", "AI", "charts", "Plotly", "Ollama", "CSV", "analytics"],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${lora.variable} antialiased h-screen overflow-hidden`}
        suppressHydrationWarning
        style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}
      >
        {children}
      </body>
    </html>
  );
}
