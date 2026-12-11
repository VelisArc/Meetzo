"use client";

import { useState, useEffect } from "react";
import { useRouter, Link as _Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import {
  Shield,
  BadgeCheck,
  Video,
  UserCheck,
  SearchCheck as _SearchCheck,
  HeartHandshake,
  Users,
  CalendarCheck,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Info,
  Plus,
  Edit as _Edit,
  Trash2 as _Trash2,
  Bell,
  Phone,
  Mail,
  MapPin,
  Clock,
  Calendar,
  Flag,
  Siren,
  ShieldCheck,
  Loader2,
  ChevronDown as _ChevronDown,
  ChevronUp as _ChevronUp,
  ExternalLink,
  Download as _Download,
  Eye as _Eye,
  EyeOff as _EyeOff,
  Lock as _Lock,
  Unlock as _Unlock,
  Key as _Key,
  Fingerprint as _Fingerprint,
  ScanFace as _ScanFace,
  Award,
  Star as _Star,
  Crown as _Crown,
  Gem as _Gem,
  Diamond as _Diamond,
  Target,
  TrendingUp as _TrendingUp,
  BarChart2 as _BarChart2,
  Activity as _Activity,
  Heart as _Heart,
  MessageSquare as _MessageSquare,
  Settings as _Settings,
  MoreVertical as _MoreVertical,
  RefreshCw,
  X,
  ArrowRight,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { getApiUrl as _getApiUrl } from "@/lib/api";
import { apiFetch as _apiFetch } from "@/lib/api";
import {
  getVerifications,
  getSafetyScore,
  refreshSafetyScore,
  getTrustedContacts,
  addTrustedContact,
  verifyTrustedContact,
  getDateSafetyPlans,
  createDateSafetyPlan,
  activateDateSafetyPlan,
  checkInDateSafetyPlan,
  submitSafetyReport,
  getSafetyReports,
  triggerEmergencyAlert,
  resolveEmergencyAlert as _resolveEmergencyAlert,
  submitVerification,
} from "@/lib/safetyVerification";
import type {
  VerificationRequest,
  VerificationType,
  SafetyScore,
  SafetyBadge,
  SafetyFlag,
  VerificationBadge,
  TrustedContact,
  DateSafetyPlan,
  SafetyReport,
  EmergencyAlert,
} from "@/lib/safetyVerification";

const VERIFICATION_STATUS_COLORS = {
  pending: "bg-yellow-100 text-yellow-700",
  in_review: "bg-blue-100 text-blue-700",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  expired: "bg-gray-100 text-gray-700",
  revoked: "bg-gray-100 text-gray-700",
};

const VERIFICATION_TYPE_ICONS = {
  identity: BadgeCheck,
  video: Video,
  phone: Phone,
  email: Mail,
  social: Users,
  background: ShieldCheck,
};

const FLAG_COLORS = {
  warning: "bg-red-50 border-red-200 text-red-800",
  caution: "bg-yellow-50 border-yellow-200 text-yellow-800",
  risk: "bg-red-50 border-red-200 text-red-800",
};

const BADGE_TIER_COLORS = {
  bronze: "bg-amber-100 text-amber-700 border-amber-200",
  silver: "bg-gray-100 text-gray-700 border-gray-200",
  gold: "bg-yellow-100 text-yellow-700 border-yellow-200",
  platinum: "bg-purple-100 text-purple-700 border-purple-200",
};

export default function SafetyPage() {
  const t = useTranslations("safety");
  const router = useRouter();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<"overview" | "verification" | "score" | "contacts" | "dates" | "reports" | "emergency">("overview");
  const [loading, setLoading] = useState(true);
  const [verifications, setVerifications] = useState<VerificationRequest[]>([]);
  const [badge, setBadge] = useState<VerificationBadge>({ hasIdentity: false, hasVideo: false, badges: [] });
  const [safetyScore, setSafetyScore] = useState<SafetyScore | null>(null);
  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [datePlans, setDatePlans] = useState<DateSafetyPlan[]>([]);
  const [reports, setReports] = useState<SafetyReport[]>([]);
  const [_showNewContactModal, setShowNewContactModal] = useState(false);
  const [_showNewDatePlanModal, setShowNewDatePlanModal] = useState(false);
  const [_showReportModal, setShowReportModal] = useState(false);
  const [verifyContactId, setVerifyContactId] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [refreshingScore, setRefreshingScore] = useState(false);

  // New contact form
  const [newContactName, setNewContactName] = useState("");
  const [newContactPhone, setNewContactPhone] = useState("");
  const [newContactEmail, setNewContactEmail] = useState("");
  const [newContactRelationship, setNewContactRelationship] = useState("");
  const [newContactPrimary, setNewContactPrimary] = useState(false);

  // New date plan form
  const [newDateTitle, setNewDateTitle] = useState("");
  const [newDateLocation, setNewDateLocation] = useState("");
  const [newDateTime, setNewDateTime] = useState("");
  const [newDateEndTime, setNewDateEndTime] = useState("");
  const [newDateContacts, setNewDateContacts] = useState<string[]>([]);
  const [newDateCheckIns, setNewDateCheckIns] = useState<string[]>([]);
  const [newDateEmergencyPlan, setNewDateEmergencyPlan] = useState("");
  const [newDateTransport, setNewDateTransport] = useState("");
  const [newDateNotes, setNewDateNotes] = useState("");
  const [newDateMatchId, setNewDateMatchId] = useState("");

  // Report form
  const [reportUserId, setReportUserId] = useState("");
  const [reportCategory, setReportCategory] = useState<SafetyReport["category"] | "">("");
  const [reportDescription, setReportDescription] = useState("");
  const [reportEvidence, setReportEvidence] = useState<string[]>([]);
  const [reportMatchId, setReportMatchId] = useState("");

  useEffect(() => {
    if (!user) {
      router.push(`/auth?redirect=/safety`);
      return;
    }
    loadData();
  }, [user, router]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [verificationsData, scoreData, contactsData, plansData, reportsData] = await Promise.all([
        getVerifications(),
        getSafetyScore(),
        getTrustedContacts(),
        getDateSafetyPlans(),
        getSafetyReports(true),
      ]);
      setVerifications(verificationsData.verifications);
      setBadge(verificationsData.badge);
      setSafetyScore(scoreData.score);
      setContacts(contactsData);
      setDatePlans(plansData);
      setReports(reportsData);
    } catch (error) {
      console.error("Failed to load safety data:", error);
    } finally {
      setLoading(false);
    }
  };

  const _handleAddContact = async () => {
    if (!newContactName || !newContactPhone || !newContactRelationship) return;
    try {
      await addTrustedContact(newContactName, newContactPhone, newContactRelationship, newContactEmail || undefined, newContactPrimary);
      setShowNewContactModal(false);
      resetContactForm();
      loadData();
    } catch (error) {
      console.error("Failed to add contact:", error);
      alert("Failed to add contact: " + (error as Error).message);
    }
  };

  const handleVerifyContact = async () => {
    if (!verifyContactId || !verifyCode) return;
    try {
      await verifyTrustedContact(verifyContactId, verifyCode);
      setVerifyContactId(null);
      setVerifyCode("");
      loadData();
    } catch (error) {
      console.error("Failed to verify contact:", error);
      alert("Failed to verify contact: " + (error as Error).message);
    }
  };

  const _handleCreateDatePlan = async () => {
    if (!newDateTitle || !newDateLocation || !newDateTime || !newDateEmergencyPlan || newDateContacts.length === 0 || newDateCheckIns.length === 0) return;
    try {
      await createDateSafetyPlan({
        title: newDateTitle,
        location: newDateLocation,
        meetingTime: newDateTime,
        estimatedEndTime: newDateEndTime || undefined,
        trustedContactIds: newDateContacts,
        checkInTimes: newDateCheckIns,
        emergencyPlan: newDateEmergencyPlan,
        transportationDetails: newDateTransport || undefined,
        notes: newDateNotes || undefined,
        matchId: newDateMatchId || undefined,
      });
      setShowNewDatePlanModal(false);
      resetDatePlanForm();
      loadData();
    } catch (error) {
      console.error("Failed to create date plan:", error);
      alert("Failed to create date plan: " + (error as Error).message);
    }
  };

  const handleActivateDatePlan = async (planId: string) => {
    try {
      await activateDateSafetyPlan(planId);
      loadData();
    } catch (error) {
      console.error("Failed to activate plan:", error);
    }
  };

  const handleCheckIn = async (planId: string) => {
    try {
      await checkInDateSafetyPlan(planId);
      loadData();
    } catch (error) {
      console.error("Failed to check in:", error);
    }
  };

  const _handleSubmitReport = async () => {
    if (!reportUserId || !reportCategory || !reportDescription) return;
    try {
      await submitSafetyReport(reportUserId, reportCategory as SafetyReport["category"], reportDescription, reportEvidence, reportMatchId || undefined);
      setShowReportModal(false);
      resetReportForm();
      loadData();
    } catch (error) {
      console.error("Failed to submit report:", error);
      alert("Failed to submit report: " + (error as Error).message);
    }
  };

  const handleRefreshScore = async () => {
    setRefreshingScore(true);
    try {
      const scoreData = await refreshSafetyScore();
      setSafetyScore(scoreData.score);
    } catch (error) {
      console.error("Failed to refresh score:", error);
    } finally {
      setRefreshingScore(false);
    }
  };

  const handleEmergencyAlert = async (type: EmergencyAlert["triggerType"]) => {
    if (!confirm(`Trigger ${type} emergency alert?`)) return;
    try {
      await triggerEmergencyAlert(type);
      alert("Emergency alert sent to your trusted contacts.");
    } catch (error) {
      console.error("Failed to trigger emergency:", error);
      alert("Failed to trigger emergency: " + (error as Error).message);
    }
  };

  const resetContactForm = () => {
    setNewContactName("");
    setNewContactPhone("");
    setNewContactEmail("");
    setNewContactRelationship("");
    setNewContactPrimary(false);
  };

  const resetDatePlanForm = () => {
    setNewDateTitle("");
    setNewDateLocation("");
    setNewDateTime("");
    setNewDateEndTime("");
    setNewDateContacts([]);
    setNewDateCheckIns([]);
    setNewDateEmergencyPlan("");
    setNewDateTransport("");
    setNewDateNotes("");
    setNewDateMatchId("");
  };

  const resetReportForm = () => {
    setReportUserId("");
    setReportCategory("");
    setReportDescription("");
    setReportEvidence([]);
    setReportMatchId("");
  };

  const tabs = [
    { id: "overview", label: t("tabs.overview"), icon: Shield },
    { id: "verification", label: t("tabs.verification"), icon: BadgeCheck, badge: verifications.filter(v => v.status === "pending" || v.status === "in_review").length },
    { id: "score", label: t("tabs.score"), icon: Target },
    { id: "contacts", label: t("tabs.contacts"), icon: HeartHandshake, badge: contacts.length },
    { id: "dates", label: t("tabs.dates"), icon: CalendarCheck, badge: datePlans.filter(p => p.status === "active").length },
    { id: "reports", label: t("tabs.reports"), icon: Flag, badge: reports.filter(r => r.status === "submitted" || r.status === "under_review").length },
    { id: "emergency", label: t("tabs.emergency"), icon: Siren },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] overflow-hidden">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r border-gray-200 flex flex-col hidden lg:flex">
        <div className="p-4 border-b border-gray-200">
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Shield className="w-6 h-6 text-primary-600" />
            {t("title")}
          </h1>
          <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {tabs.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  activeTab === tab.id
                    ? "bg-primary-50 text-primary-700 shadow-sm"
                    : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                }`}
              >
                <Icon className="w-5 h-5 flex-shrink-0" />
                <span className="flex-1 text-left">{tab.label}</span>
                {tab.badge && tab.badge > 0 && (
                  <span className="w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center">
                    {tab.badge > 9 ? "9+" : tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-gray-200">
          <div className="bg-red-50 border border-red-200 rounded-xl p-3">
            <p className="text-sm text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              {t("emergencyNotice")}
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-gray-50">
        <div className="p-6 lg:p-8 max-w-4xl mx-auto">
          {activeTab === "overview" && <OverviewTab verifications={verifications} badge={badge} score={safetyScore} contacts={contacts} plans={datePlans} onRefreshScore={handleRefreshScore} refreshingScore={refreshingScore} />}
          {activeTab === "verification" && <VerificationTab verifications={verifications} onSubmitted={() => { void loadData(); }} />}
          {activeTab === "score" && <ScoreTab score={safetyScore} onRefresh={handleRefreshScore} refreshing={refreshingScore} />}
          {activeTab === "contacts" && <ContactsTab contacts={contacts} onAddContact={() => setShowNewContactModal(true)} onVerifyContact={setVerifyContactId} verifyContactId={verifyContactId} verifyCode={verifyCode} onVerifyCodeChange={setVerifyCode} onConfirmVerify={handleVerifyContact} />}
          {activeTab === "dates" && <DatesTab plans={datePlans} contacts={contacts} onCreatePlan={() => setShowNewDatePlanModal(true)} onActivate={handleActivateDatePlan} onCheckIn={handleCheckIn} />}
          {activeTab === "reports" && <ReportsTab reports={reports} onNewReport={() => setShowReportModal(true)} />}
          {activeTab === "emergency" && <EmergencyTab onTrigger={handleEmergencyAlert} />}
        </div>
      </main>
    </div>
  );
}

// Overview Tab
function OverviewTab({ verifications, badge, score, contacts, plans, onRefreshScore, refreshingScore }: {
  verifications: VerificationRequest[];
  badge: VerificationBadge;
  score: SafetyScore | null;
  contacts: TrustedContact[];
  plans: DateSafetyPlan[];
  onRefreshScore: () => void;
  refreshingScore: boolean;
}) {
  const t = useTranslations("safety.overview");

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
          <p className="text-gray-500 mt-1">{t("description")}</p>
        </div>
        <button onClick={onRefreshScore} disabled={refreshingScore} className="px-4 py-2 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center gap-2">
          <RefreshCw className={`w-5 h-5 ${refreshingScore ? "animate-spin" : ""}`} />
          {t("refreshScore")}
        </button>
      </div>

      {/* Safety Score Summary */}
      {score && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-gray-900">{t("safetyScore")}</h3>
              <p className="text-sm text-gray-500 mt-1">{t("safetyScoreDesc")}</p>
            </div>
            <div className="text-center">
              <div className="text-4xl font-bold text-primary-600">{score.overallScore}</div>
              <div className="text-sm text-gray-500">/100</div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-4 mt-6">
            <ScoreComponent label={t("components.verification")} value={score.components.verification} max={25} color="blue" icon={BadgeCheck} />
            <ScoreComponent label={t("components.behavior")} value={score.components.behavior} max={25} color="green" icon={HeartHandshake} />
            <ScoreComponent label={t("components.community")} value={score.components.community} max={25} color="purple" icon={Users} />
            <ScoreComponent label={t("components.accountability")} value={score.components.accountability} max={25} color="orange" icon={CalendarCheck} />
          </div>
        </div>
      )}

      {/* Verification Badges */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h3 className="font-semibold text-gray-900 mb-4">{t("verificationBadges")}</h3>
        <div className="flex flex-wrap gap-3">
          <BadgeCard
            icon={BadgeCheck}
            label={t("badges.identity")}
            earned={badge.hasIdentity}
            color="blue"
          />
          <BadgeCard
            icon={Video}
            label={t("badges.video")}
            earned={badge.hasVideo}
            color="purple"
          />
          {badge.badges.includes("background_checked") && (
            <BadgeCard
              icon={ShieldCheck}
              label={t("badges.background")}
              earned={true}
              color="green"
            />
          )}
        </div>
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard title={t("stats.verifications")} value={verifications.length} icon={BadgeCheck} color="blue" />
        <StatCard title={t("stats.trustedContacts")} value={contacts.length} icon={HeartHandshake} color="green" />
        <StatCard title={t("stats.activePlans")} value={plans.filter(p => p.status === "active").length} icon={CalendarCheck} color="purple" />
        <StatCard title={t("stats.safetyScore")} value={score?.overallScore || 0} icon={Target} color="orange" suffix="/100" />
      </div>

      {/* Recent Activity */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h3 className="font-semibold text-gray-900 mb-4">{t("recentActivity")}</h3>
        <div className="space-y-3">
          {verifications.slice(0, 3).map(v => (
            <ActivityItem key={v.id}
              icon={VERIFICATION_TYPE_ICONS[v.type]}
              title={`${v.type} verification`}
              status={v.status}
              time={v.submittedAt}
            />
          ))}
          {verifications.length === 0 && (
            <p className="text-gray-500 text-center py-4">{t("noVerificationsYet")}</p>
          )}
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <QuickAction icon={BadgeCheck} label={t("actions.verify")} href="/safety#verification" />
        <QuickAction icon={HeartHandshake} label={t("actions.contacts")} href="/safety#contacts" />
        <QuickAction icon={CalendarCheck} label={t("actions.datePlan")} href="/safety#dates" />
        <QuickAction icon={Flag} label={t("actions.report")} href="/safety#reports" />
      </div>
    </div>
  );
}

function ScoreComponent({ label, value, max, color, icon: Icon }: { label: string; value: number; max: number; color: string; icon: React.ComponentType<{ className?: string }> }) {
  const percentage = (value / max) * 100;
  const colors = {
    blue: "bg-blue-500",
    green: "bg-green-500",
    purple: "bg-purple-500",
    orange: "bg-orange-500",
  };

  return (
    <div className="text-center">
      <div className="relative w-24 h-24 mx-auto mb-2">
        <svg className="w-24 h-24 transform -rotate-90">
          <circle
            cx="48" cy="48" r="40"
            stroke="#e5e7eb" strokeWidth="8" fill="none"
          />
          <circle
            cx="48" cy="48" r="40"
            stroke={colors[color as keyof typeof colors]} strokeWidth="8" fill="none"
            strokeDasharray={`${percentage * 2.51} 251`}
            strokeLinecap="round"
            className="transition-all duration-500"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <Icon className="w-8 h-8 text-gray-400" />
        </div>
      </div>
      <p className="font-semibold text-gray-900">{value}/{max}</p>
      <p className="text-xs text-gray-500 capitalize">{label}</p>
    </div>
  );
}

function BadgeCard({ icon: Icon, label, earned, color }: { icon: React.ComponentType<{ className?: string }>; label: string; earned: boolean; color: string }) {
  const colors = {
    blue: earned ? "bg-blue-100 text-blue-700 border-blue-200" : "bg-gray-100 text-gray-400 border-gray-200",
    purple: earned ? "bg-purple-100 text-purple-700 border-purple-200" : "bg-gray-100 text-gray-400 border-gray-200",
    green: earned ? "bg-green-100 text-green-700 border-green-200" : "bg-gray-100 text-gray-400 border-gray-200",
  };

  return (
    <div className={`flex items-center gap-2 px-4 py-2 rounded-xl border ${colors[color as keyof typeof colors]}`}>
      <Icon className="w-5 h-5" />
      <span className="font-medium">{label}</span>
      {earned && <CheckCircle className="w-4 h-4 ml-auto" />}
    </div>
  );
}

// Verification Tab
function VerificationTab({ verifications, onSubmitted }: { verifications: VerificationRequest[]; onSubmitted: () => void }) {
  const t = useTranslations("safety.verification");
  const [selectedType, setSelectedType] = useState<VerificationType>("email");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Real verification flow via POST /api/safety/verify/:type. The server
  // validates required documents per type (email/phone need none; identity
  // needs government_id + selfie, etc.) and its error message names exactly
  // what is missing — previously this button only showed alert("Start
  // verification flow") and did nothing.
  const handleStart = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await submitVerification(selectedType, []);
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start verification");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
        <p className="text-gray-500 mt-1">{t("description")}</p>
      </div>

      {verifications.length === 0 ? (
        <>
          <EmptyState
            icon={BadgeCheck}
            title={t("empty.title")}
            description={t("empty.description")}
          />
          <div className="max-w-md mx-auto space-y-4">
            <div className="flex flex-wrap justify-center gap-2">
              {(Object.keys(VERIFICATION_TYPE_ICONS) as VerificationType[]).map((type) => {
                const Icon = VERIFICATION_TYPE_ICONS[type];
                const selected = selectedType === type;
                return (
                  <button
                    key={type}
                    onClick={() => setSelectedType(type)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-medium border ${selected ? "bg-primary-600 text-white border-primary-600" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"}`}
                  >
                    <Icon className="w-4 h-4" />
                    {type.charAt(0).toUpperCase() + type.slice(1)}
                  </button>
                );
              })}
            </div>
            {error && <p className="text-sm text-red-600 text-center">{error}</p>}
            <button
              onClick={handleStart}
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors disabled:opacity-50"
            >
              {submitting ? "Starting…" : t("empty.action")}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </>
      ) : (
        <div className="space-y-4">
          {verifications.map(v => (
            <VerificationCard key={v.id} verification={v} />
          ))}
        </div>
      )}
    </div>
  );
}

