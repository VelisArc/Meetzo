"use client";

import { useSession } from "@/hooks/useSession";
import { useVirtualCurrencies, useWalletHistory as _useWalletHistory } from "@/hooks/useAdvancedApi";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2 as _Loader2, Zap, Gift, TrendingUp, History } from "lucide-react";

export default function WalletPage() {
  const { user } = useSession();
  const { data: currencies, isLoading, error } = useVirtualCurrencies(user?.uid || "");

  const _earnCoins = (amount: number) => amount * 10;
  const _spendCoins = (amount: number) => amount * 100;

  const getCoins = (currencyId: string) => currencies?.find(c => c.id === currencyId)?.balance || 0;

  if (!user) {
    return (
      <div className="max-w-4xl mx-auto py-8 px-4">
        <h1 className="text-3xl font-bold mb-4">My Wallet</h1>
        <p className="text-muted-foreground">Please sign in to access your wallet.</p>
      </div>
    );
  }

  const meetzoCoins = getCoins("meetzo_coins");
  const giftTokens = getCoins("gift_tokens");

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">My Wallet</h1>
        <p className="text-muted-foreground">
          Earn, spend, and track your virtual currency balance
        </p>
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Zap className="h-5 w-5" />
                Meetzo Coin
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
                Gift Tokens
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
          <p className="text-destructive">Error loading wallet: {error instanceof Error ? error.message : String(error)}</p>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {/* Meetzo Coins */}
          <Card className="bg-gradient-to-r from-primary to-secondary">
            <CardHeader>
              <CardTitle className="text-white flex items-center gap-2">
                <Zap className="h-5 w-5" />
                Meetzo Coin
              </CardTitle>
              <CardDescription className="text-white/80">
                Earn by active participation
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-4xl font-bold text-white mb-2">
                {meetzoCoins.toLocaleString()}
              </div>
              <div className="text-white/80 text-sm mb-4">
                Use for boosts, gifts, and premium features
              </div>
              
              <div className="bg-white/10 rounded-lg p-4 space-y-3">
                <div>
                  <p className="text-white/80 text-sm">Weekly Bonus</p>
                  <p className="text-white font-medium">700 coins remaining</p>
                  <Progress value={70} className="bg-white/20 h-2" />
                </div>
                
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" variant="secondary" className="w-full">
                    Claim Bonus
                  </Button>
                  <Button size="sm" variant="outline" className="w-full border-white text-white">
                    View History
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
                Gift Tokens
              </CardTitle>
              <CardDescription>
                Send to friends and matches
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold mb-2">
                {giftTokens.toLocaleString()}
              </div>
              <p className="text-muted-foreground text-sm mb-4">
                Send as gifts to your matches
              </p>
              
              <Button className="w-full mb-2">
                Send Gift
              </Button>
              <Button variant="outline" className="w-full">
                <History className="h-4 w-4 mr-2" />
                Transaction History
              </Button>
            </CardContent>
          </Card>

          {/* Quick Actions */}
          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle>Quick Actions</CardTitle>
              <CardDescription>
                Earn or spend coins instantly
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid md:grid-cols-3 gap-4">
                <div className="bg-muted p-4 rounded-lg text-center">
                  <TrendingUp className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                  <p className="font-medium mb-1">Daily Login</p>
                  <p className="text-sm text-muted-foreground">Earn 50 coins</p>
                  <Button size="sm" className="mt-2">Claim Now</Button>
                </div>
                
                <div className="bg-muted p-4 rounded-lg text-center">
                  <TrendingUp className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                  <p className="font-medium mb-1">Complete Profile</p>
                  <p className="text-sm text-muted-foreground">Earn 200 coins</p>
                  <Button size="sm" className="mt-2" disabled>
                    Completed
                  </Button>
                </div>
                
                <div className="bg-muted p-4 rounded-lg text-center">
                  <TrendingUp className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                  <p className="font-medium mb-1">View Matches</p>
                  <p className="text-sm text-muted-foreground">Earn 10 coins</p>
                  <Button size="sm" className="mt-2">View</Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Earning History Card */}
          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle>Recent Activity</CardTitle>
              <CardDescription>
                Your recent coin earnings and spending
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
                            Balance: {currency.balance.toLocaleString()}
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
                    No transaction history yet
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
