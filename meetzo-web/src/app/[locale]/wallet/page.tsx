"use client";

import { useTranslations } from "next-intl";
import { useSession } from "@/hooks/useSession";
import { useVirtualCurrencies, useWalletHistory as _useWalletHistory } from "@/hooks/useAdvancedApi";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2 as _Loader2, Zap, Gift, TrendingUp, History } from "lucide-react";

export default function WalletPage() {
  const t = useTranslations("wallet");
  const { user } = useSession();
  const { data: currencies, isLoading, error } = useVirtualCurrencies(user?.uid || "");

  const _earnCoins = (amount: number) => amount * 10;
  const _spendCoins = (amount: number) => amount * 100;

  const getCoins = (currencyId: string) => currencies?.find(c => c.id === currencyId)?.balance || 0;

  if (!user) {
    return (
      <div className="max-w-4xl mx-auto py-8 px-4">
        <h1 className="text-3xl font-bold mb-4">{t("title")}</h1>
        <p className="text-muted-foreground">{t("signInRequired")}</p>
      </div>
    );
  }

  const meetzoCoins = getCoins("meetzo_coins");
  const giftTokens = getCoins("gift_tokens");

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">{t("title")}</h1>
        <p className="text-muted-foreground">
          {t("subtitle")}
        </p>
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Zap className="h-5 w-5" />
                {t("meetzoCoin")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Skeleton className="h-8 w-24 mb-2" />
              <Skeleton className="h-4 w-32" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Gift className="h-5 w-5" />
                {t("giftTokens")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Skeleton className="h-8 w-24 mb-2" />
              <Skeleton className="h-4 w-32" />
            </CardContent>
          </Card>
        </div>
      ) : error ? (
        <div className="text-center py-12">
          <p className="text-destructive">{t("loadError", { error: error instanceof Error ? error.message : String(error) })}</p>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {/* Meetzo Coins */}
          <Card className="bg-gradient-to-r from-primary to-secondary">
            <CardHeader>
              <CardTitle className="text-white flex items-center gap-2">
                <Zap className="h-5 w-5" />
                {t("meetzoCoin")}
              </CardTitle>
              <CardDescription className="text-white/80">
                {t("earnByParticipating")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-4xl font-bold text-white mb-2">
                {meetzoCoins.toLocaleString()}
              </div>
              <div className="text-white/80 text-sm mb-4">
                {t("coinUse")}
              </div>
              
              <div className="bg-white/10 rounded-lg p-4 space-y-3">
                <div>
                  <p className="text-white/80 text-sm">{t("weeklyBonus")}</p>
                  <p className="text-white font-medium">{t("weeklyBonusRemaining")}</p>
                  <Progress value={70} className="bg-white/20 h-2" />
                </div>
                
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" variant="secondary" className="w-full">
                    {t("claimBonus")}
                  </Button>
                  <Button size="sm" variant="outline" className="w-full border-white text-white">
                    {t("viewHistory")}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Gift Tokens */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Gift className="h-5 w-5" />
                {t("giftTokens")}
              </CardTitle>
              <CardDescription>
                {t("sendToFriends")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold mb-2">
                {giftTokens.toLocaleString()}
              </div>
              <p className="text-muted-foreground text-sm mb-4">
                {t("sendAsGifts")}
              </p>

              <Button className="w-full mb-2">
                {t("sendGift")}
              </Button>
              <Button variant="outline" className="w-full">
                <History className="h-4 w-4 mr-2" />
                {t("transactionHistory")}
              </Button>
            </CardContent>
          </Card>

          {/* Quick Actions */}
          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle>{t("quickActions")}</CardTitle>
              <CardDescription>
                {t("quickActionsDesc")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid md:grid-cols-3 gap-4">
                <div className="bg-muted p-4 rounded-lg text-center">
                  <TrendingUp className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                  <p className="font-medium mb-1">{t("dailyLogin")}</p>
                  <p className="text-sm text-muted-foreground">{t("earnCoinsAmount", { count: 50 })}</p>
                  <Button size="sm" className="mt-2">{t("claimNow")}</Button>
                </div>
                
                <div className="bg-muted p-4 rounded-lg text-center">
                  <TrendingUp className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                  <p className="font-medium mb-1">{t("completeProfile")}</p>
                  <p className="text-sm text-muted-foreground">{t("earnCoinsAmount", { count: 200 })}</p>
                  <Button size="sm" className="mt-2" disabled>
                    {t("completed")}
                  </Button>
                </div>
                
                <div className="bg-muted p-4 rounded-lg text-center">
                  <TrendingUp className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                  <p className="font-medium mb-1">{t("viewMatches")}</p>
                  <p className="text-sm text-muted-foreground">{t("earnCoinsAmount", { count: 10 })}</p>
                  <Button size="sm" className="mt-2">{t("view")}</Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Earning History Card */}
          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle>{t("recentActivity")}</CardTitle>
              <CardDescription>
                {t("recentActivityDesc")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {currencies && currencies.length > 0 ? (
                  currencies.map(currency => (
                    <div
                      key={currency.id}
                      className="flex items-center justify-between p-3 border rounded"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                          <span className="text-lg font-bold">{currency.symbol}</span>
                        </div>
                        <div>
                          <p className="font-medium">{currency.name}</p>
                          <p className="text-sm text-muted-foreground">
                            {t("balanceLabel", { balance: currency.balance.toLocaleString() })}
                          </p>
                        </div>
                      </div>
                      <Badge variant={currency.type === "earned" ? "default" : "secondary"}>
                        {currency.type}
                      </Badge>
                    </div>
                  ))
                ) : (
                  <p className="text-center text-muted-foreground py-8">
                    {t("noTransactions")}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
