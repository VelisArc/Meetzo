package online.meetzo.app.ui.components

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

class FullScreenOverlayState {
    internal data class Entry(
        val key: Any,
        val darkSystemBars: Boolean,
        val onDismiss: () -> Unit,
        val content: @Composable () -> Unit
    )

    internal val entries = mutableStateListOf<Entry>()
}

private val LocalFullScreenOverlayState = staticCompositionLocalOf<FullScreenOverlayState?> { null }

/**
 * Provides an edge-to-edge overlay layer directly inside the Activity window so full-screen
 * experiences (Story Studio, Story Viewer) span [0,0..displayWidth,displayHeight] and receive
 * exact Activity status/navigation/cutout/IME WindowInsets without floating Dialog quirks.
 */
@Composable
fun ProvideFullScreenOverlayHost(content: @Composable () -> Unit) {
    val state = remember { FullScreenOverlayState() }
    val view = LocalView.current

    CompositionLocalProvider(LocalFullScreenOverlayState provides state) {
        Box(modifier = Modifier.fillMaxSize()) {
            content()
            state.entries.forEach { entry ->
                key(entry.key) {
                    DisposableEffect(entry.darkSystemBars, view) {
                        val window = view.context.findActivity()?.window
                        val controller = window?.let { WindowCompat.getInsetsController(it, view) }
                        val prevStatus = controller?.isAppearanceLightStatusBars
                        val prevNav = controller?.isAppearanceLightNavigationBars
                        if (entry.darkSystemBars) {
                            controller?.isAppearanceLightStatusBars = false
                            controller?.isAppearanceLightNavigationBars = false
                        }
                        onDispose {
                            if (prevStatus != null) controller.isAppearanceLightStatusBars = prevStatus
                            if (prevNav != null) controller.isAppearanceLightNavigationBars = prevNav
                        }
                    }
                    BackHandler(enabled = true) {
                        entry.onDismiss()
                    }
                    Box(modifier = Modifier.fillMaxSize()) {
                        entry.content()
                    }
                }
            }
        }
    }
}

/**
 * Renders [content] in the root Activity overlay host when available, avoiding floating Dialog
 * window frame offsets (`y = statusBarHeight`) on Android 15 / One UI while keeping back handling
 * and dark system bar icon styling intact.
 */
@Composable
fun FullScreenOverlay(
    onDismiss: () -> Unit,
    darkSystemBars: Boolean = true,
    content: @Composable () -> Unit
) {
    val host = LocalFullScreenOverlayState.current
    if (host != null) {
        val key = remember { Any() }
        val latestOnDismiss by rememberUpdatedState(onDismiss)
        val latestContent by rememberUpdatedState(content)
        DisposableEffect(host, key, darkSystemBars) {
            val entry = FullScreenOverlayState.Entry(
                key = key,
                darkSystemBars = darkSystemBars,
                onDismiss = { latestOnDismiss() },
                content = { latestContent() }
            )
            val idx = host.entries.indexOfFirst { it.key === key }
            if (idx >= 0) host.entries[idx] = entry else host.entries.add(entry)
            onDispose {
                host.entries.removeAll { it.key === key }
            }
        }
    } else {
        Dialog(
            onDismissRequest = onDismiss,
            properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
        ) {
            ConfigureFullScreenDialogWindow(darkSystemBars = darkSystemBars)
            content()
        }
    }
}

/**
 * Configures a full-screen Compose [Dialog] window for edge-to-edge rendering on API 26–35+,
 * ensuring system bar icons match [darkSystemBars] and Compose receives window insets cleanly.
 */
@Composable
fun ConfigureFullScreenDialogWindow(darkSystemBars: Boolean = true) {
    val dialogView = LocalView.current
    SideEffect {
        val win = (dialogView.parent as? DialogWindowProvider)?.window ?: return@SideEffect
        win.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        WindowCompat.setDecorFitsSystemWindows(win, false)
        win.addFlags(WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN)
        win.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
        win.clearFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS)
        @Suppress("DEPRECATION")
        win.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            @Suppress("DEPRECATION")
            win.statusBarColor = android.graphics.Color.TRANSPARENT
            @Suppress("DEPRECATION")
            win.navigationBarColor = android.graphics.Color.TRANSPARENT
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            win.isNavigationBarContrastEnforced = false
        }
        WindowCompat.getInsetsController(win, dialogView).apply {
            isAppearanceLightStatusBars = !darkSystemBars
            isAppearanceLightNavigationBars = !darkSystemBars
        }
        ViewCompat.requestApplyInsets(dialogView)
    }
}

/**
 * Reads the host Activity's navigation bar insets as a reliable floor for Sheet windows where
 * the system or OEM ROM may report zero insets on the child Dialog window.
 */
@Composable
private fun rememberHostNavInsets(): Insets {
    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() }
    val decorView = activity?.window?.decorView

    fun readNav(): Insets {
        val root = decorView?.let { ViewCompat.getRootWindowInsets(it) } ?: return Insets.NONE
        return root.getInsets(WindowInsetsCompat.Type.navigationBars())
    }

    var hostNav by remember(decorView) { mutableStateOf(readNav()) }
    DisposableEffect(decorView) {
        if (decorView == null) return@DisposableEffect onDispose {}
        hostNav = readNav()
        val listener = View.OnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            val next = readNav()
            if (next != hostNav) hostNav = next
        }
        decorView.addOnLayoutChangeListener(listener)
        onDispose { decorView.removeOnLayoutChangeListener(listener) }
    }
    return hostNav
}

/** Top safe insets (status bar + display cutout) inside an edge-to-edge full-screen container. */
@Composable
fun rememberSafeTopBarInsets(): WindowInsets =
    WindowInsets.statusBars
        .union(WindowInsets.displayCutout)
        .only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)

/** Bottom + horizontal safe insets (max of navigation bars and IME) inside an edge-to-edge full-screen container. */
@Composable
fun rememberSafeBottomBarInsets(includeIme: Boolean = true): WindowInsets {
    val base = WindowInsets.navigationBars
        .union(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
        .only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)
    return if (includeIme) {
        base.union(WindowInsets.ime.only(WindowInsetsSides.Bottom))
    } else {
        base
    }
}

/** Bottom safe insets for ModalBottomSheet so content never hides behind 3-button nav bars. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun rememberSafeSheetBottomInsets(): WindowInsets {
    val hostNav = rememberHostNavInsets()
    return BottomSheetDefaults.windowInsets.union(
        WindowInsets(
            left = hostNav.left,
            top = 0,
            right = hostNav.right,
            bottom = hostNav.bottom
        )
    )
}
