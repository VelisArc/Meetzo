package online.meetzo.app.utils

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DeepLinkParserTest {

    @Test
    fun `chat notification intent resolves to chat`() {
        val target = DeepLinkParser.fromIntent("OPEN_CHAT", "match-42", null)
        assertEquals(DeepLinkTarget.Chat("match-42"), target)
    }

    @Test
    fun `chat intent without match id opens chat list`() {
        val target = DeepLinkParser.fromIntent("OPEN_CHAT", null, null)
        assertEquals(DeepLinkTarget.Chats, target)
    }

    @Test
    fun `match intent opens matches`() {
        assertEquals(DeepLinkTarget.Matches, DeepLinkParser.fromIntent("OPEN_MATCH", "m1", null))
    }

    @Test
    fun `gift and event intents resolve`() {
        assertEquals(DeepLinkTarget.Gifts, DeepLinkParser.fromIntent("OPEN_GIFTS", null, null))
        assertEquals(DeepLinkTarget.Events, DeepLinkParser.fromIntent("OPEN_EVENTS", null, null))
    }

    @Test
    fun `web chat link resolves to chat`() {
        assertEquals(
            DeepLinkTarget.Chat("abc"),
            DeepLinkParser.fromIntent(null, null, "https://meetzo.online/chat/abc")
        )
    }

    @Test
    fun `app scheme link resolves to settings`() {
        assertEquals(DeepLinkTarget.Settings, DeepLinkParser.fromUri("meetzo://app/settings"))
    }

    @Test
    fun `bare web link resolves to discovery`() {
        assertEquals(DeepLinkTarget.Discovery, DeepLinkParser.fromUri("https://meetzo.online"))
    }

    @Test
    fun `foreign host is ignored`() {
        assertNull(DeepLinkParser.fromUri("https://example.com/chat/1"))
    }

    @Test
    fun `unknown path is ignored`() {
        assertNull(DeepLinkParser.fromUri("https://meetzo.online/unknown"))
    }

    @Test
    fun `malformed link is ignored`() {
        assertNull(DeepLinkParser.fromUri("not a uri"))
    }

    @Test
    fun `localized and query deep links resolve`() {
        assertEquals(DeepLinkTarget.Moments, DeepLinkParser.fromUri("https://meetzo.online/hi/moments"))
        assertEquals(DeepLinkTarget.PrivacyControls, DeepLinkParser.fromUri("https://meetzo.online/en/privacy/controls"))
        assertEquals(DeepLinkTarget.CoupleRankings, DeepLinkParser.fromUri("https://meetzo.online/couple/rankings"))
        assertEquals(DeepLinkTarget.PublicProfile("u99"), DeepLinkParser.fromUri("https://meetzo.online/?profile=u99"))
        assertEquals(
            DeepLinkTarget.TrustedContactInvite("tok_123"),
            DeepLinkParser.fromUri("https://meetzo.online/safety/trusted-contact?token=tok_123")
        )
        assertEquals(DeepLinkTarget.Admin, DeepLinkParser.fromUri("https://meetzo.online/admin"))
        assertEquals(DeepLinkTarget.Accessibility, DeepLinkParser.fromUri("https://meetzo.online/accessibility"))
        assertEquals(DeepLinkTarget.Legal("child-safety"), DeepLinkParser.fromUri("https://meetzo.online/child-safety"))
        assertEquals(
            DeepLinkTarget.GoogleOAuthCallback(code = "oauth_abc_123", error = null),
            DeepLinkParser.fromUri("online.meetzo.app://auth/callback?meetzo_oauth_code=oauth_abc_123")
        )
    }
}
