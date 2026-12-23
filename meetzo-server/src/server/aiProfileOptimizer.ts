import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";
import { randomUUID } from "node:crypto";

// AI Profile Optimizer - Analyzes profiles and suggests improvements for better matches
export interface ProfileAnalysis {
  uid: string;
  overallScore: number; // 0-100
  completeness: number; // 0-100
  qualityScore: number; // 0-100
  attractivenessScore: number; // 0-100
  trustScore: number; // 0-100
  categories: ProfileCategoryAnalysis[];
  recommendations: ProfileRecommendation[];
  strengths: string[];
  weaknesses: string[];
  analyzedAt: string;
}

export interface ProfileCategoryAnalysis {
  category: 'photos' | 'bio' | 'interests' | 'preferences' | 'prompts' | 'verification' | 'details';
  score: number; // 0-100
  weight: number; // importance weight
  status: 'excellent' | 'good' | 'needs_improvement' | 'critical';
  details: string[];
  recommendations: string[];
}

export interface ProfileRecommendation {
  id: string;
  category: ProfileCategoryAnalysis['category'];
  priority: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  description: string;
  actionableSteps: string[];
  estimatedImpact: number; // 0-100
  effort: 'easy' | 'moderate' | 'hard';
  createdAt: string;
}

export interface ProfileComparison {
  uid: string;
  comparedTo: 'top_matches' | 'average' | 'premium_users';
  percentile: number; // 0-100
  betterThan: string[];
  worseThan: string[];
  similarTo: string[];
  generatedAt: string;
}

// Analyze a user's profile completeness and quality
export async function analyzeProfile(uid: string): Promise<ProfileAnalysis | null> {
  const db = getDB();

  const profile = await db.prepare(`
    SELECT * FROM profiles WHERE uid = ?
  `).bind(uid).first<{
    uid: string;
    full_name: string | null;
    age: number | null;
    gender: string | null;
    looking_for: string | null;
    bio: string | null;
    interests: string | null;
    preferences: string | null;
    photos: string | null;
    avatar_url: string | null;
    city: string | null;
    country: string | null;
    height_cm: number | null;
    education: string | null;
    job_title: string | null;
    company: string | null;
    school: string | null;
    religion: string | null;
    politics: string | null;
    drinking: string | null;
    smoking: string | null;
    cannabis: string | null;
    children: string | null;
    want_children: string | null;
    pets: string | null;
    zodiac_sign: string | null;
    personality_type: string | null;
    love_language: string | null;
    verified: number | null;
    verification_status: string | null;
    voice_intro_url: string | null;
    video_profile_url: string | null;
    prompt_answers_json: string | null;
    created_at: string;
    updated_at: string;
  }>();

  if (!profile) return null;

  const categories: ProfileCategoryAnalysis[] = [];
  let totalWeight = 0;
  let weightedScore = 0;

  // 1. Photos Analysis (Weight: 30)
  const photosScore = analyzePhotos(profile);
  categories.push(photosScore);
  totalWeight += photosScore.weight;
  weightedScore += photosScore.score * photosScore.weight;

  // 2. Bio Analysis (Weight: 20)
  const bioScore = analyzeBio(profile);
  categories.push(bioScore);
  totalWeight += bioScore.weight;
  weightedScore += bioScore.score * bioScore.weight;

  // 3. Interests Analysis (Weight: 15)
  const interestsScore = analyzeInterests(profile);
  categories.push(interestsScore);
  totalWeight += interestsScore.weight;
  weightedScore += interestsScore.score * interestsScore.weight;

  // 4. Preferences Analysis (Weight: 10)
  const preferencesScore = analyzePreferences(profile);
  categories.push(preferencesScore);
  totalWeight += preferencesScore.weight;
  weightedScore += preferencesScore.score * preferencesScore.weight;

  // 5. Prompts/Answers Analysis (Weight: 10)
  const promptsScore = analyzePrompts(profile);
  categories.push(promptsScore);
  totalWeight += promptsScore.weight;
  weightedScore += promptsScore.score * promptsScore.weight;

  // 6. Verification Analysis (Weight: 10)
  const verificationScore = analyzeVerification(profile);
  categories.push(verificationScore);
  totalWeight += verificationScore.weight;
  weightedScore += verificationScore.score * verificationScore.weight;

  // 7. Details Completeness (Weight: 5)
  const detailsScore = analyzeDetails(profile);
  categories.push(detailsScore);
  totalWeight += detailsScore.weight;
  weightedScore += detailsScore.score * detailsScore.weight;

  const overallScore = totalWeight > 0 ? Math.round(weightedScore / totalWeight) : 0;
  const completeness = calculateCompleteness(profile);
  const qualityScore = calculateQualityScore(categories);
  const attractivenessScore = calculateAttractivenessScore(categories);
  const trustScore = calculateTrustScore(categories);

  // Generate recommendations
  const recommendations = generateRecommendations(categories, profile);
  const strengths = extractStrengths(categories);
  const weaknesses = extractWeaknesses(categories);

  const analysis: ProfileAnalysis = {
    uid,
    overallScore,
    completeness,
    qualityScore,
    attractivenessScore,
    trustScore,
    categories,
    recommendations,
    strengths,
    weaknesses,
    analyzedAt: nowIso(),
  };

  // Store analysis in database
  await storeProfileAnalysis(analysis);

  return analysis;
}

