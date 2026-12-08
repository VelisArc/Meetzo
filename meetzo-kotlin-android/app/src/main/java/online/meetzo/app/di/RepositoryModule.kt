package online.meetzo.app.di

import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import online.meetzo.app.repository.AuthRepository
import online.meetzo.app.offline.CacheManager
import online.meetzo.app.offline.ConflictResolver
import online.meetzo.app.offline.NetworkMonitor
import online.meetzo.app.offline.SyncEngine
import online.meetzo.app.repository.MobileRepository
import javax.inject.Singleton

/**
 * Hilt module providing repository dependencies.
 */
@Module
@InstallIn(SingletonComponent::class)
object RepositoryModule {

    @Provides
    @Singleton
    fun provideAuthRepository(): AuthRepository = AuthRepository()

    @Provides
    @Singleton
    fun provideCacheManager(
        database: online.meetzo.app.offline.OfflineDatabase,
        scope: kotlinx.coroutines.CoroutineScope
    ): CacheManager = CacheManager(database, scope)

    @Provides
    @Singleton
    fun provideConflictResolver(): ConflictResolver = ConflictResolver()

    @Provides
    @Singleton
    fun provideNetworkMonitor(
        @dagger.hilt.android.qualifiers.ApplicationContext context: android.content.Context
    ): NetworkMonitor = NetworkMonitor(context)

    @Provides
    @Singleton
    fun provideSyncEngine(
        @dagger.hilt.android.qualifiers.ApplicationContext context: android.content.Context,
        networkMonitor: NetworkMonitor,
        database: online.meetzo.app.offline.OfflineDatabase,
        apiClient: online.meetzo.app.networking.ApiClient,
        authRepository: AuthRepository,
        scope: kotlinx.coroutines.CoroutineScope
    ): SyncEngine {
        val syncEngine = SyncEngine(
            context = context,
            networkMonitor = networkMonitor,
            database = database,
            apiClient = apiClient,
            authRepository = authRepository,
            scope = scope
        )
        // Schedule periodic sync
        online.meetzo.app.offline.SyncWorker.schedulePeriodicSync(context, online.meetzo.app.offline.SyncPriority.NORMAL, null, 15)
        online.meetzo.app.offline.CleanupWorker.scheduleDailyCleanup(context)
        return syncEngine
    }

    @Provides
    @Singleton
    fun provideMobileRepository(
        offlineDatabase: online.meetzo.app.offline.OfflineDatabase,
        syncEngine: SyncEngine,
        scope: kotlinx.coroutines.CoroutineScope,
        networkMonitor: NetworkMonitor,
        cacheManager: CacheManager,
        conflictResolver: ConflictResolver,
        apiClient: online.meetzo.app.networking.ApiClient,
        authRepository: AuthRepository
    ): MobileRepository = MobileRepository()
}