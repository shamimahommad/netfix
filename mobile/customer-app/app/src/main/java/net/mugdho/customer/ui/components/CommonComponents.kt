package net.mugdho.customer.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.SubcomposeAsyncImage
import net.mugdho.customer.R
import net.mugdho.customer.core.util.Formatters
import net.mugdho.customer.ui.theme.Amber600
import net.mugdho.customer.ui.theme.AmberSoft
import net.mugdho.customer.ui.theme.BrandBlue
import net.mugdho.customer.ui.theme.BrandBlueSoft
import net.mugdho.customer.ui.theme.Cyan500
import net.mugdho.customer.ui.theme.Emerald500
import net.mugdho.customer.ui.theme.Emerald600
import net.mugdho.customer.ui.theme.EmeraldSoft
import net.mugdho.customer.ui.theme.Rose600
import net.mugdho.customer.ui.theme.RoseSoft

@Composable
fun MugdhoCard(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.7f)),
        tonalElevation = 0.dp,
        shadowElevation = 0.dp
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            content = content
        )
    }
}

@Composable
fun IspBrandLogo(
    logoUrl: String?,
    companyName: String,
    size: Dp = 42.dp,
) {
    Surface(
        modifier = Modifier.size(size),
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.primaryContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.5f))
    ) {
        if (!logoUrl.isNullOrBlank()) {
            SubcomposeAsyncImage(
                model = logoUrl,
                contentDescription = companyName,
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .size(size)
                    .padding(4.dp)
                    .clip(RoundedCornerShape(8.dp)),
                error = {
                    BrandFallbackIcon(companyName)
                }
            )
        } else {
            BrandFallbackIcon(companyName)
        }
    }
}

@Composable
private fun BrandFallbackIcon(companyName: String) {
    Image(
        painter = painterResource(id = R.drawable.ic_mugdho_logo),
        contentDescription = companyName,
        contentScale = ContentScale.Fit,
        modifier = Modifier
            .padding(2.dp)
            .clip(RoundedCornerShape(8.dp))
    )
}

enum class PillTone { SUCCESS, WARNING, DANGER, INFO, NEUTRAL }

@Composable
fun StatusPill(
    text: String,
    tone: PillTone,
    modifier: Modifier = Modifier,
    showDot: Boolean = false,
) {
    val (bg, fg) = when (tone) {
        PillTone.SUCCESS -> Pair(EmeraldSoft, Emerald600)
        PillTone.WARNING -> Pair(AmberSoft, Amber600)
        PillTone.DANGER -> Pair(RoseSoft, Rose600)
        PillTone.INFO -> Pair(BrandBlueSoft, BrandBlue)
        PillTone.NEUTRAL -> Pair(
            MaterialTheme.colorScheme.surfaceVariant,
            MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(50),
        color = bg
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            if (showDot) {
                Box(
                    modifier = Modifier
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(fg)
                )
            }
            Text(
                text = text,
                style = MaterialTheme.typography.labelMedium,
                color = fg,
                fontWeight = FontWeight.Bold
            )
        }
    }
}

@Composable
fun LiveSpeedGaugeCard(
    downloadBps: Double,
    uploadBps: Double,
    isOnline: Boolean,
    uptimeFormatted: String,
    currentIp: String,
) {
    val activeDownBps = if (isOnline) downloadBps.coerceAtLeast(0.0) else 0.0
    val activeUpBps = if (isOnline) uploadBps.coerceAtLeast(0.0) else 0.0
    val downloadMbps = activeDownBps / 1_000_000.0
    val uploadMbps = activeUpBps / 1_000_000.0
    val totalMbps = downloadMbps + uploadMbps

    // Scale smoothly against realistic bandwidth tiers
    val gaugeCeiling = when {
        totalMbps > 200 -> 500f
        totalMbps > 100 -> 200f
        totalMbps > 50 -> 100f
        else -> 50f
    }
    val targetFraction = (downloadMbps.toFloat() / gaugeCeiling).coerceIn(0f, 1f)
    val animatedFraction by animateFloatAsState(
        targetValue = if (isOnline) targetFraction else 0f,
        animationSpec = tween(durationMillis = 320),
        label = "speed_arc"
    )

    val (downNum, downUnit) = Formatters.speedBps(activeDownBps)
    val (upNum, upUnit) = Formatters.speedBps(activeUpBps)
    val trackColor = MaterialTheme.colorScheme.surfaceVariant

    MugdhoCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Live Bandwidth",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = if (isOnline) "Real-time connection speed" else "Connection offline",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            StatusPill(
                text = if (isOnline) "LIVE" else "OFFLINE",
                tone = if (isOnline) PillTone.SUCCESS else PillTone.DANGER,
                showDot = isOnline
            )
        }

        Spacer(modifier = Modifier.height(14.dp))

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(148.dp),
            contentAlignment = Alignment.Center
        ) {
            Canvas(modifier = Modifier.size(165.dp)) {
                val strokeWidth = 14.dp.toPx()
                val arcSize = Size(size.width - strokeWidth, size.height - strokeWidth)
                val topLeft = Offset(strokeWidth / 2f, strokeWidth / 2f)

                // Background arc (220 degrees)
                drawArc(
                    color = trackColor,
                    startAngle = 160f,
                    sweepAngle = 220f,
                    useCenter = false,
                    topLeft = topLeft,
                    size = arcSize,
                    style = Stroke(width = strokeWidth, cap = StrokeCap.Round)
                )

                if (animatedFraction > 0.005f) {
                    drawArc(
                        brush = Brush.horizontalGradient(listOf(BrandBlue, Cyan500, Emerald500)),
                        startAngle = 160f,
                        sweepAngle = 220f * animatedFraction,
                        useCenter = false,
                        topLeft = topLeft,
                        size = arcSize,
                        style = Stroke(width = strokeWidth, cap = StrokeCap.Round)
                    )
                }
            }

            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier.padding(top = 12.dp)
            ) {
                Text(
                    text = downNum,
                    fontSize = 30.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = "$downUnit Download",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            SpeedChip(
                modifier = Modifier.weight(1f),
                icon = Icons.Rounded.ArrowDownward,
                label = "Download",
                value = "$downNum $downUnit",
                tint = BrandBlue
            )
            SpeedChip(
                modifier = Modifier.weight(1f),
                icon = Icons.Rounded.ArrowUpward,
                label = "Upload",
                value = "$upNum $upUnit",
                tint = Emerald600
            )
        }

        Spacer(modifier = Modifier.height(10.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = "IP: $currentIp",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Text(
                text = "Uptime: $uptimeFormatted",
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.Medium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun SpeedChip(
    modifier: Modifier = Modifier,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    value: String,
    tint: Color,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Surface(
                shape = CircleShape,
                color = tint.copy(alpha = 0.14f),
                modifier = Modifier.size(30.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = label, tint = tint, modifier = Modifier.size(16.dp))
                }
            }
            Column {
                Text(
                    text = label,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = value,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
        }
    }
}

@Composable
fun KeyValueRow(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    valueColor: Color = MaterialTheme.colorScheme.onSurface
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Spacer(modifier = Modifier.width(12.dp))
        Text(
            text = value,
            style = MaterialTheme.typography.bodySmall,
            fontWeight = FontWeight.SemiBold,
            color = valueColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}
