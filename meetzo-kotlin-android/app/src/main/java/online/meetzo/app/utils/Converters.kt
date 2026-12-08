package online.meetzo.app.utils

import androidx.room.TypeConverter
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

class Converters {

    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    @TypeConverter
    fun fromStringToList(value: String?): List<String> {
        if (value.isNullOrBlank()) return emptyList()
        return runCatching { json.decodeFromString<List<String>>(value) }.getOrDefault(emptyList())
    }

    @TypeConverter
    fun fromListToString(list: List<String>): String {
        return json.encodeToString(list)
    }

    @TypeConverter
    fun fromStringToMap(value: String?): Map<String, List<String>> {
        if (value.isNullOrBlank()) return emptyMap()
        return runCatching { json.decodeFromString<Map<String, List<String>>>(value) }.getOrDefault(emptyMap())
    }

    @TypeConverter
    fun fromMapToString(map: Map<String, List<String>>): String {
        return json.encodeToString(map)
    }

    @TypeConverter
    fun fromStringToStringMap(value: String?): Map<String, String> {
        if (value.isNullOrBlank()) return emptyMap()
        return runCatching { json.decodeFromString<Map<String, String>>(value) }.getOrDefault(emptyMap())
    }

    @TypeConverter
    fun fromStringMapToString(map: Map<String, String>): String {
        return json.encodeToString(map)
    }
}
