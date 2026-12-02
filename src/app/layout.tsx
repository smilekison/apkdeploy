import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "APKDeploy",
  description: "Self-hosted Android APK build platform"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
