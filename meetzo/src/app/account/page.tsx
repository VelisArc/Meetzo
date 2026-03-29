import { AccountDashboard } from "@/components/account-dashboard";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function AccountPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <main className="pt-16">
        <AccountDashboard />
      </main>
      <SiteFooter />
    </div>
  );
}
