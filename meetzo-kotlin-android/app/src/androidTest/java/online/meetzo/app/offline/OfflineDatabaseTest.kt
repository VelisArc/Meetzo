package online.meetzo.app.offline

import androidx.arch.core.executor.testing.InstantTaskExecutorRule
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.TimeUnit

@ExperimentalCoroutinesApi
@RunWith(AndroidJUnit4::class)
class OfflineDatabaseTest {

    @get:Rule
    val instantTaskExecutorRule = InstantTaskExecutorRule()

    private var database: OfflineDatabase? = null
    private val testDispatcher = UnconfinedTestDispatcher()
    private val testScope = TestScope(testDispatcher)

    @Before
    fun setup() {
        val context = ApplicationProvider.getApplicationContext()
        database = Room.inMemoryDatabaseBuilder(context, OfflineDatabase::class.java)
            .allowMainThreadQueries()
            .build()
    }

    @After
    fun teardown() {
        database?.close()
    }

    @Test
    fun testUserProfileInsertAndRetrieve() = testScope.runTest {
        val dao = database!!.userProfileDao()
        
        val profile = OfflineUserProfile(
            uid = "test_uid_123",
            fullName = "Test User",
            age = 25,
            gender = "female",
            lookingFor = "male",
            ageMin = 22,
            ageMax = 35,
            bio = "Test bio",
            location = "US",
            city = "New York",
            country = "US",
            latitude = 40.7128,
            longitude = -74.0060,
            height = 170,
            occupation = "Engineer",
            education = "Masters",
            verified = "verified",
            verifiedPhotoUrl = null,
            incognito = false,
            photos = "[\"photo1.jpg\", \"photo2.jpg\"]",
            interests = "[\"hiking\", \"reading\"]",
            languages = "[\"english\", \"spanish\"]",
            favorites = "[\"coffee\", \"books\"]",
            notificationPrefs = "{\"likes\": true, \"messages\": true}",
            smoking = "never",
            drinking = "socially",
            exercise = "often",
            diet = "vegetarian",
            chronotype = "morning",
            kids = "want_someday",
            politics = "moderate",
            religion = "spiritual",
            ethnicity = "mixed",
            zodiac = "leo",
            planTier = "premium",
            premiumStatus = "active",
            premiumExpiresAt = "2025-12-31T23:59:59Z",
            boostActive = false,
            boostExpiresAt = null,
            moderationStatus = "clear",
            likesRemaining = 50,
            dailyLikesReset = "2025-01-15T00:00:00Z",
            superLikesRemaining = 5,
            superLikesReset = "2025-01-15T00:00:00Z",
            complimentsRemaining = 3,
            lastSeenAt = "2025-01-15T10:00:00Z",
            locale = "en",
            icebreakerQuestion = "What's your favorite book?",
            icebreakerAnswer = "Dune",
            promptAnswers = "[{\"question\": \"Q1\", \"answer\": \"A1\"}]",
            createdAt = "2024-01-01T00:00:00Z",
            updatedAt = "2025-01-15T10:00:00Z",
            syncedAt = System.currentTimeMillis(),
            isDirty = false,
            localVersion = System.currentTimeMillis()
        )

        dao.insert(profile)
        
        val retrieved = dao.getByUid("test_uid_123")
        assertNotNull(retrieved)
        assertEquals("test_uid_123", retrieved?.uid)
        assertEquals("Test User", retrieved?.fullName)
        assertEquals(25, retrieved?.age)
        assertEquals("female", retrieved?.gender)
    }

    @Test
    fun testMatchInsertAndRetrieve() = testScope.runTest {
        val dao = database!!.matchesDao()
        
        val match = OfflineMatch(
            id = "match_123",
            userUid = "user_123",
            otherUid = "user_456",
            users = "[\"user_123\", \"user_456\"]",
            createdAt = "2025-01-15T10:00:00Z",
            lastMessageAt = "2025-01-15T11:00:00Z",
            lastMessage = "Hey there!",
            unreadBy = "[\"user_123\"]",
            unreadCount = 1,
            hiddenBy = "[]",
            viaSuperLike = true,
            syncedAt = System.currentTimeMillis(),
            isDirty = false,
            localVersion = System.currentTimeMillis()
        )

        dao.insert(match)
        
        val matches = dao.getByUser("user_123")
        assertEquals(1, matches.size)
        assertEquals("match_123", matches[0].id)
        assertEquals("user_123", matches[0].userUid)
        assertEquals("user_456", matches[0].otherUid)
    }

