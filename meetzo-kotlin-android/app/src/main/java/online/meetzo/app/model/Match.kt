package online.meetzo.app.model

/**
 * Match data model representing a potential or confirmed match.
 */
data class Match(
    val id: String,
    val users: Pair<String, String>,
    val createdAt: String,
    val lastMessageAt: String? = null,
    val lastMessage: String? = null,
    val unreadBy: List<String> = emptyList(),
    val hiddenBy: List<String> = emptyList(),
    val viaSuperLike: Boolean = false
)

/**
 * Like data model.
 */
data class Like(
    val id: String,
    val fromUid: String,
    val toUid: String,
    val createdAt: String,
    val isSuperLike: Boolean = false
)

/**
 * Swipe action data model.
 */
data class SwipeAction(
    val swiperUid: String,
    val targetUid: String,
    val action: SwipeType,
    val createdAt: String
)

enum class SwipeType {
    LIKE, PASS, SUPER_LIKE
}

/**
 * Chat message data model.
 */
data class ChatMessage(
    val id: String,
    val matchId: String,
    val senderUid: String,
    val content: String,
    val timestamp: String,
    val read: Boolean = false,
    val status: MessageDeliveryStatus? = null,
    val edited: Boolean = false,
    val deletedBy: List<String>? = null,
    val replyTo: String? = null,
    val reactions: Map<String, String>? = null
)

enum class MessageDeliveryStatus {
    SENDING, SENT, DELIVERED, FAILED
}

/**
 * History row from the chat history API.
 */
data class HistoryRow(
    val id: String,
    val senderUid: String,
    val content: String,
    val timestamp: String,
    val read: Boolean,
    val edited: Boolean,
    val deletedBy: List<String>? = null,
    val replyTo: String? = null,
    val reactions: Map<String, String>? = null
)

/**
 * Blocked user data model.
 */
data class BlockedUser(
    val uid: String,
    val fullName: String,
    val photo: String? = null,
    val blockedAt: String
)

/**
 * Compliment data model.
 */
data class ComplimentRecord(
    val id: String,
    val fromUid: String,
    val toUid: String,
    val text: String,
    val createdAt: String,
    val sent: Boolean
)