package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Date Debrief endpoints matching `meetzo-server/src/server/dateDebrief.ts`.
 *
 * Private post-date reflections with an opt-in mutual reveal: a partner only
 * ever sees mood/energy/spark/verdict/tags, only when both sides shared for
 * the same date (+-1 day), and never the note or comfort score.
 */
interface DebriefApiService {

    @GET("api/debrief")
    @Headers("Content-Type: application/json")
    suspend fun list(
        @Query("partnerUid") partnerUid: String? = null,
        @Query("limit") limit: Int = 50,
        @Query("offset") offset: Int = 0
    ): Response<DebriefListResponse>

    @POST("api/debrief")
    @Headers("Content-Type: application/json")
    suspend fun create(@Body request: SaveDebriefRequest): Response<DebriefEntryResponse>

    @DELETE("api/debrief/{id}")
    @Headers("Content-Type: application/json")
    suspend fun delete(@Path("id") id: String): Response<OkResponse>

    @GET("api/debrief/summary")
    @Headers("Content-Type: application/json")
    suspend fun summary(): Response<DebriefSummaryDto>

    @GET("api/debrief/insights")
    @Headers("Content-Type: application/json")
    suspend fun insights(): Response<DebriefInsightsDto>

    @GET("api/debrief/prompts")
    @Headers("Content-Type: application/json")
    suspend fun prompts(@Query("category") category: String? = null): Response<DebriefPromptsResponse>

    @GET("api/debrief/partners")
    @Headers("Content-Type: application/json")
    suspend fun partners(): Response<DebriefPartnersResponse>

    @GET("api/debrief/partner/{uid}")
    @Headers("Content-Type: application/json")
    suspend fun partner(@Path("uid") uid: String): Response<DebriefPartnerView>
}

@Serializable
data class DebriefPersonDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("name") val name: String = "Meetzo member",
    @SerialName("photo") val photo: String? = null
)

@Serializable
data class DebriefEntryDto(
    @SerialName("id") val id: String = "",
    @SerialName("partner") val partner: DebriefPersonDto = DebriefPersonDto(),
    @SerialName("dateOn") val dateOn: String = "",
    @SerialName("datePlanId") val datePlanId: String? = null,
    @SerialName("mood") val mood: Int = 3,
    @SerialName("energy") val energy: Int = 3,
    @SerialName("spark") val spark: Int = 3,
    @SerialName("comfort") val comfort: Int = 5,
    @SerialName("wouldSeeAgain") val wouldSeeAgain: String = "maybe",
    @SerialName("tags") val tags: List<String> = emptyList(),
    @SerialName("note") val note: String = "",
    @SerialName("shareWithPartner") val shareWithPartner: Boolean = false,
    @SerialName("safetyFlag") val safetyFlag: Boolean = false,
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class SaveDebriefRequest(
    @SerialName("partnerUid") val partnerUid: String,
    @SerialName("dateOn") val dateOn: String,
    @SerialName("mood") val mood: Int,
    @SerialName("energy") val energy: Int,
    @SerialName("spark") val spark: Int,
    @SerialName("comfort") val comfort: Int,
    @SerialName("wouldSeeAgain") val wouldSeeAgain: String,
    @SerialName("tags") val tags: List<String>,
    @SerialName("note") val note: String = "",
    @SerialName("shareWithPartner") val shareWithPartner: Boolean = false
)

@Serializable
data class DebriefEntryResponse(
    @SerialName("entry") val entry: DebriefEntryDto? = null
)

@Serializable
data class DebriefListResponse(
    @SerialName("entries") val entries: List<DebriefEntryDto> = emptyList(),
    @SerialName("total") val total: Int = 0,
    @SerialName("nextOffset") val nextOffset: Int? = null
)

@Serializable
data class DebriefSummaryDto(
    @SerialName("totalEntries") val totalEntries: Int = 0,
    @SerialName("lastEntryAt") val lastEntryAt: String? = null,
    @SerialName("sharedPending") val sharedPending: Int = 0,
    @SerialName("mutualDates") val mutualDates: Int = 0,
    @SerialName("streakWeeks") val streakWeeks: Int = 0
)

@Serializable
data class DebriefVerdictCountDto(
    @SerialName("yes") val yes: Int = 0,
    @SerialName("maybe") val maybe: Int = 0,
    @SerialName("no") val no: Int = 0
)

@Serializable
data class DebriefTotalsDto(
    @SerialName("entries") val entries: Int = 0,
    @SerialName("last90Days") val last90Days: Int = 0,
    @SerialName("averageMood") val averageMood: Double? = null,
    @SerialName("averageEnergy") val averageEnergy: Double? = null,
    @SerialName("averageSpark") val averageSpark: Double? = null,
    @SerialName("wouldSeeAgain") val wouldSeeAgain: DebriefVerdictCountDto = DebriefVerdictCountDto(),
    @SerialName("lowComfort") val lowComfort: Int = 0
)

@Serializable
data class DebriefRecentDto(
    @SerialName("averageMood") val averageMood: Double? = null,
    @SerialName("averageEnergy") val averageEnergy: Double? = null,
    @SerialName("averageSpark") val averageSpark: Double? = null,
    @SerialName("sparkTrend") val sparkTrend: Double? = null
)

@Serializable
data class DebriefTagStatDto(
    @SerialName("tag") val tag: String = "",
    @SerialName("count") val count: Int = 0,
    @SerialName("averageMood") val averageMood: Double = 0.0
)

@Serializable
data class DebriefInsightsDto(
    @SerialName("totals") val totals: DebriefTotalsDto = DebriefTotalsDto(),
    @SerialName("recent") val recent: DebriefRecentDto = DebriefRecentDto(),
    @SerialName("streakWeeks") val streakWeeks: Int = 0,
    @SerialName("tags") val tags: List<DebriefTagStatDto> = emptyList(),
    @SerialName("notes") val notes: List<String> = emptyList()
)

@Serializable
data class DebriefPromptDto(
    @SerialName("id") val id: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("prompt") val prompt: String = ""
)

@Serializable
data class DebriefPromptsResponse(
    @SerialName("prompts") val prompts: List<DebriefPromptDto> = emptyList(),
    @SerialName("categories") val categories: List<String> = emptyList()
)

@Serializable
data class DebriefPartnerDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("name") val name: String = "Meetzo member",
    @SerialName("photo") val photo: String? = null,
    @SerialName("matchedAt") val matchedAt: String = ""
)

