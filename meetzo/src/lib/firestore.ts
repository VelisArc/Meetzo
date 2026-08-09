import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  increment,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase";
import type { UserProfile } from "@/types/profile";
import type { Match, Like, ChatMessage, SwipeAction } from "@/types";

const COLLECTIONS = {
  profiles: "profiles",
  matches: "matches",
  likes: "likes",
  messages: "messages",
  swipes: "swipes",
} as const;

export async function createProfile(profile: UserProfile): Promise<void> {
  if (!db) throw new Error("Firebase not configured");
  const ref = doc(db, COLLECTIONS.profiles, profile.uid);
  await setDoc(ref, { ...profile, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
}

export async function getProfile(uid: string): Promise<UserProfile | null> {
  if (!db) return null;
  const ref = doc(db, COLLECTIONS.profiles, uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return snap.data() as UserProfile;
}

export async function updateProfile(uid: string, updates: Partial<UserProfile>): Promise<void> {
  if (!db) throw new Error("Firebase not configured");
  const ref = doc(db, COLLECTIONS.profiles, uid);
  await updateDoc(ref, { ...updates, updatedAt: serverTimestamp() });
}

export function subscribeToProfile(uid: string, callback: (profile: UserProfile | null) => void): Unsubscribe {
  if (!db) return () => {};
  const ref = doc(db, COLLECTIONS.profiles, uid);
  return onSnapshot(ref, (snap) => {
    callback(snap.exists() ? (snap.data() as UserProfile) : null);
  });
}

export async function discoverProfiles(currentUid: string, filters: { gender?: string; minAge?: number; maxAge?: number; maxDistance?: number }, limitCount: number = 20): Promise<UserProfile[]> {
  if (!db) return [];

  const swipedSnap = await getDocs(query(collection(db, COLLECTIONS.swipes), where("swiperUid", "==", currentUid)));
  const swipedIds = new Set(swipedSnap.docs.map((d) => d.data().targetUid));
  swipedIds.add(currentUid);

  let q = query(collection(db, COLLECTIONS.profiles), where("moderationStatus", "==", "clear"), limit(limitCount * 3));
  const snap = await getDocs(q);

  const profiles: UserProfile[] = [];
  snap.forEach((doc) => {
    if (profiles.length >= limitCount) return;
    if (swipedIds.has(doc.id)) return;
    const p = doc.data() as UserProfile;
    if (p.photos.length === 0 || !p.age) return;
    if (filters.gender && filters.gender !== "everyone") {
      const genderMap: Record<string, string> = { woman: "woman", man: "man" };
      if (p.gender !== genderMap[filters.gender]) return;
    }
    if (filters.minAge && p.age < filters.minAge) return;
    if (filters.maxAge && p.age > filters.maxAge) return;
    profiles.push(p);
  });

  return profiles.slice(0, limitCount);
}

export async function recordSwipe(swipe: SwipeAction): Promise<void> {
  if (!db) throw new Error("Firebase not configured");
  const swipeRef = doc(db, COLLECTIONS.swipes, `${swiperId}_${swipe.targetUid}`);
  await setDoc(swipeRef, { ...swipe, createdAt: serverTimestamp() });

  if (swipe.action === "like" || swipe.action === "super_like") {
    const likeRef = doc(db, COLLECTIONS.likes, `${swipe.swiperUid}_${swipe.targetUid}`);
    await setDoc(likeRef, {
      fromUid: swipe.swiperUid,
      toUid: swipe.targetUid,
      createdAt: serverTimestamp(),
      isSuperLike: swipe.action === "super_like",
    });

    const reciprocalRef = doc(db, COLLECTIONS.likes, `${swipe.targetUid}_${swipe.swiperUid}`);
    const reciprocal = await getDoc(reciprocalRef);
    if (reciprocal.exists()) {
      const matchId = [swipe.swiperUid, swipe.targetUid].sort().join("_");
      const matchRef = doc(db, COLLECTIONS.matches, matchId);
      await setDoc(matchRef, {
        id: matchId,
        users: [swipe.swiperUid, swipe.targetUid].sort(),
        createdAt: serverTimestamp(),
        lastMessageAt: null,
        lastMessage: null,
        unreadBy: [swipe.swiperUid, swipe.targetUid],
      });
    }
  }

  if (swipe.action === "like" || swipe.action === "super_like") {
    await updateDoc(doc(db, COLLECTIONS.profiles, swipe.swiperUid), {
      likesRemaining: increment(-1),
      updatedAt: serverTimestamp(),
    });
  }
}

export async function getMatch(user1: string, user2: string): Promise<Match | null> {
  if (!db) return null;
  const matchId = [user1, user2].sort().join("_");
  const snap = await getDoc(doc(db, COLLECTIONS.matches, matchId));
  return snap.exists() ? (snap.data() as Match) : null;
}

export function subscribeToMatches(uid: string, callback: (matches: Match[]) => void): Unsubscribe {
  if (!db) return () => {};
  const q = query(
    collection(db, COLLECTIONS.matches),
    where("users", "array-contains", uid),
    orderBy("lastMessageAt", "desc")
  );
  return onSnapshot(q, (snap) => {
    const matches: Match[] = [];
    snap.forEach((doc) => matches.push(doc.data() as Match));
    callback(matches);
  });
}

export async function getMessages(matchId: string, limitCount: number = 100): Promise<ChatMessage[]> {
  if (!db) return [];
  const q = query(
    collection(db, COLLECTIONS.messages),
    where("matchId", "==", matchId),
    orderBy("timestamp", "asc"),
    limit(limitCount)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as ChatMessage);
}

export function subscribeToMessages(matchId: string, callback: (messages: ChatMessage[]) => void): Unsubscribe {
  if (!db) return () => {};
  const q = query(
    collection(db, COLLECTIONS.messages),
    where("matchId", "==", matchId),
    orderBy("timestamp", "asc"),
    limit(200)
  );
  return onSnapshot(q, (snap) => {
    const messages: ChatMessage[] = [];
    snap.forEach((d) => messages.push(d.data() as ChatMessage));
    callback(messages);
  });
}

export async function saveMessage(message: ChatMessage): Promise<void> {
  if (!db) throw new Error("Firebase not configured");
  const ref = doc(db, COLLECTIONS.messages, message.id);
  await setDoc(ref, { ...message, timestamp: serverTimestamp() });

  const matchId = message.matchId;
  const matchRef = doc(db, COLLECTIONS.matches, matchId);
  await updateDoc(matchRef, {
    lastMessageAt: serverTimestamp(),
    lastMessage: "[Encrypted Message]",
  });
}

export async function markMessagesRead(matchId: string, uid: string): Promise<void> {
  if (!db) return;
  const matchRef = doc(db, COLLECTIONS.matches, matchId);
  const matchSnap = await getDoc(matchRef);
  if (!matchSnap.exists()) return;
  const match = matchSnap.data() as Match;
  await updateDoc(matchRef, {
    unreadBy: match.unreadBy.filter((id) => id !== uid),
  });
}

export async function getWhoLikedMe(uid: string): Promise<Like[]> {
  if (!db) return [];
  const q = query(collection(db, COLLECTIONS.likes), where("toUid", "==", uid), orderBy("createdAt", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as Like);
}

export async function resetDailyLikes(uid: string): Promise<void> {
  if (!db) return;
  await updateDoc(doc(db, COLLECTIONS.profiles, uid), {
    likesRemaining: 10,
    dailyLikesReset: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });
}

const swiperId = "";