function analyzePhotos(profile: any): ProfileCategoryAnalysis {
  const details: string[] = [];
  const recommendations: string[] = [];
  let score = 0;

  const photos = profile.photos ? JSON.parse(profile.photos) : [];
  const avatarUrl = profile.avatar_url;
  const hasAvatar = Boolean(avatarUrl);
  const photoCount = photos.length + (hasAvatar ? 1 : 0);

  if (photoCount === 0) {
    score = 0;
    details.push("No photos uploaded");
    recommendations.push("Add at least 3 photos including a clear face photo");
  } else if (photoCount === 1) {
    score = 25;
    details.push("Only 1 photo uploaded");
    recommendations.push("Add 2-3 more photos showing different aspects of your life");
  } else if (photoCount === 2) {
    score = 50;
    details.push("2 photos uploaded");
    recommendations.push("Add 1-2 more photos for a complete profile");
  } else if (photoCount >= 3 && photoCount <= 6) {
    score = 85;
    details.push(`${photoCount} photos uploaded (good range)`);
    if (!hasAvatar) recommendations.push("Set a clear face photo as your main profile picture");
  } else {
    score = 100;
    details.push(`${photoCount} photos uploaded (excellent)`);
  }

  // Check for video profile
  if (profile.video_profile_url) {
    score = Math.min(100, score + 10);
    details.push("Video profile included (+10 bonus)");
  }

  // Check for voice intro
  if (profile.voice_intro_url) {
    score = Math.min(100, score + 5);
    details.push("Voice intro included (+5 bonus)");
  }

  return {
    category: 'photos',
    score,
    weight: 30,
    status: score >= 80 ? 'excellent' : score >= 60 ? 'good' : score >= 40 ? 'needs_improvement' : 'critical',
    details,
    recommendations,
  };
}

function analyzeBio(profile: any): ProfileCategoryAnalysis {
  const details: string[] = [];
  const recommendations: string[] = [];
  let score = 0;

  const bio = profile.bio || "";
  const bioLength = bio.trim().length;

  if (bioLength === 0) {
    score = 0;
    details.push("No bio written");
    recommendations.push("Write a bio (50-300 characters) describing yourself and what you're looking for");
  } else if (bioLength < 30) {
    score = 30;
    details.push(`Bio is very short (${bioLength} chars)`);
    recommendations.push("Expand your bio to at least 50 characters - share your personality, hobbies, values");
  } else if (bioLength < 80) {
    score = 60;
    details.push(`Bio is short (${bioLength} chars)`);
    recommendations.push("Aim for 100-200 characters for a more engaging bio");
  } else if (bioLength <= 300) {
    score = 90;
    details.push(`Good bio length (${bioLength} chars)`);
    // Check for quality indicators
    const qualityWords = ['love', 'enjoy', 'passion', 'hobby', 'work', 'travel', 'music', 'food', 'friend', 'family', 'value', 'believe', 'dream'];
    const hasQuality = qualityWords.some(w => bio.toLowerCase().includes(w));
    if (!hasQuality) {
      score = 75;
      recommendations.push("Add more personal details about what makes you unique");
    }
  } else {
    score = 85;
    details.push(`Bio is long (${bioLength} chars) - consider shortening for readability`);
    recommendations.push("Consider condensing to 200-300 characters for better readability");
  }

  return {
    category: 'bio',
    score,
    weight: 20,
    status: score >= 80 ? 'excellent' : score >= 60 ? 'good' : score >= 40 ? 'needs_improvement' : 'critical',
    details,
    recommendations,
  };
}

