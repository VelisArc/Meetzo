package online.meetzo.app.networking.apis

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

@Serializable
data class SavedDiscoverySearchDto(
    val id: String = "",
    val name: String = "",
    val filters: JsonObject = JsonObject(emptyMap()),
    val createdAt: String = "",
    val updatedAt: String = ""
)

@Serializable
data class SavedDiscoverySearchesDto(val filters: List<SavedDiscoverySearchDto> = emptyList())

@Serializable
data class SaveDiscoverySearchRequest(val name: String, val filters: JsonObject)
