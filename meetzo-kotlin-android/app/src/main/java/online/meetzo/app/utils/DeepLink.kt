package online.meetzo.app.utils

import java.net.URI

const val PLAY_STORE_APP_URL =
    "https://play.google.com/store/apps/details?id=online.meetzo.app&pcampaignid=web_share"

/**
 * A destination requested by a notification tap or an external deep link.
 */
sealed interface DeepLinkTarget {
    data class Chat(val matchId: String) : DeepLinkTarget
    data class PublicProfile(val uid: String) : DeepLinkTarget
    data class EventCheckin(val eventId: String?, val token: String?) : DeepLinkTarget
    data class SafetyPlanShare(val token: String) : DeepLinkTarget
    data class TrustedContactInvite(val token: String) : DeepLinkTarget
    data object SafetyPlan : DeepLinkTarget
    data object TrustedContacts : DeepLinkTarget
    data object Matches : DeepLinkTarget
    data object Activity : DeepLinkTarget
    data object Saved : DeepLinkTarget
    data object Moments : DeepLinkTarget
    data object Chats : DeepLinkTarget
    data object Discovery : DeepLinkTarget
    data object Profile : DeepLinkTarget
    data object ProfileCoach : DeepLinkTarget
    data object Settings : DeepLinkTarget
    data object Gifts : DeepLinkTarget
    data object Events : DeepLinkTarget
    data object Couple : DeepLinkTarget
    data object CoupleRankings : DeepLinkTarget
    data object Relationship : DeepLinkTarget
    data object ConnectionIntelligence : DeepLinkTarget
    data object Travel : DeepLinkTarget
    data object Meetups : DeepLinkTarget
    data object Gamification : DeepLinkTarget
    data object Loyalty : DeepLinkTarget
    data object Referral : DeepLinkTarget
    data object Premium : DeepLinkTarget
    data object Purchases : DeepLinkTarget
    data object Notifications : DeepLinkTarget
    data object PrivacyControls : DeepLinkTarget
    data object Accessibility : DeepLinkTarget
    data object DataExport : DeepLinkTarget
    data object SpotlightAnalytics : DeepLinkTarget
    data object Support : DeepLinkTarget
    data object Appeal : DeepLinkTarget
    data object Integrations : DeepLinkTarget
    data object Wellness : DeepLinkTarget
    data object Safety : DeepLinkTarget
    data object Admin : DeepLinkTarget
    data object AiCoach : DeepLinkTarget
    data object SocialProof : DeepLinkTarget
    data object VirtualEvents : DeepLinkTarget
    data object Marketplace : DeepLinkTarget
    data object GroupChats : DeepLinkTarget
    data object Debrief : DeepLinkTarget
    data object Capsules : DeepLinkTarget
    data object Community : DeepLinkTarget
    data class CommunityGroups(val groupId: String? = null) : DeepLinkTarget
    data object Mentorship : DeepLinkTarget
    data object Questions : DeepLinkTarget
    data object ActivityLog : DeepLinkTarget
    data object RateLimits : DeepLinkTarget
    data class GoogleOAuthCallback(val code: String?, val error: String?) : DeepLinkTarget
    data class Legal(val slug: String) : DeepLinkTarget
}

/**
 * Parses notification intents and `meetzo://` / `https://meetzo.online` links
 * into a [DeepLinkTarget]. Kept free of Android APIs for JVM unit tests.
 */
object DeepLinkParser {

    private val WEB_HOSTS = setOf("meetzo.online", "www.meetzo.online")
    private const val APP_SCHEME = "meetzo"
    private const val APP_HOST = "app"
    private val LOCALE_CODES = setOf(
        "en", "hi", "es", "fr", "de", "pt", "it", "ru", "ar", "zh",
        "ja", "ko", "tr", "id", "vi", "th", "bn", "ta", "te", "ur"
    )

