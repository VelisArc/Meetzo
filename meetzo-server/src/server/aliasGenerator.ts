/**
 * AI-Powered Alias and Business Name Generator
 * 
 * Generates creative and meaningful names for profiles, businesses, and identities.
 */

import crypto from "node:crypto";
import { Hono, type Context } from "hono";
import { getDB, json, err, type AppVariables } from "./env.js";
import { escapeLike, nowIso, parseJsonArray } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface NameIdea {
  id: string;
  name: string;
  category: string;
  vibe: string;
  availabilityCheck?: string;
  usage?: string;
}

// Word banks for name generation
const ADJECTIVES = [
  "authentic", "bold", "brave", "calm", "clever", "creative", "curious", "deep",
  "dynamic", "elegant", "empathetic", "energetic", "fresh", "gentle", "global",
  "graceful", "honest", "innovative", "jovial", "kind", "luminous", "mindful",
  "noble", "optimistic", "peaceful", "practical", "quick", "radiant", "realistic",
  "redundant", "serene", "sharp", "silent", "smart", "smooth", "sparkling",
  "steady", "stunning", "subtle", "sunny", "swift", "tender", "truly", "unique",
  "vivid", "warm", "wise", "witty", "worldly", "zesty"
];

const NOUNS = [
  "adventure", "apollo", "aurora", "beyond", "brave", "canvas", "cascade", "cathedral",
  "coast", "comet", "compass", "conductor", "core", "courage", "crimson", "dawn",
  "dream", "echo", "eclipse", "elder", "ember", "endless", "evergreen", "evolution",
  "excellence", "explorer", "falcon", "firefly", "firstlight", "flow", "forest",
  "freedom", "galaxy", "gem", "glory", "golden", "grace", "horizon", "idyllic",
  "ignite", "imaginary", "infinite", "innocent", "insight", "integrity", "intense",
  "journey", "jewel", "kinetic", "lighthouse", "lively", "luminary", "magical",
  "majestic", "marvel", "metropolitan", "mind", "miracle", "moment", "monument",
  "mountain", "mystic", "nebula", "newbeginnings", "ocean", "odyssey", "oracle",
  "origin", "pacific", "panda", "paradox", "peak", "pinnacle", "pioneer", "purity",
  "quantum", "quill", "radiance", "rainbow", "revelation", "river", "roar", "sapphire",
  "sanctuary", "seed", "seismic", "serendipity", "shadow", "signature", "silence",
  "silver", "sincere", "skybound", "soma", "soulfire", "spark", "spectrum", "spiral",
  "stellar", "stillness", "summit", "sunrise", "sustenance", "symphony", "temple",
  "thrive", "timeless", "titanium", "tower", "trail", "treasure", "twilight", "unbound",
  "unity", "urban", "vanguard", "velocity", "venice", "verdant", "victory", "vision",
  "voltage", "wander", "wisdom", "wonder", "zenith", "zen"
];

const BUSINESS_STARTING_WORDS = [
  "Global", "Prime", "Next", "Smart", "Blue", "Green", "Red", "White", "Black",
  "Silver", "Golden", "Urban", "Tech", "Digital", "Web", "Code", "Data", "Cloud",
  "Media", "Studio", "Creative", "Design", "Brand", "Mark", "Market", "Trade",
  "Finance", "Capital", "Invest", "Equity", "Asset", "Value", "Vision", "Future",
  "Innovate", "Advance", "Progress", "Evolve", "Transform", "Dynamic", "Power",
  "Swift", "Rapid", "Quick", "Fast", "Speed", "Flash", "Bright", "Light", "Clear"
];

const BUSINESS_ENDING_WORDS = [
  "Solutions", "Services", "Systems", "Tech", "Labs", "Works", "Group", "Co",
  "Corp", "Inc", "LLC", "Ventures", "Partners", "Collective", "Studio", "Design",
  "Digital", "Online", "Web", "Apps", "Soft", "Tech", "Interactive", "Media",
  "Brand", "Marketing", "Analytics", "Consulting", " Advisors", "Experts", "Hub",
  "Network", "Space", "Factory", "Works", "Forge", "House", "Shop", "Den",
  "Zone", "Park", "Grove", "Garden", "Well", "Spring", "Source", "Wellspring"
];

const BUSINESS_ADJECTIVE_COMBINATIONS = [
  ["Premium", "Choice", "Select"],
  ["Elite", "Exclusive", "Prime"],
  ["Smart", "Bright", "Clever"],
  ["Rapid", "Swift", "Fast"],
  ["Green", "Eco", "Sustainable"],
  ["Native", "Local", "Homegrown"],
  ["Urban", "City", "Metro"],
  ["Future", "Next", "Innovate"],
];

/**
 * Generate a unique ID for each name idea
 */
function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Generate creative profile names/aliases
 */
