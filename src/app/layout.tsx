import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

const commit = process.env.VERCEL_GIT_COMMIT_SHA;

export const metadata: Metadata = {
  title: "Diarization Demo",
  description:
    "Identify speaker turns and explore an interactive transcript on your device.",
  other: commit && /^[0-9a-f]{40}$/.test(commit) ? { "deployment-commit": commit } : {},
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body
        className={`${GeistSans.variable} ${GeistMono.variable}`}
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