function analyzeInterests(profile: any): ProfileCategoryAnalysis {
  const details: string[] = [];
  const recommendations: string[] = [];
  let score = 0;

  let interests: string[] = [];
  try {
    interests = profile.interests ? JSON.parse(profile.interests) : [];
  } catch {}

  const count = interests.length;

  if (count === 0) {
    score = 0;
    details.push("No interests selected");
    recommendations.push("Select 5-10 interests to help matches find common ground");
  } else if (count < 3) {
    score = 35;
    details.push(`Only ${count} interest${count > 1 ? 's' : ''} selected`);
    recommendations.push("Add more interests (aim for 5-10) to improve matching accuracy");
  } else if (count < 5) {
    score = 60;
    details.push(`${count} interests selected`);
    recommendations.push("Consider adding 2-3 more diverse interests");
  } else if (count <= 10) {
    score = 95;
    details.push(`${count} interests selected (optimal range)`);
  } else if (count <= 15) {
    score = 90;
    details.push(`${count} interests selected (good variety)`);
  } else {
    score = 80;
    details.push(`${count} interests selected (many - may dilute matching)`);
    recommendations.push("Consider focusing on your top 10-12 most genuine interests");
  }

  // Check for diversity
  const categories = categorizeInterests(interests);
  if (Object.keys(categories).length >= 4) {
    score = Math.min(100, score + 5);
    details.push("Good interest diversity across categories");
  }

  return {
    category: 'interests',
    score,
    weight: 15,
    status: score >= 80 ? 'excellent' : score >= 60 ? 'good' : score >= 40 ? 'needs_improvement' : 'critical',
    details,
    recommendations,
  };
}

function categorizeInterests(interests: string[]): Record<string, string[]> {
  const categoryMap: Record<string, string[]> = {
    arts: ['art', 'painting', 'drawing', 'photography', 'museum', 'gallery', 'theater', 'acting', 'dance', 'music', 'concert', 'instrument', 'sing', 'craft', 'diy', 'pottery', 'sculpture'],
    sports: ['sport', 'fitness', 'gym', 'running', 'yoga', 'hiking', 'swimming', 'cycling', 'tennis', 'football', 'soccer', 'basketball', 'volleyball', 'climbing', 'skiing', 'surfing', 'martial arts', 'boxing', 'pilates'],
    food: ['cooking', 'baking', 'foodie', 'restaurant', 'wine', 'coffee', 'tea', 'baking', 'chef', 'cuisine', 'tasting', 'brunch', 'dinner', 'recipe', 'nutrition'],
    travel: ['travel', 'backpacking', 'hiking', 'camping', 'road trip', 'beach', 'mountain', 'city break', 'adventure', 'explore', 'culture', 'hostel', 'flight', 'vacation'],
    learning: ['reading', 'book', 'study', 'course', 'language', 'learning', 'podcast', 'documentary', 'science', 'history', 'philosophy', 'psychology', 'skill', 'workshop', 'class'],
    social: ['friend', 'party', 'social', 'networking', 'meetup', 'event', 'club', 'community', 'volunteer', 'charity', 'mentor', 'board game', 'game night', 'trivia'],
    tech: ['tech', 'coding', 'programming', 'gaming', 'video game', 'ai', 'crypto', 'blockchain', 'startup', 'entrepreneur', 'innovation', 'gadget', 'robotics', 'vr', 'ar'],
    wellness: ['meditation', 'mindfulness', 'wellness', 'spa', 'massage', 'therapy', 'journaling', 'gratitude', 'nature', 'gardening', 'plant', 'sustainability', 'eco', 'minimalism'],
  };

  const result: Record<string, string[]> = {};
  for (const interest of interests) {
    const lower = interest.toLowerCase();
    for (const [cat, keywords] of Object.entries(categoryMap)) {
      if (keywords.some(k => lower.includes(k))) {
        if (!result[cat]) result[cat] = [];
        result[cat].push(interest);
        break;
      }
    }
  }
  return result;
}