export async function generateProfileAlias(
  uid: string,
  style: "romantic" | "professional" | "creative" | "mysterious" | "minimalist" = "creative"
): Promise<NameIdea> {
  let words: string[] = [];

  switch (style) {
    case "romantic":
      words = [ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)], 
               NOUNS[Math.floor(Math.random() * NOUNS.length)]];
      break;
    case "professional":
      words = [ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)], 
               BUSINESS_ENDING_WORDS.slice(-5).includes(NOUNS[Math.floor(Math.random() * NOUNS.length)]) 
                 ? NOUNS[Math.floor(Math.random() * NOUNS.length)] 
                 : BUSINESS_ENDING_WORDS[Math.floor(Math.random() * BUSINESS_ENDING_WORDS.length)]];
      break;
    case "creative":
      words = [ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)],
               BUSINESS_ADJECTIVE_COMBINATIONS[Math.floor(Math.random() * BUSINESS_ADJECTIVE_COMBINATIONS.length)][0],
               BUSINESS_ENDING_WORDS[Math.floor(Math.random() * BUSINESS_ENDING_WORDS.length)]];
      break;
    case "mysterious":
      words = [ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)],
               NOUNS[Math.floor(Math.random() * NOUNS.length)]];
      break;
    case "minimalist":
      words = [NOUNS[Math.floor(Math.random() * NOUNS.length)]];
      break;
    default:
      words = [ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)],
               NOUNS[Math.floor(Math.random() * NOUNS.length)]];
  }

  const name = words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  
  return {
    id: generateId("alias"),
    name,
    category: "profile_alias",
    vibe: style,
  };
}

/**
 * Generate business name ideas
 */
export async function generateBusinessNameIdeas(
  uid: string,
  industry?: string,
  count: number = 10,
  style: "modern" | "classic" | "tech" | "luxury" | "eco" | "professional" = "professional"
): Promise<NameIdea[]> {
  const ideas: NameIdea[] = [];
  const used = new Set<string>();

  const getStyleWords = (): { adj: string[]; end: string[] } => {
    switch (style) {
      case "modern":
        return { 
          adj: ["Smart", "Next", "Digital", "Web", "Cloud", "Tech", "AI", "Data", "Future"],
          end: ["Solutions", "Hub", "Studio", "Lab", "Works", "Spaces", "App", "Soft"]
        };
      case "classic":
        return {
          adj: ["Grand", "Royal", "Estate", "House", "Old", "Heritage", "Traditional"],
          end: ["Holdings", "Enterprises", "Associates", "Corporation", "Collective", "Guild"]
        };
      case "tech":
        return {
          adj: ["Quantum", "Nexus", "Cyber", "Byte", "Circuit", "Pixel", "Spark"],
          end: ["Tech", "Labs", "Systems", "Dynamics", "Innovations", "Digital"]
        };
      case "luxury":
        return {
          adj: ["Elite", "Premium", "Luxury", "Exclusive", "VIP", "Prestige", "Opulent"],
          end: ["Collections", "Group", "Brand", "Empire", "Mansion", "Resort"]
        };
      case "eco":
        return {
          adj: ["Green", "Eco", "Sustainable", "Natural", "Organic", "Renewable"],
          end: ["Eco", "Sustainability", "Organics", "Nature", "Earth", "Grove"]
        };
      case "professional":
      default:
        return {
          adj: BUSINESS_ADJECTIVE_COMBINATIONS.flat(),
          end: BUSINESS_ENDING_WORDS
        };
    }
  };

  const { adj, end } = getStyleWords();

  while (ideas.length < count) {
    const startingWord = BUSINESS_STARTING_WORDS[Math.floor(Math.random() * BUSINESS_STARTING_WORDS.length)];
    const chosenAdj = adj[Math.floor(Math.random() * adj.length)];
    const chosenEnd = end[Math.floor(Math.random() * end.length)];
    
    const name = style === "classic" 
      ? `${startingWord} ${chosenEnd}`
      : `${chosenAdj} ${chosenEnd}`;

    if (!used.has(name)) {
      used.add(name);
      ideas.push({
        id: generateId("biz"),
        name,
        category: "business_name",
        vibe: style,
      });
    }
  }

  return ideas;
}

/**
 * Check username availability (simulated)
 */
export async function checkUsernameAvailability(username: string): Promise<{
  available: boolean;
  suggestions?: string[];
}> {
  if (!username || username.length < 3 || username.length > 32) {
    return { available: false };
  }

  const db = getDB();
  const escaped = escapeLike(username.trim());
  const existing = await db.prepare(
    "SELECT uid FROM profiles WHERE lower(full_name) = lower(?) OR lower(email) LIKE lower(?) ESCAPE '\\' LIMIT 1"
  ).bind(username.trim(), `${escaped}@%`).first<{ uid: string }>();

  if (existing) {
    // Generate suggestions
    const suggestions = await generateProfileAlias("", "creative").then(r => [
      `${username}${Math.floor(Math.random() * 100)}`,
      `${username.toLowerCase()}_${Math.floor(Math.random() * 100)}`,
      r.name.replace(/ /g, ""),
      `${r.name.replace(/ /g, "")}_${Math.floor(Math.random() * 50)}`,
    ]);
    return { available: false, suggestions };
  }

  return { available: true };
}

