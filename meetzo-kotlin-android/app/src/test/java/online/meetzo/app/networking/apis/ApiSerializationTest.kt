package online.meetzo.app.networking.apis

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ApiSerializationTest {

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    @Test
    fun `auth user decodes backend fullName and profile metadata`() {
        val raw = """
            {
              "ok": true,
              "user": {
                "uid": "u_1",
                "email": "a@meetzo.online",
                "name": "Aarav",
                "picture": "https://cdn.meetzo.online/p.jpg",
                "provider": "google",
                "emailVerified": true
              },
              "accessToken": "acc_1",
              "refreshToken": "ref_1"
            }
        """.trimIndent()
        val parsed = json.decodeFromString<AuthResponse>(raw)
        assertTrue(parsed.ok)
        assertEquals("u_1", parsed.user?.uid)
        assertEquals("Aarav", parsed.user?.name)
        assertEquals("google", parsed.user?.provider)
        assertEquals("acc_1", parsed.accessToken)
    }

    @Test
    fun `prompt resolves promptText and text aliases uniformly`() {
        val fromText = json.decodeFromString<Prompt>("""{"id":"p1","category":"fun","text":"Sunday habit?"}""")
        val fromPrompt = json.decodeFromString<Prompt>("""{"id":"p2","category":"fun","promptText":"Dream trip?"}""")
        assertEquals("Sunday habit?", fromText.resolvedText)
        assertEquals("Dream trip?", fromPrompt.resolvedText)
    }

    @Test
    fun `notifications response unifies items and notifications payloads`() {
        val raw = """
            {
              "notifications": [
                {"id": "n1", "type": "match", "title": "New Match", "readAt": null, "url": "/chat/m1"},
                {"id": "n2", "type": "like", "title": "New Like", "readAt": "2026-01-01T00:00:00Z"}
              ],
              "unreadCount": 1
            }
        """.trimIndent()
        val resp = json.decodeFromString<NotificationsResponse>(raw)
        assertEquals(2, resp.resolvedItems.size)
        assertFalse(resp.resolvedItems[0].isRead)
        assertTrue(resp.resolvedItems[1].isRead)
        assertEquals("/chat/m1", resp.resolvedItems[0].url)
    }

    @Test
    fun `search messages response resolves messages or results list`() {
        val raw = """{"results":[{"id":"msg1","matchId":"m1","senderUid":"u1","content":"Hello","createdAt":"2026-01-01T00:00:00Z"}]}"""
        val resp = json.decodeFromString<SearchMessagesResponse>(raw)
        assertEquals(1, resp.resolvedResults.size)
        assertEquals("Hello", resp.resolvedResults.first().content)
    }

    @Test
    fun `referral program decodes trial fields cleanly`() {
        val raw = """{"eligible":true,"referralCode":"MEET99","requiredInvites":3,"qualifiedCount":3,"trialActive":true,"trialExpiresAt":"2026-05-01T00:00:00Z","trialDays":7,"needsCelebration":true}"""
        val resp = json.decodeFromString<ReferralProgramResponse>(raw)
        assertTrue(resp.eligible)
        assertTrue(resp.trialActive)
        assertTrue(resp.needsCelebration)
        assertEquals("MEET99", resp.referralCode)
    }

    @Test
    fun `icebreakers response handles array context cleanly`() {
        val raw = """{"icebreakers":[{"id":"ib1","text":"Tea or coffee?","category":"light","intimacy":1}],"context":["music","travel"],"intimacy":1,"maxIntimacy":5}"""
        val resp = json.decodeFromString<IcebreakersListResponse>(raw)
        assertEquals(1, resp.icebreakers.size)
        assertEquals("Tea or coffee?", resp.icebreakers.first().text)
    }

    @Test
    fun `ai insights handles nested suggestions object cleanly`() {
        val raw = """{"suggestions":{"suggestions":[{"type":"add_prompt","reason":"Add one prompt to stand out","confidence":0.9,"priority":1}]}}"""
        val resp = json.decodeFromString<AiInsightsResponse>(raw)
        assertEquals(1, resp.allItems.size)
        assertEquals("Add one prompt to stand out", resp.allItems.first().resolvedDescription)
    }

    @Test
    fun `moments story decodes textOverlays stickers and protected media cleanly`() {
        val raw = """
            {
              "stories": [
                {
                  "id": "st_1",
                  "uid": "u_2",
                  "media_url": "/api/stories/st_1/media",
                  "media_type": "video",
                  "duration_seconds": 14.5,
                  "caption": "Sunset",
                  "visibility": "close_friends",
                  "textOverlays": [{"text":"Hello","x":50,"y":40,"color":"#FFFFFF","font":"pill","size":"lg"}],
                  "stickers": [{"stickerId":"fire","x":25,"y":70,"scale":1.4,"rotation":12}],
                  "viewed": false
                }
              ]
            }
        """.trimIndent()
        val resp = json.decodeFromString<StoriesResponse>(raw)
        assertEquals(1, resp.stories.size)
        val story = resp.stories.first()
        assertEquals("/api/stories/st_1/media", story.mediaUrl)
        assertEquals(1, story.textOverlays.size)
        assertEquals("pill", story.textOverlays.first().font)
        assertEquals(1, story.stickers.size)
        assertEquals("fire", story.stickers.first().stickerId)
        assertFalse(story.isViewed)
    }

    @Test
    fun `admin check, 2fa challenge, group member verified, spotlight, streaks and accessibility decode server shapes`() {
        val admin = json.decodeFromString<AdminCheckResponse>("""{"admin":true,"role":"super_admin"}""")
        assertTrue(admin.isAdmin)
        assertEquals("super_admin", admin.role)

        val twoFa = json.decodeFromString<AuthResponse>("""{"twoFactorRequired":true,"challenge":"ch_1","expiresInSeconds":300}""")
        assertTrue(twoFa.twoFactorRequired)
        assertEquals("ch_1", twoFa.challenge)

        val member = json.decodeFromString<GroupChatMemberProfileDto>("""{"uid":"u1","fullName":"Maya","verified":"verified"}""")
        assertTrue(member.isVerified)

        val spotlight = json.decodeFromString<SpotlightStatusResponse>("""{"active":{"id":"sp_1","duration_min":30},"coins":120}""")
        assertTrue(spotlight.active)
        assertEquals(120, spotlight.coins)

        val streaks = json.decodeFromString<StreaksResponse>("""{"streaks":{"uid":"u1","login_streak":7,"last_login_date":"2026-12-09"},"currentStreak":7}""")
        assertEquals(7, streaks.streaks["login_streak"])

        val acc = json.decodeFromString<AccessibilityPrefsDto>("""{"high_contrast_mode":1,"reduced_motion":0,"font_scale":1.2,"color_blind_mode":"protanopia"}""")
        assertTrue(acc.highContrast)
        assertFalse(acc.reducedMotion)
        assertTrue(acc.largeText)
        assertEquals("protanopia", acc.colorBlindMode)

        val health = json.decodeFromString<RelationshipHealthResponse>("""{"score":84,"summary":{"status":"strong","totalAssessments":3}}""")
        assertEquals(84, health.score)
        assertTrue(health.summary.contains("strong"))
    }
}
