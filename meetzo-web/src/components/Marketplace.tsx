"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { getApiUrl } from "@/lib/api";
import { ShoppingBag, Gift, Star, Heart, Zap, Crown, Shield, Loader2, ChevronRight, Filter, ShoppingCart, Plus, X } from "lucide-react";

export interface MarketplaceItem {
  id: string;
  creatorId?: string;
  type: string;
  name: string;
  description: string;
  priceCredits: number;
  currencyId?: string;
  priceLabel?: string;
  priceCurrency?: string;
  currencyAmount?: number;
  images: string[];
  previewUrl?: string;
  category: string;
  tags: string[];
  rarity: "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythic";
  isActive: boolean;
  isLimited: boolean;
  limitedQuantity?: number;
  soldCount: number;
  maxPerUser?: number;
  releaseAt?: string;
  expiresAt?: string;
  metadata: Record<string, unknown>;
  revenueShare: number;
  createdAt: string;
  updatedAt: string;
}

type EconomyShopItem = {
  id: string;
  name?: string;
  description?: string;
  category?: string;
  currencyId?: string;
  price?: number;
  iconUrl?: string;
  previewUrl?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
  isLimited?: boolean;
  limitedQuantity?: number;
  limitedSold?: number;
  maxPerUser?: number;
  saleEndsAt?: string;
  createdAt?: string;
  updatedAt?: string;
};

type EconomyCurrency = { id: string; code?: string; symbol?: string; decimals?: number };

const ECONOMY_CATEGORIES: Record<string, string> = {
  gifts: "gift",
  stickers: "effect",
  themes: "theme",
  badges: "badge",
  profile_frames: "effect",
  chat_effects: "effect",
  subscriptions: "subscription",
};

function toMarketplaceItem(item: EconomyShopItem, currencies: Map<string, EconomyCurrency>): MarketplaceItem {
  const metadata = item.metadata ?? {};
  const rarity = metadata.badgeRarity;
  const allowedRarities = ["common", "uncommon", "rare", "epic", "legendary", "mythic"];
  const category = item.category ?? "gift";

  const currency = item.currencyId ? currencies.get(item.currencyId) : undefined;
  const decimals = Math.max(0, currency?.decimals ?? 0);
  const amount = Number(item.price ?? 0) / (10 ** decimals);

  return {
    id: item.id,
    creatorId: "meetzo",
    type: category,
    name: item.name ?? "Meetzo item",
    description: item.description ?? "",
    priceCredits: Number(item.price ?? 0),
    currencyId: item.currencyId,
    priceLabel: currency
      ? `${currency.symbol || currency.code || ""}${amount.toLocaleString(undefined, { maximumFractionDigits: decimals })}`
      : undefined,
    images: item.iconUrl ? [item.iconUrl] : [],
    previewUrl: item.previewUrl,
    category,
    tags: item.tags ?? [],
    rarity: allowedRarities.includes(String(rarity)) ? (rarity as MarketplaceItem["rarity"]) : "common",
    isActive: true,
    isLimited: Boolean(item.isLimited),
    limitedQuantity: item.limitedQuantity,
    soldCount: item.limitedSold ?? 0,
    maxPerUser: item.maxPerUser,
    expiresAt: item.saleEndsAt,
    metadata,
    revenueShare: 0,
    createdAt: item.createdAt ?? "",
    updatedAt: item.updatedAt ?? "",
  };
}

export interface Purchase {
  id: string;
  buyerId: string;
  itemId: string;
  quantity: number;
  priceCredits: number;
  priceCurrency?: string;
  currencyAmount?: number;
  status: "pending" | "completed" | "failed" | "refunded" | "disputed";
  paymentMethod: "credits" | "card" | "paypal" | "apple_pay" | "google_pay" | "crypto";
  transactionId?: string;
  receiptData?: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  completedAt?: string;
  refundedAt?: string;
}

interface MarketplaceProps {
  className?: string;
  onItemClick?: (item: MarketplaceItem) => void;
}

