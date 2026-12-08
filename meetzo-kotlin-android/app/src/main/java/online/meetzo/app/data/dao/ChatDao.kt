package online.meetzo.app.data.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow
import online.meetzo.app.data.entities.ChatEntity

@Dao
interface ChatDao {
    
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertChat(chat: ChatEntity)
    
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertChats(chats: List<ChatEntity>)
    
    @Query("SELECT * FROM chats ORDER BY lastMessageAt DESC")
    suspend fun getAllChats(): List<ChatEntity>
    
    @Query("SELECT * FROM chats ORDER BY lastMessageAt DESC")
    fun observeAllChats(): Flow<List<ChatEntity>>
    
    @Query("SELECT * FROM chats WHERE matchId = :matchId")
    suspend fun getChat(matchId: String): ChatEntity?
    
    @Query("SELECT * FROM chats WHERE matchId = :matchId")
    fun observeChat(matchId: String): Flow<ChatEntity?>
    
    @Update
    suspend fun updateChat(chat: ChatEntity)
    
    @Query("DELETE FROM chats WHERE matchId = :matchId")
    suspend fun deleteChat(matchId: String)
    
    @Query("DELETE FROM chats")
    suspend fun clearAllChats()
}