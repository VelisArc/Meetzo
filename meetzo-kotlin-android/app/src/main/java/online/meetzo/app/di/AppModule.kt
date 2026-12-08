package online.meetzo.app.di

import android.content.Context
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import online.meetzo.app.data.dao.ChatDao
import online.meetzo.app.data.dao.MatchDao
import online.meetzo.app.data.dao.MessageDao
import online.meetzo.app.data.dao.OutboxDao
import online.meetzo.app.data.dao.ProfileDao
import online.meetzo.app.data.database.AppDatabase
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object AppModule {

    @Provides
    @Singleton
    fun provideApplication(@ApplicationContext context: Context): Context =
        context.applicationContext

    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): AppDatabase =
        AppDatabase.getDatabase(context)

    @Provides fun provideProfileDao(db: AppDatabase): ProfileDao = db.profileDao()
    @Provides fun provideMatchDao(db: AppDatabase): MatchDao = db.matchDao()
    @Provides fun provideMessageDao(db: AppDatabase): MessageDao = db.messageDao()
    @Provides fun provideChatDao(db: AppDatabase): ChatDao = db.chatDao()
    @Provides fun provideOutboxDao(db: AppDatabase): OutboxDao = db.outboxDao()

    @Provides
    @Singleton
    fun provideApplicationScope(): CoroutineScope {
        val supervisorJob = SupervisorJob()
        val scope = CoroutineScope(supervisorJob)
        
        // Cleanup on process death - Hilt doesn't have a direct way to do this,
        // but the scope will be cancelled when the application process dies
        return scope
    }
}
