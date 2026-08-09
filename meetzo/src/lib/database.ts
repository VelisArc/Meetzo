import { supabase } from "./supabase";
import type { UserProfile, ProfileGender, LookingFor } from "@/types/profile";
import type { Match, Like, ChatMessage, SwipeAction } from "@/types";

export async function createProfile(profile: UserProfile): Promise<void> {
  const { error } = await supabase.from("profiles").insert({
    ...profile,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function getProfile(uid: string): Promise<UserProfile | null> {
  const { data, error } = await supabase.from("profiles").select("*").eq("uid", uid).single();
  if (error && error.code !== "PGRST116") throw error;
  return data as UserProfile | null;
}

export async function updateProfile(uid: string, updates: Partial<UserProfile>): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("uid", uid);
  if (error) throw error;
}

export function subscribeToProfile(uid: string, callback: (profile: UserProfile | null) => void) {
  const channel = supabase
    .channel(`profile-${uid}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "profiles", filter: `uid=eq.${uid}` }, (payload) => {
      callback(payload.new as UserProfile);
    })
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

export async function discoverProfiles(currentUid: string, filters: { gender?: string; minAge?: number; maxAge?: number }, limitCount: number = 20): Promise<UserProfile[]> {
  const { data: swipes } = await supabase.from("swipes").select("target_uid").eq("swiper_uid", currentUid);
  const swipedIds = new Set((swipes || []).map((s: any) => s.target_uid));
  swipedIds.add(currentUid);

  let query = supabase
    .from("profiles")
    .select("*")
    .eq("moderation_status", "clear")
    .not("photos", "is", null)
    .not("age", "is", null)
    .limit(limitCount * 3);

  if (filters.gender && filters.gender !== "everyone") {
    const genderMap: Record<string, string> = { woman: "woman", man: "man" };
    query = query.eq("gender", genderMap[filters.gender]);
  }
  if (filters.minAge) query = query.gte("age", filters.minAge);
  if (filters.maxAge) query = query.lte("age", filters.maxAge);

  const { data, error } = await query;
  if (error) throw error;

  const profiles = (data || [])
    .filter((p: any) => !swipedIds.has(p.uid) && p.photos?.length > 0)
    .slice(0, limitCount);

  return profiles as UserProfile[];
}

export async function recordSwipe(swipe: SwipeAction): Promise<boolean> {
  const { error: swipeError } = await supabase.from("swipes").insert({
    swiper_uid: swipe.swiperUid,
    target_uid: swipe.targetUid,
    action: swipe.action,
    created_at: swipe.createdAt,
  });
  if (swipeError) throw swipeError;

  if (swipe.action === "like" || swipe.action === "super_like") {
    const { error: likeError } = await supabase.from("likes").insert({
      from_uid: swipe.swiperUid,
      to_uid: swipe.targetUid,
      is_super_like: swipe.action === "super_like",
      created_at: new Date().toISOString(),
    });
    if (likeError) throw likeError;

    const { data: reciprocal } = await supabase
      .from("likes")
      .select("*")
      .eq("from_uid", swipe.targetUid)
      .eq("to_uid", swipe.swiperUid)
      .single();

    if (reciprocal) {
      const [u1, u2] = [swipe.swiperUid, swipe.targetUid].sort();
      const matchId = `${u1}_${u2}`;
      const { error: matchError } = await supabase.from("matches").insert({
        id: matchId,
        users: [u1, u2],
        created_at: new Date().toISOString(),
        last_message_at: null,
        last_message: null,
        unread_by: [u1, u2],
      });
      if (matchError && matchError.code !== "23505") throw matchError;

      await supabase.from("profiles").update({ likes_remaining: 99999 }).eq("uid", swipe.swiperUid);
      return true;
    }
  }

  await supabase.rpc("decrement_likes", { user_uid: swipe.swiperUid });
  return false;
}

function mapMatch(row: any): Match {
  return {
    id: row.id,
    users: row.users,
    createdAt: row.created_at,
    lastMessageAt: row.last_message_at,
    lastMessage: row.last_message,
    unreadBy: row.unread_by || [],
  };
}

export async function getMatches(uid: string): Promise<Match[]> {
  const { data, error } = await supabase
    .from("matches")
    .select("*")
    .contains("users", [uid])
    .order("last_message_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return (data || []).map(mapMatch);
}

export function subscribeToMatches(uid: string, callback: (matches: Match[]) => void) {
  const channel = supabase
    .channel(`matches-${uid}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `users=cs.{${uid}}` }, async () => {
      const { data } = await supabase.from("matches").select("*").contains("users", [uid]).order("last_message_at", { ascending: false, nullsFirst: false });
      callback((data || []).map(mapMatch));
    })
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

export async function getMessages(matchId: string, limitCount: number = 100): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("match_id", matchId)
    .order("timestamp", { ascending: true })
    .limit(limitCount);
  if (error) throw error;
  return (data || []) as ChatMessage[];
}

export function subscribeToMessages(matchId: string, callback: (messages: ChatMessage[]) => void) {
  const channel = supabase
    .channel(`messages-${matchId}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `match_id=eq.${matchId}` }, async () => {
      const { data } = await supabase.from("messages").select("*").eq("match_id", matchId).order("timestamp", { ascending: true }).limit(200);
      callback((data || []) as ChatMessage[]);
    })
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

export async function saveMessage(message: ChatMessage): Promise<void> {
  const { error } = await supabase.from("messages").insert({
    id: message.id,
    match_id: message.matchId,
    sender_uid: message.senderUid,
    encrypted_content: message.encryptedContent,
    encrypted_key: message.encryptedKey,
    iv: message.iv,
    timestamp: message.timestamp,
    read: false,
  });
  if (error) throw error;

  await supabase
    .from("matches")
    .update({ last_message_at: new Date().toISOString(), last_message: "[Encrypted Message]" })
    .eq("id", message.matchId);
}

export async function markMessagesRead(matchId: string, uid: string): Promise<void> {
  const { data: match } = await supabase.from("matches").select("unread_by").eq("id", matchId).single();
  if (match) {
    await supabase
      .from("matches")
      .update({ unread_by: (match as any).unread_by.filter((id: string) => id !== uid) })
      .eq("id", matchId);
  }
}

export async function getWhoLikedMe(uid: string): Promise<Like[]> {
  const { data, error } = await supabase
    .from("likes")
    .select("*")
    .eq("to_uid", uid)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []) as Like[];
}

export async function resetDailyLikes(uid: string): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update({ likes_remaining: 10, daily_likes_reset: new Date().toISOString() })
    .eq("uid", uid);
  if (error) throw error;
}
