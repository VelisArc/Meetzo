package online.meetzo.app.ui.screens.ecosystem

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import kotlin.math.cos
import kotlin.math.sin

@Composable
internal fun RewardClaimDialog(message: String, onDismiss: () -> Unit) {
    val progress = remember { Animatable(0f) }
    LaunchedEffect(Unit) { progress.animateTo(1f, tween(650, easing = FastOutSlowInEasing)) }
    Dialog(onDismissRequest = onDismiss) {
        Box(
            Modifier.fillMaxWidth().graphicsLayer {
                val scale = 0.85f + 0.15f * progress.value
                scaleX = scale
                scaleY = scale
                alpha = progress.value
            }.background(Brush.verticalGradient(listOf(Color(0xFF452765), Color(0xFF201630))), RoundedCornerShape(26.dp))
        ) {
            Canvas(Modifier.matchParentSize()) {
                repeat(28) { i ->
                    val angle = i * 2.39996f
                    val radius = (0.22f + (i % 5) * 0.075f) * progress.value
                    val point = Offset(size.width / 2 + cos(angle) * size.width * radius, size.height / 2 + sin(angle) * size.height * radius)
                    drawCircle(if (i % 2 == 0) Color(0xFFFFD66B) else Color(0xFFBD9CFF), (2 + i % 3).dp.toPx(), point)
                }
            }
            Column(
                Modifier.fillMaxWidth().padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Box(Modifier.size(60.dp).background(Color(0xFFFFD66B), CircleShape), contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.CheckCircle, null, tint = Color(0xFF33213F), modifier = Modifier.size(34.dp))
                }
                Text("Reward claimed", color = Color.White, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text(message, color = Color(0xFFFFD66B), textAlign = TextAlign.Center)
                Button(onClick = onDismiss, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFFD66B), contentColor = Color(0xFF24172E))) { Text("Continue") }
            }
        }
    }
}
