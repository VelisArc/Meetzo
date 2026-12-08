package online.meetzo.app.ui.theme

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Density
import androidx.core.view.WindowCompat
import online.meetzo.app.utils.I18nManager

private val DarkColorScheme = darkColorScheme(
    primary = Color(0xFFF8FAFC),
    onPrimary = MeetzoInk,
    primaryContainer = Color(0xFF3F1D2B),
    onPrimaryContainer = Color(0xFFFFE4E6),
    secondary = MeetzoGold,
    onSecondary = MeetzoInk,
    secondaryContainer = Color(0xFF3A3114),
    onSecondaryContainer = Color(0xFFFDF3D0),
    tertiary = MeetzoRose,
    onTertiary = Color(0xFFFFFFFF),
    tertiaryContainer = Color(0xFF4C0519),
    onTertiaryContainer = Color(0xFFFFE4E6),
    background = MeetzoDarkBg,
    onBackground = Color(0xFFF8FAFC),
    surface = MeetzoDarkSurface,
    onSurface = Color(0xFFF8FAFC),
    surfaceVariant = Color(0xFF232637),
    onSurfaceVariant = Color(0xFFB4B9CB),
    error = Color(0xFFF87171),
    onError = Color(0xFF171924),
    errorContainer = Color(0xFF7F1D1D),
    onErrorContainer = Color(0xFFFEE2E2),
    outline = Color(0xFF363B52),
    outlineVariant = Color(0xFF262A3C),
    scrim = Color(0xFF000000),
    inverseSurface = Color(0xFFF8FAFC),
    inverseOnSurface = MeetzoInk,
    inversePrimary = MeetzoInk
)

private val LightColorScheme = lightColorScheme(
    primary = MeetzoInk,
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = MeetzoRoseSoft,
    onPrimaryContainer = MeetzoRoseDark,
    secondary = MeetzoGold,
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Color(0xFFFEF7DC),
    onSecondaryContainer = Color(0xFF6B5309),
    tertiary = Color(0xFF0D9488),
    onTertiary = Color(0xFFFFFFFF),
    tertiaryContainer = Color(0xFFCCFBF1),
    onTertiaryContainer = Color(0xFF134E4A),
    background = MeetzoCanvasMuted,
    onBackground = MeetzoInk,
    surface = MeetzoSurfaceWhite,
    onSurface = MeetzoInk,
    surfaceVariant = Color(0xFFECEEF5),
    onSurfaceVariant = MeetzoInkMuted,
    error = Color(0xFFE11D48),
    onError = Color(0xFFFFFFFF),
    errorContainer = Color(0xFFFFE4E6),
    onErrorContainer = Color(0xFF881337),
    outline = MeetzoBorder,
    outlineVariant = Color(0xFFF0F1F5),
    scrim = Color(0xFF000000),
    inverseSurface = MeetzoInk,
    inverseOnSurface = Color(0xFFFFFFFF),
    inversePrimary = Color(0xFFFB7185)
)

private val HighContrastDarkColorScheme = DarkColorScheme.copy(
    primary = Color(0xFFFF4D6D),
    background = Color(0xFF000000),
    surface = Color(0xFF0A0A0D),
    onBackground = Color(0xFFFFFFFF),
    onSurface = Color(0xFFFFFFFF),
    outline = Color(0xFFFFFFFF)
)

private val HighContrastLightColorScheme = LightColorScheme.copy(
    primary = Color(0xFFBE123C),
    background = Color(0xFFFFFFFF),
    surface = Color(0xFFFFFFFF),
    onBackground = Color(0xFF000000),
    onSurface = Color(0xFF000000),
    outline = Color(0xFF000000)
)

@Composable
fun MeetzoTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val highContrast = ThemeState.highContrast
    val colorScheme = when {
        darkTheme && highContrast -> HighContrastDarkColorScheme
        darkTheme -> DarkColorScheme
        highContrast -> HighContrastLightColorScheme
        else -> LightColorScheme
    }
    val view = LocalView.current
    val currentDensity = LocalDensity.current

    SideEffect {
        val window = (view.context as? Activity)?.window ?: return@SideEffect
        WindowCompat.getInsetsController(window, view).apply {
            isAppearanceLightStatusBars = !darkTheme
            isAppearanceLightNavigationBars = !darkTheme
        }
    }

    val scaledDensity = Density(
        density = currentDensity.density,
        fontScale = currentDensity.fontScale * ThemeState.textScale
    )

    CompositionLocalProvider(
        LocalDensity provides scaledDensity,
        LocalLayoutDirection provides I18nManager.layoutDirection()
    ) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = Typography,
            shapes = Shapes,
            content = content
        )
    }
}
