package online.meetzo.app.utils

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.unit.LayoutDirection
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

data class LocaleOption(
    val code: String,
    val nativeName: String,
    val englishName: String,
    val isRtl: Boolean = false
)

/**
 * Loads Meetzo's 20 localized message bundles from `assets/i18n/{locale}.json`
 * with English fallback and `{placeholder}` interpolation.
 */
object I18nManager {

    val supportedLocales: List<LocaleOption> = listOf(
        LocaleOption("en", "English", "English"),
        LocaleOption("hi", "हिन्दी", "Hindi"),
        LocaleOption("es", "Español", "Spanish"),
        LocaleOption("fr", "Français", "French"),
        LocaleOption("de", "Deutsch", "German"),
        LocaleOption("pt", "Português", "Portuguese"),
        LocaleOption("it", "Italiano", "Italian"),
        LocaleOption("ru", "Русский", "Russian"),
        LocaleOption("ar", "العربية", "Arabic", isRtl = true),
        LocaleOption("zh", "中文", "Chinese"),
        LocaleOption("ja", "日本語", "Japanese"),
        LocaleOption("ko", "한국어", "Korean"),
        LocaleOption("tr", "Türkçe", "Turkish"),
        LocaleOption("id", "Bahasa Indonesia", "Indonesian"),
        LocaleOption("vi", "Tiếng Việt", "Vietnamese"),
        LocaleOption("th", "ไทย", "Thai"),
        LocaleOption("bn", "বাংলা", "Bengali"),
        LocaleOption("ta", "தமிழ்", "Tamil"),
        LocaleOption("te", "తెలుగు", "Telugu"),
        LocaleOption("ur", "اردو", "Urdu", isRtl = true)
    )

    var currentLocale by mutableStateOf("en")
        private set

    var isRtl by mutableStateOf(false)
        private set

    private var englishStrings: Map<String, String> = emptyMap()
    private var activeStrings: Map<String, String> = emptyMap()

    fun init(context: Context, localeCode: String? = null) {
        if (englishStrings.isEmpty()) {
            englishStrings = loadLocaleMap(context, "en")
        }
        val target = (localeCode ?: AppPreferences(context).localeCode).ifBlank { "en" }
        setLocale(context, target, persist = false)
    }

    fun setLocale(context: Context, localeCode: String, persist: Boolean = true) {
        val valid = supportedLocales.firstOrNull { it.code == localeCode } ?: supportedLocales.first()
        if (englishStrings.isEmpty()) {
            englishStrings = loadLocaleMap(context, "en")
        }
        activeStrings = if (valid.code == "en") {
            englishStrings
        } else {
            loadLocaleMap(context, valid.code)
        }
        currentLocale = valid.code
        isRtl = valid.isRtl
        if (persist) {
            AppPreferences(context).localeCode = valid.code
        }
    }

    fun layoutDirection(): LayoutDirection = if (isRtl) LayoutDirection.Rtl else LayoutDirection.Ltr

    fun t(key: String, fallback: String? = null, params: Map<String, Any?> = emptyMap()): String {
        val raw = activeStrings[key] ?: englishStrings[key] ?: fallback ?: key.substringAfterLast('.')
        if (params.isEmpty()) return raw
        var out = raw
        params.forEach { (k, v) ->
            out = out.replace("{$k}", v?.toString().orEmpty())
        }
        return out
    }

    /**
     * Pure helper usable from JVM unit tests without an Android Context.
     */
    internal fun flattenJson(jsonString: String): Map<String, String> {
        val root = Json.parseToJsonElement(jsonString) as? JsonObject ?: return emptyMap()
        val out = HashMap<String, String>(2048)
        flattenObject("", root, out)
        return out
    }

    private fun flattenObject(prefix: String, obj: JsonObject, out: MutableMap<String, String>) {
        obj.forEach { (key, value) ->
            val fullKey = if (prefix.isEmpty()) key else "$prefix.$key"
            when (value) {
                is JsonObject -> flattenObject(fullKey, value, out)
                is JsonPrimitive -> if (value !is JsonNull) out[fullKey] = value.content
                is JsonNull -> Unit
                else -> out[fullKey] = value.toString()
            }
        }
    }

    private fun loadLocaleMap(context: Context, localeCode: String): Map<String, String> {
        return runCatching {
            context.assets.open("i18n/$localeCode.json").bufferedReader().use { reader ->
                flattenJson(reader.readText())
            }
        }.getOrDefault(emptyMap())
    }
}