    @Test
    fun testMessageInsertAndRetrieve() = testScope.runTest {
        val dao = database!!.messagesDao()
        
        val message = OfflineMessage(
            id = "msg_123",
            matchId = "match_123",
            senderUid = "user_123",
            content = "Hello world!",
            timestamp = "2025-01-15T11:00:00Z",
            read = false,
            status = "sent",
            edited = false,
            deletedBy = "[]",
            replyTo = null,
            reactions = "{}",
            type = "text",
            mediaUrl = null,
            syncedAt = System.currentTimeMillis(),
            isDirty = false,
            localVersion = System.currentTimeMillis()
        )

        dao.insert(message)
        
        val messages = dao.getByMatch("match_123", 50, 0)
        assertEquals(1, messages.size)
        assertEquals("msg_123", messages[0].id)
        assertEquals("match_123", messages[0].matchId)
        assertEquals("Hello world!", messages[0].content)
    }

    @Test
    fun testPendingOperationQueue() = testScope.runTest {
        val dao = database!!.pendingOperationsDao()
        
        val operation = PendingOperationEntity(
            id = "op_123",
            entityType = EntityType.USER_PROFILE.ordinal.toString(),
            operation = OperationType.UPDATE.ordinal.toString(),
            payload = "{\"fullName\": \"Updated Name\"}",
            priority = SyncPriority.HIGH.ordinal,
            retryCount = 0,
            maxRetries = 5,
            createdAt = System.currentTimeMillis(),
            updatedAt = System.currentTimeMillis(),
            status = SyncStatus.PENDING.name,
            error = null,
            dependsOn = "[]",
            conflictStrategy = ConflictStrategy.LAST_WRITE_WINS.ordinal
        )

        dao.insert(operation)
        
        val pending = dao.getAllPending()
        assertEquals(1, pending.size)
        assertEquals("op_123", pending[0].id)
        assertEquals(SyncStatus.PENDING.name, pending[0].status)
    }

    @Test
    fun testSyncMetadata() = testScope.runTest {
        val dao = database!!.syncMetadataDao()
        
        val metadata = SyncMetadata(
            entityType = EntityType.USER_PROFILE.ordinal.toString(),
            lastSyncTimestamp = System.currentTimeMillis(),
            lastSyncStatus = SyncStatus.SUCCESS.ordinal.toString(),
            itemsProcessed = 10,
            itemsSucceeded = 10,
            itemsFailed = 0,
            nextSyncScheduled = System.currentTimeMillis() + 15 * 60 * 1000,
            etag = "etag_123",
            cursor = "cursor_456"
        )

        dao.upsert(metadata)
        
        val retrieved = dao.getByEntity(EntityType.USER_PROFILE.ordinal.toString())
        assertNotNull(retrieved)
        assertEquals(10, retrieved?.itemsProcessed)
        assertEquals(10, retrieved?.itemsSucceeded)
    }

    @Test
    fun testCacheOperations() = testScope.runTest {
        val dao = database!!.cacheDao()
        
        val entry = CacheEntry(
            key = "profile_test_uid_123",
            value = "{\"fullName\": \"Cached User\"}",
            entityType = EntityType.USER_PROFILE.ordinal.toString(),
            entityId = "test_uid_123",
            createdAt = System.currentTimeMillis(),
            expiresAt = System.currentTimeMillis() + 24 * 60 * 60 * 1000,
            accessCount = 0,
            lastAccessed = System.currentTimeMillis()
        )

        dao.put(entry)
        
        val retrieved = dao.get("profile_test_uid_123")
        assertNotNull(retrieved)
        assertEquals("profile_test_uid_123", retrieved?.key)
        assertEquals("{\"fullName\": \"Cached User\"}", retrieved?.value)
        
        // Test expiration cleanup
        val expiredEntry = CacheEntry(
            key = "expired_key",
            value = "{}",
            entityType = null,
            entityId = null,
            createdAt = System.currentTimeMillis() - 48 * 60 * 60 * 1000,
            expiresAt = System.currentTimeMillis() - 24 * 60 * 60 * 1000
        )
        dao.put(expiredEntry)
        
        dao.cleanExpired(System.currentTimeMillis())
        
        val cleaned = dao.get("expired_key")
        assertNull(cleaned)
        
        val valid = dao.get("profile_test_uid_123")
        assertNotNull(valid)
    }
}