function VerificationCard({ verification }: { verification: VerificationRequest }) {
  const t = useTranslations("safety.verification");
  const TypeIcon = VERIFICATION_TYPE_ICONS[verification.type];
  const statusColor = VERIFICATION_STATUS_COLORS[verification.status];

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6">
      <div className="flex items-start gap-4">
        <div className="w-12 h-12 rounded-xl bg-primary-100 text-primary-600 flex items-center justify-center flex-shrink-0">
          <TypeIcon className="w-6 h-6" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-gray-900 capitalize">{verification.type} verification</h3>
            <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${statusColor}`}>{verification.status.replace("_", " ")}</span>
          </div>
          <p className="text-sm text-gray-500 mt-1">Submitted {new Date(verification.submittedAt).toLocaleDateString()}</p>
          {verification.rejectionReason && (
            <p className="text-sm text-red-600 mt-2">{verification.rejectionReason}</p>
          )}
        </div>
        {verification.status === "pending" && (
          <span className="text-sm text-gray-500">{t("underReview")}</span>
        )}
      </div>
    </div>
  );
}

// Score Tab
function ScoreTab({ score, onRefresh, refreshing }: { score: SafetyScore | null; onRefresh: () => void; refreshing: boolean }) {
  const t = useTranslations("safety.score");

  if (!score) return <div className="text-center py-12 text-gray-500">{t("loading")}</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
          <p className="text-gray-500 mt-1">{t("description")}</p>
        </div>
        <button onClick={onRefresh} disabled={refreshing} className="px-4 py-2 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center gap-2">
          <RefreshCw className={`w-5 h-5 ${refreshing ? "animate-spin" : ""}`} />
          {t("refresh")}
        </button>
      </div>

      {/* Overall Score */}
      <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
        <div className="inline-flex items-center justify-center">
          <div className="relative w-48 h-48">
            <svg className="w-48 h-48 transform -rotate-90">
              <circle cx="96" cy="96" r="80" stroke="#e5e7eb" strokeWidth="12" fill="none" />
              <circle
                cx="96" cy="96" r="80"
                stroke="url(#scoreGradient)" strokeWidth="12" fill="none"
                strokeDasharray={`${(score.overallScore / 100) * 502.65} 502.65`}
                strokeLinecap="round"
                className="transition-all duration-500"
              />
              <defs>
                <linearGradient id="scoreGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#ef4444" />
                  <stop offset="50%" stopColor="#f59e0b" />
                  <stop offset="100%" stopColor="#22c55e" />
                </linearGradient>
              </defs>
            </svg>
            <div className="absolute inset-0 flex items-center justify-center flex-col">
              <span className="text-4xl font-bold text-gray-900">{score.overallScore}</span>
              <span className="text-gray-500">/100</span>
            </div>
          </div>
        </div>
        <p className="mt-4 text-lg text-gray-600">{getScoreLabel(score.overallScore)}</p>
      </div>

      {/* Components */}
      <div className="grid md:grid-cols-4 gap-4">
        <ScoreDetailCard
          title={t("components.verification")}
          value={score.components.verification}
          max={25}
          icon={BadgeCheck}
          color="blue"
          badges={score.badges.filter(b => b.id === "trust_champion" || b.id === "verified_member" || b.id === "video_verified" || b.id === "background_checked")}
        />
        <ScoreDetailCard
          title={t("components.behavior")}
          value={score.components.behavior}
          max={25}
          icon={HeartHandshake}
          color="green"
          badges={score.badges.filter(b => b.id === "respectful_communicator")}
        />
        <ScoreDetailCard
          title={t("components.community")}
          value={score.components.community}
          max={25}
          icon={Users}
          color="purple"
          badges={score.badges.filter(b => b.id === "community_builder")}
        />
        <ScoreDetailCard
          title={t("components.accountability")}
          value={score.components.accountability}
          max={25}
          icon={CalendarCheck}
          color="orange"
          badges={score.badges.filter(b => b.id === "long_term_member")}
        />
      </div>

      {/* Badges */}
      {score.badges.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h3 className="font-semibold text-gray-900 mb-4">{t("badges")}</h3>
          <div className="flex flex-wrap gap-3">
            {score.badges.map(badge => (
              <BadgeDetailCard key={badge.id} badge={badge} />
            ))}
          </div>
        </div>
      )}

      {/* Flags */}
      {score.flags.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h3 className="font-semibold text-gray-900 mb-4">{t("flags")}</h3>
          <div className="space-y-3">
            {score.flags.map((flag, i) => (
              <FlagCard key={i} flag={flag} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function getScoreLabel(score: number): string {
  if (score >= 80) return "Excellent - You're a trusted community member";
  if (score >= 60) return "Good - Keep building trust";
  if (score >= 40) return "Fair - Room for improvement";
  return "Needs attention - Consider completing verifications";
}

function ScoreDetailCard({ title, value, max, icon: Icon, color, badges }: { title: string; value: number; max: number; icon: React.ComponentType<{ className?: string }>; color: string; badges: SafetyBadge[] }) {
  const percentage = (value / max) * 100;
  const colors = {
    blue: "bg-blue-500",
    green: "bg-green-500",
    purple: "bg-purple-500",
    orange: "bg-orange-500",
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6">
      <div className="flex items-center gap-3 mb-4">
        <div className={`w-12 h-12 rounded-xl ${colors[color as keyof typeof colors]}/10 flex items-center justify-center`}>
          <Icon className={`w-6 h-6 ${colors[color as keyof typeof colors]}`} />
        </div>
        <div>
          <p className="text-sm text-gray-500">{title}</p>
          <p className="text-2xl font-bold text-gray-900">{value}/{max}</p>
        </div>
      </div>
      <div className="bg-gray-100 rounded-full h-2 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${colors[color as keyof typeof colors]}`}
          style={{ width: `${percentage}%` }}
        />
      </div>
      {badges.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1">
          {badges.map(b => (
            <span key={b.id} className={`px-2 py-0.5 text-xs rounded-full ${BADGE_TIER_COLORS[b.tier]}`}>
              {b.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function BadgeDetailCard({ badge }: { badge: SafetyBadge }) {
  return (
    <div className={`flex items-center gap-3 px-4 py-3 rounded-xl border ${BADGE_TIER_COLORS[badge.tier]}`}>
      <div className="w-10 h-10 rounded-lg bg-white/50 flex items-center justify-center">
        <Award className="w-5 h-5" />
      </div>
      <div className="flex-1">
        <p className="font-medium text-gray-900">{badge.name}</p>
        <p className="text-sm text-gray-600">{badge.description}</p>
      </div>
      <span className="px-2 py-1 text-xs font-medium bg-white/50 rounded-full capitalize">{badge.tier}</span>
    </div>
  );
}

function FlagCard({ flag }: { flag: SafetyFlag }) {
  return (
    <div className={`p-4 rounded-lg border ${FLAG_COLORS[flag.type]}`}>
      <div className="flex items-start gap-3">
        {flag.type === "warning" && <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />}
        {flag.type === "caution" && <Info className="w-5 h-5 flex-shrink-0 mt-0.5" />}
        {flag.type === "risk" && <XCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />}
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className="font-medium text-gray-900 capitalize">{flag.type}</span>
            <span className="px-2 py-0.5 text-xs font-medium bg-white/50 rounded-full">Severity: {flag.severity}/10</span>
          </div>
          <p className="text-sm text-gray-600 mt-1">{flag.message}</p>
        </div>
      </div>
    </div>
  );
}

// Contacts Tab
function ContactsTab({
  contacts,
  onAddContact: _onAddContact,
  onVerifyContact,
  verifyContactId,
  verifyCode,
  onVerifyCodeChange,
  onConfirmVerify
}: {
  contacts: TrustedContact[];
  onAddContact: () => void;
  onVerifyContact: (id: string | null) => void;
  verifyContactId: string | null;
  verifyCode: string;
  onVerifyCodeChange: (code: string) => void;
  onConfirmVerify: () => void;
}) {
  const t = useTranslations("safety.contacts");
  const [showModal, setShowModal] = useState(false);
  const [newContactName, setNewContactName] = useState("");
  const [newContactPhone, setNewContactPhone] = useState("");
  const [newContactEmail, setNewContactEmail] = useState("");
  const [newContactRelationship, setNewContactRelationship] = useState("");
  const [newContactPrimary, setNewContactPrimary] = useState(false);

  const handleSubmit = async () => {
    if (!newContactName || !newContactPhone || !newContactRelationship) return;
    try {
      await addTrustedContact(newContactName, newContactPhone, newContactRelationship, newContactEmail || undefined, newContactPrimary);
      setShowModal(false);
      resetForm();
      // Would reload contacts here
    } catch (error) {
      alert("Failed to add contact: " + (error as Error).message);
    }
  };

  const resetForm = () => {
    setNewContactName("");
    setNewContactPhone("");
    setNewContactEmail("");
    setNewContactRelationship("");
    setNewContactPrimary(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
          <p className="text-gray-500 mt-1">{t("description")}</p>
        </div>
        <button onClick={() => setShowModal(true)} className="px-4 py-2 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors flex items-center gap-2">
          <Plus className="w-5 h-5" />
          {t("addContact")}
        </button>
      </div>

      {contacts.length === 0 ? (
        <EmptyState
          icon={HeartHandshake}
          title={t("empty.title")}
          description={t("empty.description")}
          action={{ label: t("empty.action"), onClick: () => setShowModal(true) }}
        />
      ) : (
        <div className="space-y-4">
          {contacts.map(contact => (
            <ContactCard key={contact.id} contact={contact} onVerify={onVerifyContact} />
          ))}
        </div>
      )}

      {/* Add Contact Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-200 flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-900">{t("addContact")}</h2>
              <button onClick={() => setShowModal(false)} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("name")}</label>
                <input value={newContactName} onChange={e => setNewContactName(e.target.value)} placeholder={t("namePlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("phone")}</label>
                <input value={newContactPhone} onChange={e => setNewContactPhone(e.target.value)} placeholder={t("phonePlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("email")}</label>
                <input value={newContactEmail} onChange={e => setNewContactEmail(e.target.value)} placeholder={t("emailPlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("relationship")}</label>
                <input value={newContactRelationship} onChange={e => setNewContactRelationship(e.target.value)} placeholder={t("relationshipPlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={newContactPrimary} onChange={e => setNewContactPrimary(e.target.checked)} className="w-4 h-4 text-primary-600 rounded border-gray-300 focus:ring-primary-500" />
                <span className="text-sm text-gray-700">{t("primaryContact")}</span>
              </label>
              <div className="flex gap-3 pt-4">
                <button onClick={() => setShowModal(false)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl font-medium text-gray-700 hover:bg-gray-50 transition-colors">
                  {t("cancel")}
                </button>
                <button onClick={handleSubmit} className="flex-1 px-4 py-2.5 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors">
                  {t("addContact")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Verify Contact Modal */}
      {verifyContactId && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full">
            <div className="p-6 border-b border-gray-200">
              <h2 className="text-xl font-bold text-gray-900">{t("verifyContact")}</h2>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-gray-600">{t("verifyInstruction")}</p>
              <input value={verifyCode} onChange={e => onVerifyCodeChange(e.target.value)} placeholder={t("codePlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 text-center text-lg tracking-widest" maxLength={6} />
              <div className="flex gap-3">
                <button onClick={() => onVerifyContact(null)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl font-medium text-gray-700 hover:bg-gray-50 transition-colors">
                  {t("cancel")}
                </button>
                <button onClick={onConfirmVerify} className="flex-1 px-4 py-2.5 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors">
                  {t("verify")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ContactCard({ contact, onVerify }: { contact: TrustedContact; onVerify: (id: string | null) => void }) {
  const t = useTranslations("safety.contacts");

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 hover:shadow-md transition-shadow">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-primary-100 text-primary-600 flex items-center justify-center">
            <UserCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-gray-900">{contact.contactName}</h3>
              {contact.isPrimary && <span className="px-2 py-0.5 text-xs font-medium bg-yellow-100 text-yellow-700 rounded-full">{t("primary")}</span>}
              {contact.verified ? (
                <span className="px-2 py-0.5 text-xs font-medium bg-green-100 text-green-700 rounded-full flex items-center gap-1">
                  <CheckCircle className="w-3 h-3" />
                  {t("verified")}
                </span>
              ) : (
                <button onClick={() => onVerify(contact.id)} className="px-2 py-0.5 text-xs font-medium bg-blue-100 text-blue-700 rounded-full flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  {t("verify")}
                </button>
              )}
            </div>
            <p className="text-sm text-gray-500 mt-1">{contact.relationship}</p>
            <p className="text-sm text-gray-500">{contact.contactPhone}</p>
            {contact.contactEmail && <p className="text-sm text-gray-500">{contact.contactEmail}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

// Dates Tab
function DatesTab({ plans, contacts, onCreatePlan: _onCreatePlan, onActivate, onCheckIn }: {
  plans: DateSafetyPlan[];
  contacts: TrustedContact[];
  onCreatePlan: () => void;
  onActivate: (planId: string) => void;
  onCheckIn: (planId: string) => void;
}) {
  const t = useTranslations("safety.dates");
  const [showModal, setShowModal] = useState(false);
  const [newDateTitle, setNewDateTitle] = useState("");
  const [newDateLocation, setNewDateLocation] = useState("");
  const [newDateTime, setNewDateTime] = useState("");
  const [newDateEndTime, setNewDateEndTime] = useState("");
  const [newDateContacts, setNewDateContacts] = useState<string[]>([]);
  const [newDateCheckIns, setNewDateCheckIns] = useState<string[]>([]);
  const [newDateEmergencyPlan, setNewDateEmergencyPlan] = useState("");
  const [newDateTransport, setNewDateTransport] = useState("");
  const [newDateNotes, setNewDateNotes] = useState("");
  const [newDateMatchId, setNewDateMatchId] = useState("");
  const [checkInTimes, setCheckInTimes] = useState<string[]>([""]);
  const [_newCheckInTime, _setNewCheckInTime] = useState("");

  const handleSubmit = async () => {
    if (!newDateTitle || !newDateLocation || !newDateTime || !newDateEmergencyPlan || newDateContacts.length === 0 || newDateCheckIns.filter(t => t).length === 0) return;
    try {
      await createDateSafetyPlan({
        title: newDateTitle,
        location: newDateLocation,
        meetingTime: newDateTime,
        estimatedEndTime: newDateEndTime || undefined,
        trustedContactIds: newDateContacts,
        checkInTimes: newDateCheckIns.filter(t => t),
        emergencyPlan: newDateEmergencyPlan,
        transportationDetails: newDateTransport || undefined,
        notes: newDateNotes || undefined,
        matchId: newDateMatchId || undefined,
      });
      setShowModal(false);
      resetForm();
    } catch (error) {
      alert("Failed to create date plan: " + (error as Error).message);
    }
  };

  const resetForm = () => {
    setNewDateTitle("");
    setNewDateLocation("");
    setNewDateTime("");
    setNewDateEndTime("");
    setNewDateContacts([]);
    setNewDateCheckIns([]);
    setNewDateEmergencyPlan("");
    setNewDateTransport("");
    setNewDateNotes("");
    setNewDateMatchId("");
    setCheckInTimes([""]);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
          <p className="text-gray-500 mt-1">{t("description")}</p>
        </div>
        <button onClick={() => setShowModal(true)} className="px-4 py-2 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors flex items-center gap-2">
          <Plus className="w-5 h-5" />
          {t("createPlan")}
        </button>
      </div>

      {plans.length === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title={t("empty.title")}
          description={t("empty.description")}
          action={{ label: t("empty.action"), onClick: () => setShowModal(true) }}
        />
      ) : (
        <div className="space-y-4">
          {plans.map(plan => (
            <DatePlanCard key={plan.id} plan={plan} contacts={contacts} onActivate={onActivate} onCheckIn={onCheckIn} />
          ))}
        </div>
      )}

      {/* Create Plan Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-200 flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-900">{t("createPlan")}</h2>
              <button onClick={() => setShowModal(false)} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("title")}</label>
                <input value={newDateTitle} onChange={e => setNewDateTitle(e.target.value)} placeholder={t("titlePlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("location")}</label>
                <input value={newDateLocation} onChange={e => setNewDateLocation(e.target.value)} placeholder={t("locationPlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{t("meetingTime")}</label>
                  <input type="datetime-local" value={newDateTime} onChange={e => setNewDateTime(e.target.value)} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{t("estimatedEndTime")}</label>
                  <input type="datetime-local" value={newDateEndTime} onChange={e => setNewDateEndTime(e.target.value)} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("trustedContacts")}</label>
                <div className="flex flex-wrap gap-2">
                  {contacts.map(c => (
                    <label key={c.id} className="px-3 py-1.5 border rounded-lg text-sm cursor-pointer hover:bg-gray-50 transition-colors">
                      <input type="checkbox" value={c.id} checked={newDateContacts.includes(c.id)} onChange={e => {
                        if (e.target.checked) setNewDateContacts([...newDateContacts, c.id]);
                        else setNewDateContacts(newDateContacts.filter(id => id !== c.id));
                      }} className="mr-2" />
                      {c.contactName} {c.isPrimary && <span className="text-primary-600 ml-1">★</span>}
                    </label>
                  ))}
                </div>
                {newDateContacts.length === 0 && <p className="text-sm text-red-500 mt-1">{t("selectAtLeastOneContact")}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("checkInTimes")}</label>
                <div className="space-y-2">
                  {checkInTimes.map((time, i) => (
                    <div key={i} className="flex gap-2">
                      <input type="datetime-local" value={time} onChange={e => {
                        const newTimes = [...checkInTimes];
                        newTimes[i] = e.target.value;
                        setCheckInTimes(newTimes);
                      }} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
                      {checkInTimes.length > 1 && <button onClick={() => setCheckInTimes(checkInTimes.filter((_, j) => j !== i))} className="p-2 text-red-500 hover:bg-red-50 rounded-lg"><X className="w-5 h-5" /></button>}
                    </div>
                  ))}
                  <button onClick={() => setCheckInTimes([...checkInTimes, ""])} className="w-full px-4 py-2 border-2 border-dashed border-gray-300 rounded-xl text-gray-500 hover:border-primary-300 hover:text-primary-600 transition-colors">
                    <Plus className="w-5 h-5 mx-auto" />
                  </button>
                </div>
                {newDateCheckIns.filter(t => t).length === 0 && <p className="text-sm text-red-500 mt-1">{t("addAtLeastOneCheckIn")}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("emergencyPlan")}</label>
                <textarea value={newDateEmergencyPlan} onChange={e => setNewDateEmergencyPlan(e.target.value)} placeholder={t("emergencyPlanPlaceholder")} rows={3} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("transportation")}</label>
                <input value={newDateTransport} onChange={e => setNewDateTransport(e.target.value)} placeholder={t("transportationPlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("notes")}</label>
                <textarea value={newDateNotes} onChange={e => setNewDateNotes(e.target.value)} placeholder={t("notesPlaceholder")} rows={2} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div className="flex gap-3 pt-4">
                <button onClick={() => setShowModal(false)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl font-medium text-gray-700 hover:bg-gray-50 transition-colors">
                  {t("cancel")}
                </button>
                <button onClick={handleSubmit} className="flex-1 px-4 py-2.5 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors">
                  {t("createPlan")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DatePlanCard({ plan, contacts, onActivate, onCheckIn }: { plan: DateSafetyPlan; contacts: TrustedContact[]; onActivate: (planId: string) => void; onCheckIn: (planId: string) => void }) {
  const t = useTranslations("safety.dates");
  const statusColors = {
    draft: "bg-gray-100 text-gray-700",
    active: "bg-green-100 text-green-700",
    completed: "bg-blue-100 text-blue-700",
    cancelled: "bg-red-100 text-red-700",
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            <h3 className="font-semibold text-gray-900">{plan.title}</h3>
            <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${statusColors[plan.status]}`}>{plan.status}</span>
          </div>
          <p className="text-gray-600 mb-3">{plan.location}</p>
          <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500 mb-3">
            <span className="flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> {new Date(plan.meetingTime).toLocaleDateString()}</span>
            <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {new Date(plan.meetingTime).toLocaleTimeString()}</span>
            {plan.estimatedEndTime && (
              <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {t("until")} {new Date(plan.estimatedEndTime).toLocaleTimeString()}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {plan.trustedContactIds.slice(0, 3).map(id => {
              const contact = contacts.find(c => c.id === id);
              return contact ? (
                <span key={id} className="px-2 py-1 bg-gray-100 text-gray-700 rounded-full text-sm flex items-center gap-1">
                  {contact.contactName} {contact.isPrimary && <span className="text-yellow-500">★</span>}
                </span>
              ) : null;
            })}
            {plan.trustedContactIds.length > 3 && (
              <span className="px-2 py-1 bg-gray-100 text-gray-700 rounded-full text-sm">+{plan.trustedContactIds.length - 3} more</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 ml-4">
          {plan.status === "draft" && (
            <button onClick={() => onActivate(plan.id)} className="px-3 py-1.5 bg-primary-600 text-white rounded-lg text-sm font-medium hover:bg-primary-700 transition-colors">
              {t("activate")}
            </button>
          )}
          {plan.status === "active" && (
            <button onClick={() => onCheckIn(plan.id)} className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition-colors">
              {t("checkIn")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// Reports Tab
function ReportsTab({ reports, onNewReport: _onNewReport }: { reports: SafetyReport[]; onNewReport: () => void }) {
  const t = useTranslations("safety.reports");
  const [showModal, setShowModal] = useState(false);
  const [reportUserId, setReportUserId] = useState("");
  const [reportCategory, setReportCategory] = useState<SafetyReport["category"] | "">("");
  const [reportDescription, setReportDescription] = useState("");
  const [reportEvidence, setReportEvidence] = useState<string[]>([]);
  const [reportMatchId, setReportMatchId] = useState("");
  const [newEvidenceUrl, setNewEvidenceUrl] = useState("");

  const handleSubmit = async () => {
    if (!reportUserId || !reportCategory || !reportDescription) return;
    try {
      await submitSafetyReport(reportUserId, reportCategory as SafetyReport["category"], reportDescription, reportEvidence, reportMatchId || undefined);
      setShowModal(false);
      resetForm();
    } catch (error) {
      alert("Failed to submit report: " + (error as Error).message);
    }
  };

  const resetForm = () => {
    setReportUserId("");
    setReportCategory("");
    setReportDescription("");
    setReportEvidence([]);
    setReportMatchId("");
    setNewEvidenceUrl("");
  };

  const handleAddEvidence = () => {
    if (newEvidenceUrl.trim() && !reportEvidence.includes(newEvidenceUrl.trim())) {
      setReportEvidence([...reportEvidence, newEvidenceUrl.trim()]);
      setNewEvidenceUrl("");
    }
  };

  const statusColors = {
    submitted: "bg-blue-100 text-blue-700",
    under_review: "bg-yellow-100 text-yellow-700",
    action_taken: "bg-green-100 text-green-700",
    dismissed: "bg-gray-100 text-gray-700",
    escalated: "bg-red-100 text-red-700",
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
          <p className="text-gray-500 mt-1">{t("description")}</p>
        </div>
        <button onClick={() => setShowModal(true)} className="px-4 py-2 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors flex items-center gap-2">
          <Plus className="w-5 h-5" />
          {t("newReport")}
        </button>
      </div>

      {reports.length === 0 ? (
        <EmptyState
          icon={Flag}
          title={t("empty.title")}
          description={t("empty.description")}
          action={{ label: t("empty.action"), onClick: () => setShowModal(true) }}
        />
      ) : (
        <div className="space-y-4">
          {reports.map(report => (
            <ReportCard key={report.id} report={report} statusColors={statusColors} />
          ))}
        </div>
      )}

      {/* New Report Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-200 flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-900">{t("newReport")}</h2>
              <button onClick={() => setShowModal(false)} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("reportedUserId")}</label>
                <input value={reportUserId} onChange={e => setReportUserId(e.target.value)} placeholder={t("reportedUserIdPlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("category")}</label>
                <select value={reportCategory} onChange={e => setReportCategory(e.target.value as SafetyReport["category"] | "")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
                  <option value="">{t("selectCategory")}</option>
                  <option value="harassment">{t("categories.harassment")}</option>
                  <option value="inappropriate_content">{t("categories.inappropriate_content")}</option>
                  <option value="spam">{t("categories.spam")}</option>
                  <option value="fake_profile">{t("categories.fake_profile")}</option>
                  <option value="scam">{t("categories.scam")}</option>
                  <option value="threat">{t("categories.threat")}</option>
                  <option value="violence">{t("categories.violence")}</option>
                  <option value="underage">{t("categories.underage")}</option>
                  <option value="other">{t("categories.other")}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("description")}</label>
                <textarea value={reportDescription} onChange={e => setReportDescription(e.target.value)} placeholder={t("descriptionPlaceholder")} rows={3} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("evidence")}</label>
                <div className="flex gap-2 mb-2">
                  <input value={newEvidenceUrl} onChange={e => setNewEvidenceUrl(e.target.value)} placeholder={t("evidencePlaceholder")} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
                  <button onClick={handleAddEvidence} className="px-4 py-2.5 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors">
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {reportEvidence.map((url, i) => (
                    <span key={i} className="px-3 py-1 bg-gray-100 text-gray-700 rounded-full text-sm flex items-center gap-1">
                      <ExternalLink className="w-3 h-3" />
                      {url.slice(0, 30)}...
                      <button onClick={() => setReportEvidence(reportEvidence.filter((_, j) => j !== i))} className="text-gray-400 hover:text-gray-600"><X className="w-3.5 h-3.5" /></button>
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t("matchId")}</label>
                <input value={reportMatchId} onChange={e => setReportMatchId(e.target.value)} placeholder={t("matchIdPlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              </div>
              <div className="flex gap-3 pt-4">
                <button onClick={() => setShowModal(false)} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl font-medium text-gray-700 hover:bg-gray-50 transition-colors">
                  {t("cancel")}
                </button>
                <button onClick={handleSubmit} className="flex-1 px-4 py-2.5 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors">
                  {t("submit")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ReportCard({ report, statusColors }: { report: SafetyReport; statusColors: Record<string, string> }) {
  const _t = useTranslations("safety.reports");

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            <span className="font-medium text-gray-900 capitalize">{report.category.replace("_", " ")}</span>
            <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${statusColors[report.status]}`}>{report.status.replace("_", " ")}</span>
          </div>
          <p className="text-gray-600 mb-2">{report.description}</p>
          <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500">
            <span>{new Date(report.createdAt).toLocaleDateString()}</span>
            {report.matchId && <span>Match: {report.matchId.slice(0, 8)}...</span>}
            {report.evidenceUrls.length > 0 && <span>{report.evidenceUrls.length} evidence</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

// Emergency Tab
function EmergencyTab({ onTrigger }: { onTrigger: (type: EmergencyAlert["triggerType"]) => void }) {
  const t = useTranslations("safety.emergency");

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
        <p className="text-gray-500 mt-1">{t("description")}</p>
      </div>

      {/* SOS Button */}
      <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
        <div className="max-w-md mx-auto">
          <div className="relative mb-8">
            <button
              onClick={() => onTrigger("manual")}
              className="w-48 h-48 mx-auto rounded-full bg-red-600 text-white flex flex-col items-center justify-center shadow-lg hover:bg-red-700 transition-colors animate-pulse"
            >
              <Siren className="w-12 h-12 mb-2" />
              <span className="text-2xl font-bold">SOS</span>
              <span className="text-sm opacity-90">{t("tapForEmergency")}</span>
            </button>
          </div>
          <p className="text-gray-600 mb-6">{t("sosDescription")}</p>

          <div className="grid grid-cols-2 gap-4">
            <EmergencyButton
              icon={AlertTriangle}
              label={t("buttons.manual")}
              onClick={() => onTrigger("manual")}
              color="red"
            />
            <EmergencyButton
              icon={Calendar}
              label={t("buttons.checkinMissed")}
              onClick={() => onTrigger("checkin_missed")}
              color="orange"
            />
            <EmergencyButton
              icon={Siren}
              label={t("buttons.sosButton")}
              onClick={() => onTrigger("sos_button")}
              color="red"
            />
            <EmergencyButton
              icon={MapPin}
              label={t("buttons.locationDeviation")}
              onClick={() => onTrigger("location_deviation")}
              color="blue"
            />
          </div>
        </div>
      </div>

      {/* Emergency Info */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h3 className="font-semibold text-gray-900 mb-4">{t("whatHappens")}</h3>
        <div className="space-y-3">
          <InfoItem icon={Bell} title={t("steps.notifyContacts")} description={t("steps.notifyContactsDesc")} />
          <InfoItem icon={Phone} title={t("steps.smsAndPush")} description={t("steps.smsAndPushDesc")} />
          <InfoItem icon={Shield} title={t("steps.safetyTeam")} description={t("steps.safetyTeamDesc")} />
          <InfoItem icon={MapPin} title={t("steps.locationSharing")} description={t("steps.locationSharingDesc")} />
        </div>
      </div>

      {/* Safety Tips */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h3 className="font-semibold text-gray-900 mb-4">{t("safetyTips")}</h3>
        <div className="grid md:grid-cols-2 gap-4">
          <TipCard icon={UserCheck} title={t("tips.verifyTitle")} description={t("tips.verifyDesc")} />
          <TipCard icon={HeartHandshake} title={t("tips.contactsTitle")} description={t("tips.contactsDesc")} />
          <TipCard icon={CalendarCheck} title={t("tips.planTitle")} description={t("tips.planDesc")} />
          <TipCard icon={Shield} title={t("tips.trustTitle")} description={t("tips.trustDesc")} />
        </div>
      </div>
    </div>
  );
}

function EmergencyButton({ icon: Icon, label, onClick, color }: { icon: React.ComponentType<{ className?: string }>; label: string; onClick: () => void; color: string }) {
  const colors = {
    red: "bg-red-50 border-red-200 text-red-700 hover:bg-red-100",
    orange: "bg-orange-50 border-orange-200 text-orange-700 hover:bg-orange-100",
    blue: "bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100",
  };

  return (
    <button onClick={onClick} className={`p-4 rounded-xl border flex flex-col items-center gap-2 transition-colors ${colors[color as keyof typeof colors]}`}>
      <Icon className="w-6 h-6" />
      <span className="text-sm font-medium">{label}</span>
    </button>
  );
}

function InfoItem({ icon: Icon, title, description }: { icon: React.ComponentType<{ className?: string }>; title: string; description: string }) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="w-5 h-5 text-primary-600 flex-shrink-0 mt-0.5" />
      <div>
        <p className="font-medium text-gray-900">{title}</p>
        <p className="text-sm text-gray-600">{description}</p>
      </div>
    </div>
  );
}

function TipCard({ icon: Icon, title, description }: { icon: React.ComponentType<{ className?: string }>; title: string; description: string }) {
  return (
    <div className="p-4 bg-gray-50 rounded-xl">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-primary-100 text-primary-600 flex items-center justify-center flex-shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <p className="font-medium text-gray-900">{title}</p>
          <p className="text-sm text-gray-600 mt-1">{description}</p>
        </div>
      </div>
    </div>
  );
}

// Empty State
function EmptyState({ icon: Icon, title, description, action }: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: { label: string; href?: string; onClick?: () => void };
}) {
  return (
    <div className="text-center py-12">
      <Icon className="w-16 h-16 text-gray-300 mx-auto mb-4" />
      <h3 className="text-lg font-medium text-gray-900 mb-2">{title}</h3>
      <p className="text-gray-500 mb-6 max-w-md mx-auto">{description}</p>
      {action && (
        action.href ? (
          <a href={action.href} onClick={action.onClick} className="inline-flex items-center gap-2 px-4 py-2 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors">
            {action.label}
            <ArrowRight className="w-4 h-4" />
          </a>
        ) : (
          <button onClick={action.onClick} className="inline-flex items-center gap-2 px-4 py-2 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors">
            {action.label}
            <ArrowRight className="w-4 h-4" />
          </button>
        )
      )}
    </div>
  );
}

// Activity Item
function ActivityItem({ icon: Icon, title, status, time }: { icon: React.ComponentType<{ className?: string }>; title: string; status: string; time: string }) {
  const statusColors = {
    pending: "bg-yellow-100 text-yellow-700",
    in_review: "bg-blue-100 text-blue-700",
    approved: "bg-green-100 text-green-700",
    rejected: "bg-red-100 text-red-700",
  };

  return (
    <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
      <div className="w-8 h-8 rounded-lg bg-primary-100 text-primary-600 flex items-center justify-center flex-shrink-0">
        <Icon className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-medium text-gray-900 truncate">{title}</p>
        <p className="text-sm text-gray-500">{new Date(time).toLocaleDateString()}</p>
      </div>
      <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${statusColors[status as keyof typeof statusColors] || "bg-gray-100 text-gray-700"}`}>
        {status.replace("_", " ")}
      </span>
    </div>
  );
}

function StatCard({ title, value, icon: Icon, color, suffix = "" }: { title: string; value: number; icon: React.ComponentType<{ className?: string }>; color: string; suffix?: string }) {
  const colors = {
    blue: "bg-blue-50 text-blue-600 border-blue-100",
    green: "bg-green-50 text-green-600 border-green-100",
    purple: "bg-purple-50 text-purple-600 border-purple-100",
    orange: "bg-orange-50 text-orange-600 border-orange-100",
  };

  return (
    <div className={`p-4 rounded-xl border ${colors[color as keyof typeof colors]} hover:shadow-md transition-shadow`}>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-gray-600">{title}</p>
          <p className="text-2xl font-bold mt-1">{value}{suffix}</p>
        </div>
        <Icon className="w-8 h-8" />
      </div>
    </div>
  );
}

function QuickAction({ icon: Icon, label, href, onClick }: { icon: React.ComponentType<{ className?: string }>; label: string; href?: string; onClick?: () => void }) {
  const handleClick = () => {
    if (onClick) onClick();
    else if (href) window.location.href = href;
  };

  return (
    <button onClick={handleClick} className="p-4 bg-white border border-gray-200 rounded-xl hover:shadow-md hover:border-primary-300 transition-all text-left">
      <div className="flex items-center gap-3">
        <Icon className="w-6 h-6 text-primary-600" />
        <span className="font-medium text-gray-900">{label}</span>
      </div>
    </button>
  );
}