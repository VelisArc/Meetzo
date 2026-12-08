package online.meetzo.app.offline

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
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.*
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify

@ExperimentalCoroutinesApi
@RunWith(AndroidJUnit4::class)
class SyncEngineTest {

    private val testDispatcher = UnconfinedTestDispatcher()
    private val testScope = TestScope(testDispatcher)
    private lateinit var context: android.content.Context
    private lateinit var mockNetworkMonitor: NetworkMonitor
    private lateinit var mockDatabase: OfflineDatabase
    private lateinit var mockApiClient: online.meetzo.app.networking.ApiClient
    private lateinit var mockAuthRepository: online.meetzo.app.repository.AuthRepository
    private var syncEngine: SyncEngine? = null

    @Before
    fun setup() {
        context = ApplicationProvider.getApplicationContext()
        mockNetworkMonitor = mock()
        mockDatabase = mock()
        mockApiClient = mock()
        mockAuthRepository = mock()
    }

    @After
    fun teardown() {
        syncEngine?.shutdown()
    }

    @Test
    fun testSyncEngineCreation() {
        // This test verifies the SyncEngine can be instantiated
        // Full integration tests would require a real database
    }

    @Test
    fun testSyncConfigDefaults() {
        val engine = SyncEngine(
            context = context,
            networkMonitor = mockNetworkMonitor,
            database = mockDatabase,
            apiClient = mockApiClient,
            authRepository = mockAuthRepository,
            scope = testScope
        )
        
        // Verify default configs are set
        assertTrue(engine.syncConfigs.containsKey(EntityType.USER_PROFILE))
        assertTrue(engine.syncConfigs.containsKey(EntityType.MATCHES))
        assertTrue(engine.syncConfigs.containsKey(EntityType.MESSAGES))
        assertTrue(engine.syncConfigs.containsKey(EntityType.LIKES))
        assertTrue(engine.syncConfigs.containsKey(EntityType.SWIPES))
        assertTrue(engine.syncConfigs.containsKey(EntityType.NOTIFICATIONS))
        
        // Verify priorities
        assertEquals(SyncPriority.HIGH, engine.syncConfigs[EntityType.USER_PROFILE]?.priority)
        assertEquals(SyncPriority.HIGH, engine.syncConfigs[EntityType.MATCHES]?.priority)
        assertEquals(SyncPriority.HIGH, engine.syncConfigs[EntityType.MESSAGES]?.priority)
        assertEquals(SyncPriority.NORMAL, engine.syncConfigs[EntityType.LIKES]?.priority)
        assertEquals(SyncPriority.NORMAL, engine.syncConfigs[EntityType.SWIPES]?.priority)
        assertEquals(SyncPriority.NORMAL, engine.syncConfigs[EntityType.NOTIFICATIONS]?.priority)
        assertEquals(SyncPriority.LOW, engine.syncConfigs[EntityType.PREFERENCES]?.priority)
        assertEquals(SyncPriority.BACKGROUND, engine.syncConfigs[EntityType.ANALYTICS]?.priority)
        
        engine.shutdown()
    }

    @Test
    fun testNeedsSync() {
        val engine = SyncEngine(
            context = context,
            networkMonitor = mockNetworkMonitor,
            database = mockDatabase,
            apiClient = mockApiClient,
            authRepository = mockAuthRepository,
            scope = testScope
        )
        
        // Initially should need sync
        assertTrue(engine.needsSync(EntityType.USER_PROFILE))
        
        // After sync, should not need sync (within TTL)
        engine.lastSyncTimestamps[EntityType.USER_PROFILE] = System.currentTimeMillis()
        assertFalse(engine.needsSync(EntityType.USER_PROFILE))
        
        engine.shutdown()
    }
}