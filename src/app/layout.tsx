import type { Metadata } from "next";
import { Bodoni_Moda, JetBrains_Mono, Jost } from "next/font/google";
import "./globals.css";

const bodoni = Bodoni_Moda({ variable: "--font-bodoni", subsets: ["latin"] });
const jost = Jost({ variable: "--font-jost", subsets: ["latin"] });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "LeadDesk AI",
  description: "The AI front desk that turns messages into booked appointments.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`dark ${bodoni.variable} ${jost.variable} ${jetbrains.variable}`}>
      <body className={`${bodoni.variable} ${jost.variable} ${jetbrains.variable}`}>
        {children}
      </body>
    </html>
  );
}
