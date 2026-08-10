import type { Metadata } from "next";
import { AuthProvider } from "@/components/AuthProvider";
import Navigation from "@/components/Navigation";
import "./globals.css";

export const metadata: Metadata = {
  title: "Meetzo - Find Your Match",
  description: "Discover meaningful connections on Meetzo. Swipe, match, and chat with people who share your interests.",
  icons: {
    icon: "/icon.png",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <Navigation />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
