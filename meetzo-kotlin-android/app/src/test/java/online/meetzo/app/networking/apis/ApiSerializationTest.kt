package online.meetzo.app.networking.apis

import kotlinx.serialization.json.Json
import online.meetzo.app.model.AIContentModels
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
    fun `group chat decodes settings used by call controls`() {
        val chat = json.decodeFromString<GroupChatDto>(
            """{"id":"gc_1","name":"Friends","settings":{"allowInvites":false,"allowVoice":false,"allowPolls":true,"ephemeralDuration":3600}}"""
        )
        assertFalse(chat.settings.allowInvites)
        assertFalse(chat.settings.allowVoice)
        assertTrue(chat.settings.allowPolls)
        assertEquals(3600, chat.settings.ephemeralDuration)
    }

    @Test
    fun `call signal request encodes nested WebRTC payload`() {
        val req = online.meetzo.app.networking.models.CallSignalRequest(
            toUid = "bob",
            signalType = "ice-candidate",
            payload = kotlinx.serialization.json.buildJsonObject {
                put("candidate", kotlinx.serialization.json.buildJsonObject {
                    put("candidate", kotlinx.serialization.json.JsonPrimitive("candidate:1 1 UDP 2122252543 192.0.2.1 50000 typ host"))
                    put("sdpMLineIndex", kotlinx.serialization.json.JsonPrimitive(0))
                })
            }
        )
        val encoded = json.encodeToString(online.meetzo.app.networking.models.CallSignalRequest.serializer(), req)
        val decoded = json.decodeFromString<online.meetzo.app.networking.models.CallSignalRequest>(encoded)
        assertEquals("ice-candidate", decoded.signalType)
        assertEquals("bob", decoded.toUid)
        assertTrue(encoded.contains("\"sdpMLineIndex\":0"))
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

    @Test
    fun `gamification achievements shop story studio viewers safety and like state decode server shapes`() {
        val dashboardRaw = """
            {
              "achievements": [
                {
                  "id": "ach_1",
                  "key": "first_chat",
                  "name": "Icebreaker",
                  "description": "Start a rich conversation.",
                  "category": "chat",
                  "tier": "bronze",
                  "icon": "message",
                  "isActive": 1,
                  "xp_reward": 50,
                  "earned": {"earnedAt": "2026-12-10T10:00:00Z", "progress": 100}
                }
              ]
            }
        """.trimIndent()
        val achs = json.decodeFromString<AchievementsResponse>(dashboardRaw)
        assertEquals(1, achs.achievements.size)
        val ach = achs.achievements.first()
        assertEquals("bronze", ach.tier)
        assertTrue(ach.isActive)
        assertEquals("2026-12-10T10:00:00Z", ach.resolvedEarnedAt)
        assertEquals(50, ach.resolvedXpReward)

        val shopRaw = """
            {
              "items": [
                {
                  "id": "boost_2h",
                  "key": "boost_2h",
                  "name": "Two-hour profile boost",
                  "icon": "sparkles",
                  "coinPrice": 100,
                  "category": "boost",
                  "purchase": {"quantity": 2}
                }
              ]
            }
        """.trimIndent()
        val shop = json.decodeFromString<ShopResponse>(shopRaw)
        assertEquals(1, shop.items.size)
        assertEquals(100, shop.items.first().resolvedPriceCoins)
        assertEquals(2, shop.items.first().resolvedPurchasedQuantity)

        val storyOk = json.decodeFromString<AIContentModels.OkResponse>("""{"story":{"id":"st_99","visibility":"matches"}}""")
        assertTrue(storyOk.ok)

        val viewers = json.decodeFromString<StoryViewsResponse>(
            """{"views":[{"viewer_uid":"u2","viewer_name":"Dixita","viewer_verified":"unverified","viewed_at":"2026-12-10T09:00:00Z"},{"viewer_uid":"u3","viewer_name":"Aarav","viewer_verified":"verified","viewed_at":"2026-12-10T09:05:00Z"}]}"""
        )
        assertFalse(viewers.views[0].viewerVerified)
        assertTrue(viewers.views[1].viewerVerified)

        val contact = json.decodeFromString<EmergencyContactDto>(
            """{"id":"ec_1","name":"Mom","phone":"9999999999","can_receive_location":1,"can_receive_sos_alerts":0,"is_verified":1}"""
        )
        assertTrue(contact.canReceiveLocation)
        assertFalse(contact.canReceiveSosAlerts)
        assertTrue(contact.isVerified)

        val likeState = json.decodeFromString<LikeStateResponse>(
            """{"iLiked":true,"likedMe":true,"superLike":false,"matched":true,"matchId":"m_42"}"""
        )
        assertTrue(likeState.matched)
        assertEquals("m_42", likeState.matchId)

        val likeAct = json.decodeFromString<LikeActivity>("""{"id":123,"fromUid":"u2","toUid":"u1","isSuperLike":false}""")
        assertEquals("123", likeAct.id)
    }
}