const RARITY_COLORS = {
  common: "bg-gray-100 text-gray-700 border-gray-200",
  uncommon: "bg-green-100 text-green-700 border-green-200",
  rare: "bg-blue-100 text-blue-700 border-blue-200",
  epic: "bg-purple-100 text-purple-700 border-purple-200",
  legendary: "bg-amber-100 text-amber-700 border-amber-200",
  mythic: "bg-gradient-to-r from-pink-100 to-purple-100 text-pink-700 border-pink-200",
};

const RARITY_ICONS = {
  common: Star,
  uncommon: Heart,
  rare: Gift,
  epic: Crown,
  legendary: Zap,
  mythic: Shield,
};

export function Marketplace({ className = "", onItemClick }: MarketplaceProps) {
  const t = useTranslations("marketplace");
  const router = useRouter();
  const { user, getIdToken } = useAuth();
  const [items, setItems] = useState<MarketplaceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectedItem, setSelectedItem] = useState<MarketplaceItem | null>(null);
  const [filters, setFilters] = useState({
    type: "",
    category: "",
    rarity: "",
    minPrice: "",
    maxPrice: "",
    search: "",
    sortBy: "newest" as "newest" | "popular" | "price_asc" | "price_desc",
    limit: 20,
    offset: 0,
  });
  const [showFilters, setShowFilters] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [purchasing, setPurchasing] = useState<string | null>(null);

  const fetchItems = useCallback(async (reset = false) => {
    if (!user) return;
    
    if (reset) {
      setItems([]);
      setFilters(prev => ({ ...prev, offset: 0 }));
      setHasMore(true);
    }
    
    if (!hasMore && !reset) return;
    
    setLoading(true);
    setError(null);

    try {
      const idToken = await getIdToken();
      const params = new URLSearchParams();
      const category = ECONOMY_CATEGORIES[filters.category] ?? filters.category;
      if (category) params.set("category", category);
      if (filters.maxPrice) params.set("maxPrice", filters.maxPrice);
      params.set("limit", String(filters.limit));
      params.set("offset", String(reset ? 0 : filters.offset));
      
      const response = await fetch(getApiUrl(`/api/economy/shop?${params.toString()}`), {
        headers: { Authorization: `Bearer ${idToken}` },
      });

      if (!response.ok) throw new Error(`Failed to fetch items: ${response.status}`);
      
      const data: unknown = await response.json();
      if (!Array.isArray(data)) throw new Error("Marketplace returned an invalid item list");
      const currenciesResponse = await fetch(getApiUrl("/api/economy/currencies"), {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const currenciesData: unknown = currenciesResponse.ok ? await currenciesResponse.json() : [];
      const currencies = new Map<string, EconomyCurrency>(
        Array.isArray(currenciesData)
          ? (currenciesData as EconomyCurrency[]).map((currency): [string, EconomyCurrency] => [currency.id, currency])
          : [],
      );
      const newItems = data.map((item) => toMarketplaceItem(item as EconomyShopItem, currencies));
      
      if (reset) {
        setItems(newItems);
      } else {
        setItems(prev => [...prev, ...newItems]);
      }
      
      setHasMore(newItems.length >= (filters.limit || 20));
      setFilters(prev => ({ ...prev, offset: prev.offset + newItems.length }));
    } catch (err) {
      console.error("Failed to fetch marketplace items:", err);
      setError(err instanceof Error ? err.message : "Failed to load marketplace");
    } finally {
      setLoading(false);
    }
  }, [user, getIdToken, filters, hasMore]);

  const fetchItemsRef = useRef(fetchItems);
  useEffect(() => {
    fetchItemsRef.current = fetchItems;
  }, [fetchItems]);

  useEffect(() => {
    fetchItemsRef.current(true);
  }, [user, filters.category, filters.maxPrice]);

  const handlePurchase = async (item: MarketplaceItem, quantity = 1) => {
    if (!user) return;
    setPurchasing(item.id);

    try {
      const idToken = await getIdToken();
      const response = await fetch(getApiUrl("/api/economy/purchase"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ itemId: item.id, quantity, currencyId: item.currencyId }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "Purchase failed");
      }

      await response.json();
      setNotice({ ok: true, text: t("purchaseSuccess", { itemName: item.name }) });
      setSelectedItem(null);
      void fetchItems(true);
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : t("purchaseFailed") });
    } finally {
      setPurchasing(null);
    }
  };

  const handleFilterChange = (key: string, value: string) => {
    setFilters(prev => ({ ...prev, [key]: value }));
  };

  const clearFilters = () => {
    setFilters({
      type: "",
      category: "",
      rarity: "",
      minPrice: "",
      maxPrice: "",
      search: "",
      sortBy: "newest",
      limit: 20,
      offset: 0,
    });
  };

  const loadMore = () => {
    fetchItems(false);
  };

  const visibleItems = items
    .filter((item) => {
      const search = filters.search.trim().toLocaleLowerCase();
      const selectedCategory = ECONOMY_CATEGORIES[filters.category] ?? filters.category;
      const minPrice = Number(filters.minPrice);
      return (!search || `${item.name} ${item.description} ${item.tags.join(" ")}`.toLocaleLowerCase().includes(search)) &&
        (!selectedCategory || item.category === selectedCategory) &&
        (!filters.rarity || item.rarity === filters.rarity) &&
        (!filters.type || item.type === filters.type) &&
        (!filters.minPrice || item.priceCredits >= minPrice);
    })
    .sort((a, b) => {
      if (filters.sortBy === "price_asc") return a.priceCredits - b.priceCredits;
      if (filters.sortBy === "price_desc") return b.priceCredits - a.priceCredits;
      if (filters.sortBy === "popular") return b.soldCount - a.soldCount;
      return 0;
    });

  if (loading && items.length === 0) {
    return (
      <div className={`space-y-4 ${className}`}>
        {[...Array(4)].map((_, i) => (
          <MarketplaceItemSkeleton key={i} />
        ))}
      </div>
    );
  }

  return (
    <div className={className}>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-primary">{t("title")}</h2>
          <p className="text-sm text-primary/60 mt-1">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowFilters(!showFilters)}
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-primary/70 hover:text-primary bg-primary/5 rounded-xl transition-colors"
          >
            <Filter size={16} />
            {t("filters")}
          </button>
          {user && (
            <button
              onClick={() => router.push("/marketplace/creators")}
              className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-gradient-to-r from-emerald-500 to-teal-600 rounded-xl hover:opacity-90 transition-all"
            >
              <Plus size={16} />
              {t("createItem")}
            </button>
          )}
        </div>
      </div>

      {/* Filters Panel */}
      {showFilters && (
        <div className="mb-6 p-4 rounded-2xl bg-white border border-primary/10 shadow-sm">
          <div className="flex flex-wrap gap-4 mb-4">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-primary/70 mb-1">{t("search")}</label>
              <input
                type="text"
                value={filters.search}
                onChange={(e) => handleFilterChange("search", e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="w-full px-3 py-2 text-sm border border-primary/20 rounded-xl focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div className="min-w-[150px]">
              <label className="block text-xs font-medium text-primary/70 mb-1">{t("categoryLabel")}</label>
              <select
                value={filters.category}
                onChange={(e) => handleFilterChange("category", e.target.value)}
                className="w-full px-3 py-2 text-sm border border-primary/20 rounded-xl focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary bg-white"
              >
                <option value="">{t("allCategories")}</option>
                <option value="gifts">{t("category.gifts")}</option>
                <option value="stickers">{t("category.stickers")}</option>
                <option value="themes">{t("category.themes")}</option>
                <option value="badges">{t("category.badges")}</option>
                <option value="profile_frames">{t("category.profileFrames")}</option>
                <option value="chat_effects">{t("category.chatEffects")}</option>
                <option value="subscriptions">{t("category.subscriptions")}</option>
              </select>
            </div>
            <div className="min-w-[150px]">
              <label className="block text-xs font-medium text-primary/70 mb-1">{t("rarityLabel")}</label>
              <select
                value={filters.rarity}
                onChange={(e) => handleFilterChange("rarity", e.target.value)}
                className="w-full px-3 py-2 text-sm border border-primary/20 rounded-xl focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary bg-white"
              >
                <option value="">{t("allRarities")}</option>
                <option value="common">{t("rarity.common")}</option>
                <option value="uncommon">{t("rarity.uncommon")}</option>
                <option value="rare">{t("rarity.rare")}</option>
                <option value="epic">{t("rarity.epic")}</option>
                <option value="legendary">{t("rarity.legendary")}</option>
                <option value="mythic">{t("rarity.mythic")}</option>
              </select>
            </div>
            <div className="min-w-[150px]">
              <label className="block text-xs font-medium text-primary/70 mb-1">{t("sortBy")}</label>
              <select
                value={filters.sortBy}
                onChange={(e) => handleFilterChange("sortBy", e.target.value)}
                className="w-full px-3 py-2 text-sm border border-primary/20 rounded-xl focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary bg-white"
              >
                <option value="newest">{t("sort.newest")}</option>
                <option value="popular">{t("sort.popular")}</option>
                <option value="price_asc">{t("sort.priceAsc")}</option>
                <option value="price_desc">{t("sort.priceDesc")}</option>
              </select>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              onClick={clearFilters}
              className="px-4 py-2 text-sm font-medium text-primary/60 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors"
            >
              {t("clearFilters")}
            </button>
            <button
              onClick={() => setShowFilters(false)}
              className="px-4 py-2 text-sm font-medium text-white bg-primary hover:bg-primary/90 rounded-xl transition-colors"
            >
              {t("applyFilters")}
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div className={`mb-5 rounded-xl border px-4 py-3 text-sm font-medium flex items-center justify-between ${notice.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="ml-3 text-xs underline opacity-75 hover:opacity-100">Dismiss</button>
        </div>
      )}

      {/* Items Grid */}
      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
          <button onClick={() => fetchItems(true)} className="ml-2 underline">{t("retry")}</button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {visibleItems.map((item) => (
          <MarketplaceItemCard
            key={item.id}
            item={item}
            onClick={() => {
              onItemClick?.(item);
              setSelectedItem(item);
            }}
            onPurchase={(qty) => handlePurchase(item, qty)}
            isPurchasing={purchasing === item.id}
          />
        ))}
      </div>

      {visibleItems.length === 0 && !loading && !error && (
        <div className="text-center py-12">
          <ShoppingBag size={48} className="mx-auto text-primary/30 mb-4" />
          <h3 className="text-lg font-semibold text-primary mb-2">{t("noItemsFound")}</h3>
          <p className="text-primary/60">{t("noItemsFoundDesc")}</p>
          <button onClick={clearFilters} className="mt-4 text-primary hover:underline text-sm font-medium">
            {t("clearFilters")}
          </button>
        </div>
      )}

      {hasMore && (
        <div className="text-center mt-6">
          <button
            onClick={loadMore}
            disabled={loading}
            className="px-6 py-3 text-sm font-semibold text-primary hover:bg-primary/5 rounded-xl transition-colors disabled:opacity-50 flex items-center justify-center gap-2 mx-auto"
          >
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                {t("loadingMore")}
              </>
            ) : (
              <>
                {t("loadMore")}
                <ChevronRight size={16} />
              </>
            )}
          </button>
        </div>
      )}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setSelectedItem(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-primary/60">{selectedItem.category}</p>
                <h3 className="text-xl font-bold text-primary mt-0.5">{selectedItem.name}</h3>
              </div>
              <button onClick={() => setSelectedItem(null)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
                <X size={18} />
              </button>
            </div>
            <p className="text-sm leading-relaxed text-primary/75">{selectedItem.description || "No description provided."}</p>
            <div className="flex items-center justify-between border-t border-gray-100 pt-4">
              <div className="text-lg font-bold text-primary">
                {selectedItem.priceLabel ? selectedItem.priceLabel : `${selectedItem.priceCredits} ${t("credits")}`}
              </div>
              <button
                onClick={() => handlePurchase(selectedItem, 1)}
                disabled={purchasing === selectedItem.id}
                className="btn-primary"
              >
                {purchasing === selectedItem.id ? <Loader2 size={15} className="animate-spin" /> : <ShoppingCart size={15} />}
                {t("buy")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MarketplaceItemCard({
  item,
  onClick,
  onPurchase,
  isPurchasing,
}: {
  item: MarketplaceItem;
  onClick?: () => void;
  onPurchase: (qty: number) => void;
  isPurchasing: boolean;
}) {
  const t = useTranslations("marketplace");
  const RarityIcon = RARITY_ICONS[item.rarity] || Star;
  const rarityClass = RARITY_COLORS[item.rarity] || RARITY_COLORS.common;

  return (
    <article
      className="group relative p-4 rounded-2xl bg-white border border-primary/10 shadow-sm hover:shadow-lg transition-all duration-300 cursor-pointer"
      onClick={onClick}
    >
      <div className="relative aspect-square rounded-xl overflow-hidden bg-primary/5 mb-3">
        {item.images[0] ? (
          <Image
            src={item.images[0]}
            alt={item.name}
            fill
            unoptimized
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <RarityIcon size={32} className="text-primary/30" />
          </div>
        )}
        
        {/* Rarity Badge */}
        <div className="absolute top-2 left-2">
          <span className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-full border ${rarityClass}`}>
            {t(`rarity.${item.rarity}`)}
          </span>
        </div>

        {/* Limited Badge */}
        {item.isLimited && item.limitedQuantity && (
          <div className="absolute top-2 right-2">
            <span className="px-2 py-0.5 text-[10px] font-bold bg-rose-500 text-white rounded-full">
              {t("limited", { remaining: item.limitedQuantity - item.soldCount })}
            </span>
          </div>
        )}

        {/* Sold Count */}
        {item.soldCount > 0 && (
          <div className="absolute bottom-2 left-2 right-2 flex justify-between px-2 py-1 bg-black/50 backdrop-blur-sm rounded-b-xl opacity-0 group-hover:opacity-100 transition-opacity">
            <span className="text-xs text-white/90 flex items-center gap-1">
              <ShoppingCart size={10} />
              {item.soldCount} {t("sold")}
            </span>
            {item.maxPerUser && (
              <span className="text-xs text-white/70">
                {t("maxPerUser", { max: item.maxPerUser })}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="font-semibold text-primary line-clamp-1">{item.name}</h3>
        <p className="text-sm text-primary/60 line-clamp-2">{item.description}</p>

        <div className="flex flex-wrap gap-1">
          {item.tags.slice(0, 3).map((tag, i) => (
            <span key={i} className="px-1.5 py-0.5 text-[10px] bg-primary/10 text-primary/70 rounded-full">
              {tag}
            </span>
          ))}
          {item.tags.length > 3 && (
            <span className="px-1.5 py-0.5 text-[10px] bg-primary/10 text-primary/50 rounded-full">
              +{item.tags.length - 3}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-primary/5">
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold text-primary">
              {item.priceLabel ?? item.priceCredits}
            </span>
            {!item.priceLabel && <span className="text-xs text-primary/50">{t("credits")}</span>}
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onPurchase(1);
            }}
            disabled={isPurchasing}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-90 rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            {isPurchasing ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <>
                <ShoppingCart size={12} />
                {t("buy")}
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
}

function MarketplaceItemSkeleton() {
  return (
    <article className="p-4 rounded-2xl bg-white border border-primary/10 animate-pulse">
      <div className="aspect-square rounded-xl bg-primary/10 mb-3" />
      <div className="space-y-2">
        <div className="h-4 w-3/4 bg-primary/10 rounded" />
        <div className="h-3 w-1/2 bg-primary/10 rounded" />
        <div className="h-3 w-1/4 bg-primary/10 rounded" />
        <div className="flex items-center justify-between pt-2 border-t border-primary/5">
          <div className="h-5 w-16 bg-primary/10 rounded" />
          <div className="h-8 w-20 bg-primary/10 rounded" />
        </div>
      </div>
    </article>
  );
}