/**
 * Generate conversation starters based on match analysis
 */
export interface ConversationStarter {
  id: string;
  suggestion: string;
  confidence: number;
  type: "question" | "compliment" | "icebreaker" | "topic";
}

export async function generateConversationStarters(
  uid: string,
  matchId: string,
  count: number = 3
): Promise<ConversationStarter[]> {
  const db = getDB();

  // Get match partners' profiles
  const match = await db.prepare(`
    SELECT users FROM matches WHERE id = ?
  `).bind(matchId).first<{ users: string }>();

  if (!match) return [];

  const userNames = parseJsonArray(match.users);
  if (!userNames.includes(uid)) return [];
  const partnerUid = userNames.find(u => u !== uid);
  if (!partnerUid) return [];

  const partner = await db.prepare(
    "SELECT full_name, bio, interests FROM profiles WHERE uid = ?"
  ).bind(partnerUid).first<{ 
    full_name: string | null; 
    bio: string | null; 
    interests: string | null 
  }>();

  const starters: ConversationStarter[] = [];
  const partnerName = partner?.full_name?.split(" ")[0] || "they";

  // Generate personalized starters
  if (partner?.bio && partner.bio.length > 20) {
    starters.push({
      id: generateId("starter"),
      suggestion: `Ask ${partnerName} about their bio - I noticed you mentioned something interesting!`,
      confidence: 0.85,
      type: "compliment",
    });
  }

  const interests = parseJsonArray(partner?.interests);
  if (interests.length > 0) {
    const interest = interests[Math.floor(Math.random() * interests.length)];
    starters.push({
      id: generateId("starter"),
      suggestion: `Ask ${partnerName} what they'd recommend about "${interest}" - a shared interest!`,
      confidence: 0.9,
      type: "question",
    });
  }

  // Generic starters if we don't have enough
  const genericQuestions = [
    "What's something you're passionate about?",
    "What's the best advice you've ever received?",
    "If you could travel anywhere right now, where would it be?",
    "What's something unique about your hometown?",
    "What's a hobby you'd love to try?",
  ];

  while (starters.length < count && starters.length < genericQuestions.length) {
    const question = genericQuestions[starters.length];
    starters.push({
      id: generateId("starter"),
      suggestion: question,
      confidence: 0.7,
      type: "question",
    });
  }

  return starters.slice(0, count);
}

// ---------------------------------------------------------------------------
// API Handlers
// ---------------------------------------------------------------------------

export async function handleGenerateAlias(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const style = c.req.query("style") as "romantic" | "professional" | "creative" | "mysterious" | "minimalist" || "creative";

  try {
    const idea = await generateProfileAlias(auth.uid, style);
    return json({ alias: idea }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to generate alias:", error);
    return err("Failed to generate alias", 500, c.req.header("origin"));
  }
}

export async function handleGenerateBusinessIdeas(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const industry = c.req.query("industry")?.trim();
  const rawCount = Number(c.req.query("count") || 10);
  const count = Number.isFinite(rawCount) ? Math.max(1, Math.min(20, Math.trunc(rawCount))) : 10;
  const style = c.req.query("style") as "modern" | "classic" | "tech" | "luxury" | "eco" | "professional" || "professional";

  try {
    const ideas = await generateBusinessNameIdeas(auth.uid, industry, count, style);
    return json({ ideas, industry, style }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to generate business ideas:", error);
    return err("Failed to generate business ideas", 500, c.req.header("origin"));
  }
}

export async function handleGenerateConversationStarters(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const matchId = c.req.query("matchId")?.trim();
  if (!matchId) return err("matchId is required", 400, c.req.header("origin"));

  const rawCount = Number(c.req.query("count") || 3);
  const count = Number.isFinite(rawCount) ? Math.max(1, Math.min(10, Math.trunc(rawCount))) : 3;

  try {
    const starters = await generateConversationStarters(auth.uid, matchId, count);
    return json({ starters }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to generate conversation starters:", error);
    return err("Failed to generate conversation starters", 500, c.req.header("origin"));
  }
}

export async function handleCheckUsername(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const username = c.req.query("username")?.trim();
  if (!username) return err("username is required", 400, c.req.header("origin"));

  try {
    const result = await checkUsernameAvailability(username);
    return json(result, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to check username:", error);
    return err("Failed to check username", 500, c.req.header("origin"));
  }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerAliasRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // `/api/me/business-name-ideas` is owned by mobileEcosystem.ts (mounted earlier).
  app.get("/api/me/generate-alias", handleGenerateAlias);
  app.get("/api/me/conversation-starters", handleGenerateConversationStarters);
  app.get("/api/me/username-available", handleCheckUsername);
}