@Serializable
data class DebriefPartnersResponse(
    @SerialName("partners") val partners: List<DebriefPartnerDto> = emptyList()
)

@Serializable
data class DebriefSharedEntryDto(
    @SerialName("dateOn") val dateOn: String = "",
    @SerialName("mood") val mood: Int = 0,
    @SerialName("energy") val energy: Int = 0,
    @SerialName("spark") val spark: Int = 0,
    @SerialName("wouldSeeAgain") val wouldSeeAgain: String = "maybe",
    @SerialName("tags") val tags: List<String> = emptyList()
)

@Serializable
data class DebriefAlignmentDto(
    @SerialName("dateOn") val dateOn: String = "",
    @SerialName("score") val score: Int = 0,
    @SerialName("sameVerdict") val sameVerdict: Boolean = false,
    @SerialName("verdict") val verdict: String = "mixed",
    @SerialName("moodDiff") val moodDiff: Int = 0,
    @SerialName("energyDiff") val energyDiff: Int = 0,
    @SerialName("sparkDiff") val sparkDiff: Int = 0
)

@Serializable
data class DebriefPartnerSummaryDto(
    @SerialName("sharedDates") val sharedDates: Int = 0,
    @SerialName("averageAlignment") val averageAlignment: Int? = null,
    @SerialName("verdicts") val verdicts: Map<String, Int> = emptyMap()
)

@Serializable
data class DebriefPartnerView(
    @SerialName("partner") val partner: DebriefPersonDto = DebriefPersonDto(),
    @SerialName("mine") val mine: List<DebriefEntryDto> = emptyList(),
    @SerialName("theirs") val theirs: List<DebriefSharedEntryDto> = emptyList(),
    @SerialName("alignments") val alignments: List<DebriefAlignmentDto> = emptyList(),
    @SerialName("summary") val summary: DebriefPartnerSummaryDto = DebriefPartnerSummaryDto()
)
