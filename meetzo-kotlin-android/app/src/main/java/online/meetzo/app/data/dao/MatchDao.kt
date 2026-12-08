package online.meetzo.app.data.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow
import online.meetzo.app.data.entities.MatchEntity

@Dao
interface MatchDao {
    
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMatch(match: MatchEntity)
    
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMatches(matches: List<MatchEntity>)
    
    @Query("SELECT * FROM matches ORDER BY lastMessageAt DESC")
    suspend fun getAllMatches(): List<MatchEntity>
    
    @Query("SELECT * FROM matches ORDER BY lastMessageAt DESC")
    fun observeAllMatches(): Flow<List<MatchEntity>>
    
    @Query("SELECT * FROM matches WHERE id = :matchId")
    suspend fun getMatch(matchId: String): MatchEntity?
    
    @Query("SELECT * FROM matches WHERE id = :matchId")
    fun observeMatch(matchId: String): Flow<MatchEntity?>
    
    @Update
    suspend fun updateMatch(match: MatchEntity)
    
    @Query("DELETE FROM matches WHERE id = :matchId")
    suspend fun deleteMatch(matchId: String)
    
    @Query("DELETE FROM matches")
    suspend fun clearAllMatches()
    
    @Query("SELECT COUNT(*) FROM matches WHERE unreadCount > 0")
    suspend fun getUnreadMatchesCount(): Int
}