function analyzePreferences(profile: any): ProfileCategoryAnalysis {
  const details: string[] = [];
  const recommendations: string[] = [];
  let score = 0;

  let preferences: string[] = [];
  try {
    preferences = profile.preferences ? JSON.parse(profile.preferences) : [];
  } catch {}

  const count = preferences.length;

  if (count === 0) {
    score = 40; // Not critical but helpful
    details.push("No partner preferences set");
    recommendations.push("Add preferences to help the algorithm find better matches");
  } else if (count < 3) {
    score = 65;
    details.push(`${count} preference${count > 1 ? 's' : ''} set`);
    recommendations.push("Consider adding more specific preferences");
  } else if (count <= 8) {
    score = 95;
    details.push(`${count} preferences set (good range)`);
  } else {
    score = 85;
    details.push(`${count} preferences set (comprehensive)`);
  }

  return {
    category: 'preferences',
    score,
    weight: 10,
    status: score >= 80 ? 'excellent' : score >= 60 ? 'good' : score >= 40 ? 'needs_improvement' : 'critical',
    details,
    recommendations,
  };
}

function analyzePrompts(profile: any): ProfileCategoryAnalysis {
  const details: string[] = [];
  const recommendations: string[] = [];
  let score = 0;

  let promptAnswers: Record<string, string> = {};
  try {
    promptAnswers = profile.prompt_answers_json ? JSON.parse(profile.prompt_answers_json) : {};
  } catch {}

  const count = Object.keys(promptAnswers).length;

  if (count === 0) {
    score = 20;
    details.push("No prompt answers provided");
    recommendations.push("Answer 3-5 prompts to showcase your personality");
  } else if (count < 3) {
    score = 50;
    details.push(`${count} prompt answer${count > 1 ? 's' : ''} provided`);
    recommendations.push("Answer more prompts (3-5 recommended) for better conversation starters");
  } else if (count <= 5) {
    score = 90;
    details.push(`${count} prompt answers (optimal)`);
    // Check answer quality
    const avgLength = Object.values(promptAnswers).reduce((sum, v) => sum + (v?.length || 0), 0) / count;
    if (avgLength < 30) {
      score = 75;
      recommendations.push("Write longer, more detailed answers to prompts");
    }
  } else {
    score = 85;
    details.push(`${count} prompt answers (comprehensive)`);
  }

  return {
    category: 'prompts',
    score,
    weight: 10,
    status: score >= 80 ? 'excellent' : score >= 60 ? 'good' : score >= 40 ? 'needs_improvement' : 'critical',
    details,
    recommendations,
  };
}

function analyzeVerification(profile: any): ProfileCategoryAnalysis {
  const details: string[] = [];
  const recommendations: string[] = [];
  let score = 0;

  const verified = profile.verified === "verified" || profile.verified === 1 || profile.verified === true;
  const verificationStatus = profile.verified === "pending" ? "pending" : (profile.verification_status || "unverified");

  if (verified) {
    score = 100;
    details.push("Profile is verified ✓");
  } else if (verificationStatus === 'pending') {
    score = 50;
    details.push("Verification pending review");
    recommendations.push("Complete photo verification to boost trust and match quality");
  } else {
    score = 20;
    details.push("Not verified");
    recommendations.push("Get verified to increase matches by 3x and build trust");
  }

  return {
    category: 'verification',
    score,
    weight: 10,
    status: score >= 80 ? 'excellent' : score >= 60 ? 'good' : score >= 40 ? 'needs_improvement' : 'critical',
    details,
    recommendations,
  };
}

