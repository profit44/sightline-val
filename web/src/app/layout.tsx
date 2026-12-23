import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Sightline · VALORANT & Game Changers Tactical Scouting",
  description:
    "Utility placement heatmaps, Operator sniper profiler and anti-strat dossiers for Cloud9, built on official GRID data.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={geistSans.variable + " " + geistMono.variable + " antialiased"}>
      <body>{children}</body>
    </html>
  );
}
