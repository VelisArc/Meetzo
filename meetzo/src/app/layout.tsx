import type { Metadata } from "next";
import { Outfit } from "next/font/google";
import { AuthProvider } from "@/components/AuthProvider";
import Navigation from "@/components/Navigation";
import "./globals.css";

const outfit = Outfit({ subsets: ["latin"] });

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
      <body className={outfit.className}>
        <AuthProvider>
          <div className="flex h-[100dvh] w-full overflow-hidden bg-gray-50/50">
            <Navigation />
            <main className="flex-1 h-full overflow-y-auto pb-16 md:pb-0 relative">
              {children}
            </main>
          </div>
        </AuthProvider>
      </body>
    </html>
  );
}
