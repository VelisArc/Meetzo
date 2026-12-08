package online.meetzo.app.data.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow
import online.meetzo.app.data.entities.ProfileEntity

@Dao
interface ProfileDao {
    
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertProfile(profile: ProfileEntity)
    
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertProfiles(profiles: List<ProfileEntity>)
    
    @Query("SELECT * FROM profiles WHERE uid = :uid")
    suspend fun getProfile(uid: String): ProfileEntity?
    
    @Query("SELECT * FROM profiles WHERE uid = :uid")
    fun observeProfile(uid: String): Flow<ProfileEntity?>
    
    @Query("SELECT * FROM profiles WHERE uid = :currentUid")
    suspend fun getMyProfile(currentUid: String): ProfileEntity?
    
    @Query("SELECT * FROM profiles WHERE uid = :currentUid")
    fun observeMyProfile(currentUid: String): Flow<ProfileEntity?>
    
    @Update
    suspend fun updateProfile(profile: ProfileEntity)
    
    @Query("DELETE FROM profiles WHERE uid = :uid")
    suspend fun deleteProfile(uid: String)
    
    @Query("DELETE FROM profiles")
    suspend fun clearAllProfiles()
}