function analyzeDetails(profile: any): ProfileCategoryAnalysis {
  const details: string[] = [];
  const recommendations: string[] = [];
  let score = 0;

  const detailFields = [
    { key: 'city', label: 'City', value: profile.city },
    { key: 'height_cm', label: 'Height', value: profile.height_cm },
    { key: 'education', label: 'Education', value: profile.education },
    { key: 'job_title', label: 'Job Title', value: profile.job_title },
    { key: 'company', label: 'Company', value: profile.company },
    { key: 'school', label: 'School', value: profile.school },
    { key: 'religion', label: 'Religion', value: profile.religion },
    { key: 'politics', label: 'Politics', value: profile.politics },
    { key: 'drinking', label: 'Drinking', value: profile.drinking },
    { key: 'smoking', label: 'Smoking', value: profile.smoking },
    { key: 'cannabis', label: 'Cannabis', value: profile.cannabis },
    { key: 'children', label: 'Children', value: profile.children },
    { key: 'want_children', label: 'Want Children', value: profile.want_children },
    { key: 'pets', label: 'Pets', value: profile.pets },
    { key: 'zodiac_sign', label: 'Zodiac', value: profile.zodiac_sign },
    { key: 'personality_type', label: 'Personality Type', value: profile.personality_type },
    { key: 'love_language', label: 'Love Language', value: profile.love_language },
  ];

  const filled = detailFields.filter(f => f.value && String(f.value).trim() !== '').length;
  const total = detailFields.length;
  const percentage = Math.round((filled / total) * 100);

  score = percentage;

  if (percentage < 20) {
    details.push(`Only ${filled}/${total} detail fields completed`);
    recommendations.push("Fill in more profile details to improve match compatibility");
  } else if (percentage < 50) {
    details.push(`${filled}/${total} detail fields completed`);
    recommendations.push("Complete key fields like height, education, job, and lifestyle preferences");
  } else if (percentage < 80) {
    details.push(`${filled}/${total} detail fields completed (good)`);
  } else {
    details.push(`${filled}/${total} detail fields completed (excellent)`);
  }

  return {
    category: 'details',
    score,
    weight: 5,
    status: score >= 80 ? 'excellent' : score >= 60 ? 'good' : score >= 40 ? 'needs_improvement' : 'critical',
    details,
    recommendations,
  };
}

function calculateCompleteness(profile: any): number {
  const required = ['full_name', 'age', 'gender', 'looking_for', 'bio', 'city', 'country'];
  const optional = ['height_cm', 'education', 'job_title', 'company', 'school', 'religion', 'politics', 'drinking', 'smoking', 'cannabis', 'children', 'want_children', 'pets', 'zodiac_sign', 'personality_type', 'love_language'];
  
  let requiredFilled = 0;
  for (const field of required) {
    if (profile[field] && String(profile[field]).trim() !== '') requiredFilled++;
  }
  
  let optionalFilled = 0;
  for (const field of optional) {
    if (profile[field] && String(profile[field]).trim() !== '') optionalFilled++;
  }

  const photos = profile.photos ? JSON.parse(profile.photos) : [];
  const hasPhotos = photos.length > 0 || profile.avatar_url;

  const requiredScore = (requiredFilled / required.length) * 60;
  const optionalScore = (optionalFilled / optional.length) * 25;
  const photosScore = hasPhotos ? 15 : 0;

  return Math.round(requiredScore + optionalScore + photosScore);
}

function calculateQualityScore(categories: ProfileCategoryAnalysis[]): number {
  const weights = categories.reduce((sum, c) => sum + c.weight, 0);
  const weighted = categories.reduce((sum, c) => sum + c.score * c.weight, 0);
  return weights > 0 ? Math.round(weighted / weights) : 0;
}

function calculateAttractivenessScore(categories: ProfileCategoryAnalysis[]): number {
  // Photos and bio are most important for attractiveness
  const photoCat = categories.find(c => c.category === 'photos');
  const bioCat = categories.find(c => c.category === 'bio');
  const promptCat = categories.find(c => c.category === 'prompts');
  const interestsCat = categories.find(c => c.category === 'interests');

  let score = 0;
  if (photoCat) score += photoCat.score * 0.5;
  if (bioCat) score += bioCat.score * 0.25;
  if (promptCat) score += promptCat.score * 0.15;
  if (interestsCat) score += interestsCat.score * 0.1;

  return Math.round(score);
}

