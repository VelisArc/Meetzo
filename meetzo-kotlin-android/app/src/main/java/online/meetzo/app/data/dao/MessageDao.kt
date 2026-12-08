package online.meetzo.app.data.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow
import online.meetzo.app.data.entities.MessageEntity

@Dao
interface MessageDao {
    
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMessage(message: MessageEntity)
    
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMessages(messages: List<MessageEntity>)
    
    @Query("SELECT * FROM messages WHERE matchId = :matchId ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    suspend fun getMessages(matchId: String, limit: Int, offset: Int): List<MessageEntity>
    
    @Query("SELECT * FROM messages WHERE matchId = :matchId ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    fun observeMessages(matchId: String, limit: Int, offset: Int): Flow<List<MessageEntity>>
    
    @Query("SELECT * FROM messages WHERE id = :messageId")
    suspend fun getMessage(messageId: String): MessageEntity?
    
    @Query("SELECT * FROM messages WHERE tempId = :tempId")
    suspend fun getMessageByTempId(tempId: String): MessageEntity?
    
    @Query("SELECT * FROM messages WHERE matchId = :matchId AND createdAt < :before ORDER BY createdAt DESC LIMIT :limit")
    suspend fun getMessagesBefore(matchId: String, before: String, limit: Int): List<MessageEntity>
    
    @Query("SELECT * FROM messages WHERE matchId = :matchId AND createdAt > :after ORDER BY createdAt ASC LIMIT :limit")
    suspend fun getMessagesAfter(matchId: String, after: String, limit: Int): List<MessageEntity>
    
    @Update
    suspend fun updateMessage(message: MessageEntity)
    
    @Query("DELETE FROM messages WHERE id = :messageId")
    suspend fun deleteMessage(messageId: String)
    
    @Query("DELETE FROM messages WHERE matchId = :matchId")
    suspend fun deleteMessagesForMatch(matchId: String)
    
    @Query("SELECT COUNT(*) FROM messages WHERE matchId = :matchId AND senderUid != :currentUid AND deleted = 0 AND readBy NOT LIKE '%' || :currentUid || '%'")
    suspend fun getUnreadCount(matchId: String, currentUid: String): Int
}