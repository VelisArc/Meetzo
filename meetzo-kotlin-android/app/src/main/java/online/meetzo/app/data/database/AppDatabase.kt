package online.meetzo.app.data.database

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import online.meetzo.app.data.dao.ChatDao
import online.meetzo.app.data.dao.MatchDao
import online.meetzo.app.data.dao.MessageDao
import online.meetzo.app.data.dao.OutboxDao
import online.meetzo.app.data.dao.ProfileDao
import online.meetzo.app.data.entities.ChatEntity
import online.meetzo.app.data.entities.MatchEntity
import online.meetzo.app.data.entities.MessageEntity
import online.meetzo.app.data.entities.OutboxMessageEntity
import online.meetzo.app.data.entities.ProfileEntity
import online.meetzo.app.utils.Converters

@Database(
    entities = [
        ProfileEntity::class,
        MatchEntity::class,
        MessageEntity::class,
        ChatEntity::class,
        OutboxMessageEntity::class
    ],
    version = 3,
    exportSchema = false
)
@TypeConverters(Converters::class)
abstract class AppDatabase : RoomDatabase() {

    abstract fun profileDao(): ProfileDao
    abstract fun matchDao(): MatchDao
    abstract fun messageDao(): MessageDao
    abstract fun chatDao(): ChatDao
    abstract fun outboxDao(): OutboxDao

    companion object {
        private val MIGRATION_2_3 = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE chat_outbox ADD COLUMN senderUid TEXT NOT NULL DEFAULT ''")
            }
        }

        @Volatile
        private var INSTANCE: AppDatabase? = null

        fun getDatabase(context: Context): AppDatabase {
            return INSTANCE ?: synchronized(this) {
                val instance = Room.databaseBuilder(
                    context.applicationContext,
                    AppDatabase::class.java,
                    "meetzo_database"
                )
                    .addMigrations(MIGRATION_2_3)
                    .fallbackToDestructiveMigration()
                    .build()
                INSTANCE = instance
                instance
            }
        }
    }
}