function calculateTrustScore(categories: ProfileCategoryAnalysis[]): number {
  // Verification, details, and completeness build trust
  const verificationCat = categories.find(c => c.category === 'verification');
  const detailsCat = categories.find(c => c.category === 'details');
  const preferencesCat = categories.find(c => c.category === 'preferences');

  let score = 0;
  if (verificationCat) score += verificationCat.score * 0.5;
  if (detailsCat) score += detailsCat.score * 0.3;
  if (preferencesCat) score += preferencesCat.score * 0.2;

  return Math.round(score);
}

function generateRecommendations(categories: ProfileCategoryAnalysis[], profile: any): ProfileRecommendation[] {
  const recommendations: ProfileRecommendation[] = [];

  for (const cat of categories) {
    if (cat.status === 'critical' || cat.status === 'needs_improvement') {
      for (let i = 0; i < cat.recommendations.length; i++) {
        const rec = cat.recommendations[i];
        const priority = cat.status === 'critical' ? 'critical' : cat.status === 'needs_improvement' ? 'high' : 'medium';
        
        recommendations.push({
          id: randomUUID(),
          category: cat.category,
          priority,
          title: rec.split('.')[0] + (rec.includes('.') ? '' : '.'),
          description: rec,
          actionableSteps: cat.recommendations.slice(i, i + 1),
          estimatedImpact: cat.weight,
          effort: cat.category === 'photos' ? 'moderate' : cat.category === 'bio' ? 'easy' : 'easy',
          createdAt: new Date().toISOString(),
        });
      }
    }
  }

  // Sort by priority and impact
  const priorityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
  return recommendations
    .sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority] || b.estimatedImpact - a.estimatedImpact)
    .slice(0, 10);
}

function extractStrengths(categories: ProfileCategoryAnalysis[]): string[] {
  return categories
    .filter(c => c.status === 'excellent' || c.status === 'good')
    .map(c => c.details[0])
    .slice(0, 5);
}

function extractWeaknesses(categories: ProfileCategoryAnalysis[]): string[] {
  return categories
    .filter(c => c.status === 'critical' || c.status === 'needs_improvement')
    .map(c => c.details[0])
    .slice(0, 5);
}

async function storeProfileAnalysis(analysis: ProfileAnalysis): Promise<void> {
  const db = getDB();
  
  await db.prepare(`
    INSERT INTO profile_analyses (uid, overall_score, completeness, quality_score, attractiveness_score, trust_score, categories_json, recommendations_json, strengths_json, weaknesses_json, analyzed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      overall_score = excluded.overall_score,
      completeness = excluded.completeness,
      quality_score = excluded.quality_score,
      attractiveness_score = excluded.attractiveness_score,
      trust_score = excluded.trust_score,
      categories_json = excluded.categories_json,
      recommendations_json = excluded.recommendations_json,
      strengths_json = excluded.strengths_json,
      weaknesses_json = excluded.weaknesses_json,
      analyzed_at = excluded.analyzed_at
  `).bind(
    analysis.uid,
    analysis.overallScore,
    analysis.completeness,
    analysis.qualityScore,
    analysis.attractivenessScore,
    analysis.trustScore,
    JSON.stringify(analysis.categories),
    JSON.stringify(analysis.recommendations),
    JSON.stringify(analysis.strengths),
    JSON.stringify(analysis.weaknesses),
    analysis.analyzedAt
  ).run();
}

// Get stored profile analysis
export async function getProfileAnalysis(uid: string): Promise<ProfileAnalysis | null> {
  const db = getDB();
  
  const row = await db.prepare(`
    SELECT * FROM profile_analyses WHERE uid = ?
  `).bind(uid).first<{
    uid: string;
    overall_score: number;
    completeness: number;
    quality_score: number;
    attractiveness_score: number;
    trust_score: number;
    categories_json: string;
    recommendations_json: string;
    strengths_json: string;
    weaknesses_json: string;
    analyzed_at: string;
  }>();

  if (!row) return null;

  return {
    uid: row.uid,
    overallScore: row.overall_score,
    completeness: row.completeness,
    qualityScore: row.quality_score,
    attractivenessScore: row.attractiveness_score,
    trustScore: row.trust_score,
    categories: JSON.parse(row.categories_json || '[]'),
    recommendations: JSON.parse(row.recommendations_json || '[]'),
    strengths: JSON.parse(row.strengths_json || '[]'),
    weaknesses: JSON.parse(row.weaknesses_json || '[]'),
    analyzedAt: row.analyzed_at,
  };
}

