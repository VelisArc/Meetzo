package online.meetzo.app.offline

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.JUnit4

@ExperimentalCoroutinesApi
@RunWith(JUnit4::class)
class ConflictResolverTest {

    private val testDispatcher = UnconfinedTestDispatcher()
    private val testScope = TestScope(testDispatcher)
    private val resolver = ConflictResolver()

    @Test
    fun testLocalWinsStrategy() = testScope.runTest {
        val conflict = SyncConflict(
            entityType = EntityType.USER_PROFILE,
            entityId = "user_123",
            localVersion = "local_data",
            serverVersion = "server_data",
            localTimestamp = 1000,
            serverTimestamp = 2000,
            strategy = ConflictStrategy.LOCAL_WINS
        )

        val result = resolver.resolve(conflict)
        assertEquals("local_data", result)
    }

    @Test
    fun testServerWinsStrategy() = testScope.runTest {
        val conflict = SyncConflict(
            entityType = EntityType.USER_PROFILE,
            entityId = "user_123",
            localVersion = "local_data",
            serverVersion = "server_data",
            localTimestamp = 1000,
            serverTimestamp = 2000,
            strategy = ConflictStrategy.SERVER_WINS
        )

        val result = resolver.resolve(conflict)
        assertEquals("server_data", result)
    }

    @Test
    fun testLastWriteWinsLocalNewer() = testScope.runTest {
        val conflict = SyncConflict(
            entityType = EntityType.USER_PROFILE,
            entityId = "user_123",
            localVersion = "local_data",
            serverVersion = "server_data",
            localTimestamp = 2000,
            serverTimestamp = 1000,
            strategy = ConflictStrategy.LAST_WRITE_WINS
        )

        val result = resolver.resolve(conflict)
        assertEquals("local_data", result)
    }

    @Test
    fun testLastWriteWinsServerNewer() = testScope.runTest {
        val conflict = SyncConflict(
            entityType = EntityType.USER_PROFILE,
            entityId = "user_123",
            localVersion = "local_data",
            serverVersion = "server_data",
            localTimestamp = 1000,
            serverTimestamp = 2000,
            strategy = ConflictStrategy.LAST_WRITE_WINS
        )

        val result = resolver.resolve(conflict)
        assertEquals("server_data", result)
    }

    @Test
    fun testLastWriteWinsEqualTimestamps() = testScope.runTest {
        val conflict = SyncConflict(
            entityType = EntityType.USER_PROFILE,
            entityId = "user_123",
            localVersion = "local_data",
            serverVersion = "server_data",
            localTimestamp = 1000,
            serverTimestamp = 1000,
            strategy = ConflictStrategy.LAST_WRITE_WINS
        )

        val result = resolver.resolve(conflict)
        // When equal, local wins (>= comparison)
        assertEquals("local_data", result)
    }

    @Test
    fun testManualStrategyReturnsConflict() = testScope.runTest {
        val conflict = SyncConflict(
            entityType = EntityType.USER_PROFILE,
            entityId = "user_123",
            localVersion = "local_data",
            serverVersion = "server_data",
            localTimestamp = 1000,
            serverTimestamp = 2000,
            strategy = ConflictStrategy.MANUAL
        )

        val result = resolver.resolve(conflict)
        assertSame(conflict, result)
    }

    @Test
    fun testBatchResolution() = testScope.runTest {
        val conflicts = listOf(
            SyncConflict(
                entityType = EntityType.USER_PROFILE,
                entityId = "user_1",
                localVersion = "local_1",
                serverVersion = "server_1",
                localTimestamp = 2000,
                serverTimestamp = 1000,
                strategy = ConflictStrategy.LAST_WRITE_WINS
            ),
            SyncConflict(
                entityType = EntityType.USER_PROFILE,
                entityId = "user_2",
                localVersion = "local_2",
                serverVersion = "server_2",
                localTimestamp = 1000,
                serverTimestamp = 2000,
                strategy = ConflictStrategy.LAST_WRITE_WINS
            ),
            SyncConflict(
                entityType = EntityType.MATCHES,
                entityId = "match_1",
                localVersion = "local_match",
                serverVersion = "server_match",
                localTimestamp = 1000,
                serverTimestamp = 1000,
                strategy = ConflictStrategy.SERVER_WINS
            )
        )

        val results = resolver.resolveBatch(conflicts)
        
        assertEquals(3, results.size)
        assertEquals("local_1", results["user_1"])  // Local newer
        assertEquals("server_2", results["user_2"]) // Server newer
        assertEquals("server_match", results["match_1"]) // Server wins strategy
    }
}