import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Beam — share anything with a friend, instantly",
  description:
    "A Chrome extension to send screens, files, links and clipboard between your computer and your friends' — Mac, Windows, Linux.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