// Compare profile to top performers
export async function compareProfile(uid: string, compareTo: 'top_matches' | 'average' | 'premium_users' = 'top_matches'): Promise<ProfileComparison | null> {
  const db = getDB();
  
  const analysis = await getProfileAnalysis(uid);
  if (!analysis) return null;

  // Get benchmark scores based on comparison type
  let benchmarkQuery = '';
  switch (compareTo) {
    case 'top_matches':
      benchmarkQuery = `
        SELECT AVG(overall_score) as avg_score,
               AVG(completeness) as avg_completeness,
               AVG(quality_score) as avg_quality,
               AVG(attractiveness_score) as avg_attractiveness,
               AVG(trust_score) as avg_trust
        FROM profile_analyses pa
        JOIN matches m ON (pa.uid = json_extract(m.users, '$[0]') OR pa.uid = json_extract(m.users, '$[1]'))
      `;
      break;
    case 'premium_users':
      benchmarkQuery = `
        SELECT AVG(overall_score) as avg_score,
               AVG(completeness) as avg_completeness,
               AVG(quality_score) as avg_quality,
               AVG(attractiveness_score) as avg_attractiveness,
               AVG(trust_score) as avg_trust
        FROM profile_analyses pa
        JOIN profiles p ON pa.uid = p.uid
        WHERE p.premium_status = 'active' AND p.plan_tier IS NOT NULL AND p.plan_tier != 'free'
      `;
      break;
    default: // average
      benchmarkQuery = `
        SELECT AVG(overall_score) as avg_score,
               AVG(completeness) as avg_completeness,
               AVG(quality_score) as avg_quality,
               AVG(attractiveness_score) as avg_attractiveness,
               AVG(trust_score) as avg_trust
        FROM profile_analyses
      `;
  }

  const benchmark = await db.prepare(benchmarkQuery).first<{
    avg_score: number | null;
    avg_completeness: number | null;
    avg_quality: number | null;
    avg_attractiveness: number | null;
    avg_trust: number | null;
  }>();

  if (!benchmark || !benchmark.avg_score) return null;

  const scores = {
    overallScore: analysis.overallScore,
    completeness: analysis.completeness,
    qualityScore: analysis.qualityScore,
    attractivenessScore: analysis.attractivenessScore,
    trustScore: analysis.trustScore,
  };

  const benchmarks = {
    overallScore: benchmark.avg_score,
    completeness: benchmark.avg_completeness || 0,
    qualityScore: benchmark.avg_quality || 0,
    attractivenessScore: benchmark.avg_attractiveness || 0,
    trustScore: benchmark.avg_trust || 0,
  };

  // Calculate percentile
  let betterCount = 0;
  let totalComparisons = 0;
  for (const [key, value] of Object.entries(scores)) {
    if (benchmarks[key as keyof typeof benchmarks] > 0) {
      totalComparisons++;
      if (value > benchmarks[key as keyof typeof benchmarks]) betterCount++;
    }
  }
  const percentile = totalComparisons > 0 ? Math.round((betterCount / totalComparisons) * 100) : 50;

  const betterThan: string[] = [];
  const worseThan: string[] = [];
  const similarTo: string[] = [];

  for (const [key, value] of Object.entries(scores)) {
    const bench = benchmarks[key as keyof typeof benchmarks];
    const diff = value - bench;
    const label = key.replace(/([A-Z])/g, ' $1').toLowerCase().trim();
    
    if (diff > 5) betterThan.push(label);
    else if (diff < -5) worseThan.push(label);
    else similarTo.push(label);
  }

  return {
    uid,
    comparedTo: compareTo,
    percentile,
    betterThan,
    worseThan,
    similarTo,
    generatedAt: nowIso(),
  };
}