    fun fromIntent(action: String?, matchId: String?, uriString: String?): DeepLinkTarget? {
        val fromAction = when (action) {
            "OPEN_CHAT" ->
                if (!matchId.isNullOrBlank()) DeepLinkTarget.Chat(matchId) else DeepLinkTarget.Chats
            "OPEN_MATCH" -> DeepLinkTarget.Matches
            "OPEN_GIFTS" -> DeepLinkTarget.Gifts
            "OPEN_EVENTS" -> DeepLinkTarget.Events
            "OPEN_SAFETY" -> DeepLinkTarget.Safety
            "OPEN_NOTIFICATIONS" -> DeepLinkTarget.Notifications
            else -> null
        }
        if (fromAction != null) return fromAction
        return uriString?.let { fromUri(it) }
    }

    fun fromUri(raw: String): DeepLinkTarget? {
        val parsed = try {
            URI(raw.trim())
        } catch (_: Exception) {
            return null
        }
        val uri = if (parsed.scheme == null && parsed.rawAuthority == null) {
            val relative = raw.trim().trimStart('/')
            if (relative.isBlank()) return null
            try {
                URI("https://meetzo.online/$relative")
            } catch (_: Exception) {
                return null
            }
        } else {
            parsed
        }
        val host = uri.host ?: return null
        if (uri.scheme == "online.meetzo.app" && host == "auth") {
            val q = parseQuery(uri.rawQuery)
            return DeepLinkTarget.GoogleOAuthCallback(
                code = q["meetzo_oauth_code"]?.takeIf { it.isNotBlank() },
                error = q["error"]?.takeIf { it.isNotBlank() }
            )
        }
        val isWeb = uri.scheme == "https" && host in WEB_HOSTS
        val isApp = uri.scheme == APP_SCHEME && (host == APP_HOST || host == "profile" || host == "chat")
        if (!isWeb && !isApp) return null

        val query = parseQuery(uri.rawQuery)

        // Handle meetzo://profile/{uid}
        if (isApp && host == "profile") {
            val uid = uri.path?.trim('/')?.takeIf { it.isNotBlank() }
            return uid?.let { DeepLinkTarget.PublicProfile(it) } ?: DeepLinkTarget.Profile
        }
        if (isApp && host == "chat") {
            val matchId = uri.path?.trim('/')?.takeIf { it.isNotBlank() }
                ?: query["match"]?.takeIf { it.isNotBlank() }
                ?: query["matchId"]?.takeIf { it.isNotBlank() }
            return matchId?.let { DeepLinkTarget.Chat(it) } ?: DeepLinkTarget.Chats
        }

        val rawSegments = uri.path?.split('/')?.filter { it.isNotBlank() } ?: emptyList()
        val segments = if (rawSegments.firstOrNull() in LOCALE_CODES) rawSegments.drop(1) else rawSegments

        if (segments.isEmpty()) {
            query["ref"]?.takeIf { it.isNotBlank() }?.let { return DeepLinkTarget.Referral }
            query["profile"]?.takeIf { it.isNotBlank() }?.let { return DeepLinkTarget.PublicProfile(it) }
            return DeepLinkTarget.Discovery
        }

        return when (segments[0]) {
            "auth" -> if (!query["ref"].isNullOrBlank() || !query["code"].isNullOrBlank()) DeepLinkTarget.Referral else DeepLinkTarget.Discovery
            "chat", "messages" -> {
                if (query["safetyPlan"] == "1") {
                    DeepLinkTarget.SafetyPlan
                } else {
                    val id = segments.getOrNull(1)
                        ?: query["match"]
                        ?: query["matchId"]
                        ?: query["match_id"]
                    if (!id.isNullOrBlank()) DeepLinkTarget.Chat(id) else DeepLinkTarget.Chats
                }
            }
            "matches" -> DeepLinkTarget.Matches
            "activity", "likes", "like", "requests" -> DeepLinkTarget.Activity
            "saved" -> DeepLinkTarget.Saved
            "wallet" -> DeepLinkTarget.Gamification
            "moments", "stories" -> DeepLinkTarget.Moments
            "discover", "discovery" -> DeepLinkTarget.Discovery
            "profile" -> when (segments.getOrNull(1)) {
                "coach" -> DeepLinkTarget.ProfileCoach
                null -> query["uid"]?.takeIf { it.isNotBlank() }?.let { DeepLinkTarget.PublicProfile(it) }
                    ?: DeepLinkTarget.Profile
                else -> DeepLinkTarget.PublicProfile(segments[1])
            }
            "couple" -> if (segments.getOrNull(1) == "rankings") DeepLinkTarget.CoupleRankings else DeepLinkTarget.Couple
            "relationship" -> DeepLinkTarget.Relationship
            "connection-intelligence" -> DeepLinkTarget.ConnectionIntelligence
            "travel" -> DeepLinkTarget.Travel
            "events" -> if (segments.getOrNull(1) == "checkin") {
                DeepLinkTarget.EventCheckin(query["event"] ?: query["eventId"], query["token"])
            } else {
                DeepLinkTarget.Events
            }
            "dates", "meetups" -> DeepLinkTarget.Meetups
            "gamification" -> DeepLinkTarget.Gamification
            "loyalty" -> DeepLinkTarget.Loyalty
            "referral" -> DeepLinkTarget.Referral
            "premium" -> DeepLinkTarget.Premium
            "purchases" -> DeepLinkTarget.Purchases
            "notifications" -> DeepLinkTarget.Notifications
            "privacy" -> if (segments.getOrNull(1) == "controls") DeepLinkTarget.PrivacyControls else DeepLinkTarget.Legal("privacy")
            "accessibility" -> DeepLinkTarget.Accessibility
            "settings" -> when (segments.getOrNull(1)) {
                "data-export" -> DeepLinkTarget.DataExport
                "spotlight-analytics" -> DeepLinkTarget.SpotlightAnalytics
                "activity-log", "activity" -> DeepLinkTarget.ActivityLog
                "rate-limits", "limits" -> DeepLinkTarget.RateLimits
                else -> DeepLinkTarget.Settings
            }
            "ai-coach", "coach" -> DeepLinkTarget.AiCoach
            "social-proof" -> DeepLinkTarget.SocialProof
            "virtual-events" -> DeepLinkTarget.VirtualEvents
            "virtual-shop" -> DeepLinkTarget.Gamification
            "marketplace" -> DeepLinkTarget.Marketplace
            "group-chats" -> DeepLinkTarget.GroupChats
            "groups" -> DeepLinkTarget.CommunityGroups(query["groupId"])
            "debrief" -> DeepLinkTarget.Debrief
            "capsules" -> DeepLinkTarget.Capsules
            "community", "communities" -> if (segments.getOrNull(1) == "groups") {
                DeepLinkTarget.CommunityGroups(query["groupId"])
            } else {
                DeepLinkTarget.Community
            }
            "mentorship" -> DeepLinkTarget.Mentorship
            "questions" -> DeepLinkTarget.Questions
            "support" -> DeepLinkTarget.Support
            "appeal" -> DeepLinkTarget.Appeal
            "integrations" -> DeepLinkTarget.Integrations
            "wellness" -> DeepLinkTarget.Wellness
            "safety" -> when (segments.getOrNull(1)) {
                "plan" -> query["token"]?.takeIf { it.isNotBlank() }?.let { DeepLinkTarget.SafetyPlanShare(it) }
                    ?: DeepLinkTarget.SafetyPlan
                "trusted-contact" -> query["token"]?.takeIf { it.isNotBlank() }?.let { DeepLinkTarget.TrustedContactInvite(it) }
                    ?: DeepLinkTarget.TrustedContacts
                else -> DeepLinkTarget.Safety
            }
            "gifts" -> DeepLinkTarget.Gifts
            "admin" -> DeepLinkTarget.Admin
            "terms", "cookies", "refund", "data-deletion", "guidelines", "child-safety" ->
                DeepLinkTarget.Legal(segments[0])
            else -> null
        }
    }

    private fun parseQuery(rawQuery: String?): Map<String, String> {
        if (rawQuery.isNullOrBlank()) return emptyMap()
        return rawQuery.split('&').mapNotNull { part ->
            val idx = part.indexOf('=')
            if (idx <= 0) null
            else part.substring(0, idx) to java.net.URLDecoder.decode(part.substring(idx + 1), "UTF-8")
        }.toMap()
    }
}
