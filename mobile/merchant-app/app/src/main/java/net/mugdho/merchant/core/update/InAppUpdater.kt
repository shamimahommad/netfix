package net.mugdho.merchant.core.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import net.mugdho.merchant.BuildConfig
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream

object InAppUpdater {
    sealed class DownloadState {
        data object Idle : DownloadState()
        data class Downloading(val percent: Int) : DownloadState()
        data class Ready(val apkFile: File) : DownloadState()
        data class Failed(val message: String) : DownloadState()
    }

    suspend fun downloadApk(
        context: Context,
        client: OkHttpClient,
        url: String,
        onProgress: (Int) -> Unit,
    ): Result<File> = withContext(Dispatchers.IO) {
        runCatching {
            val parsedUrl = Uri.parse(url)
            if (!parsedUrl.scheme.equals("https", ignoreCase = true)) {
                error("Only HTTPS update downloads are permitted.")
            }
            val apiHost = Uri.parse(BuildConfig.API_BASE_URL).host.orEmpty()
            val isSameApiOrigin = apiHost.isNotBlank() && parsedUrl.host.equals(apiHost, ignoreCase = true)
            val safeClient = if (isSameApiOrigin) {
                client.newBuilder().followRedirects(false).build()
            } else {
                OkHttpClient.Builder().followRedirects(false).build()
            }

            val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
            val tempFile = File(updatesDir, "mugdho-merchant-update.tmp")
            val finalFile = File(updatesDir, "mugdho-merchant-update.apk")
            if (tempFile.exists()) tempFile.delete()

            val request = Request.Builder()
                .url(url)
                .get()
                .build()

            safeClient.newCall(request).execute().use { resp ->
                if (!resp.isSuccessful) {
                    val errMsg = when (resp.code) {
                        401, 403 -> "Sign in again or contact your ISP Admin to download updates."
                        404 -> "Update package is not published yet."
                        else -> "Unable to download update right now (HTTP ${resp.code})."
                    }
                    error(errMsg)
                }

                val body = resp.body ?: error("Empty update response.")
                val cType = body.contentType()?.toString()?.lowercase().orEmpty()
                if (cType.contains("json") || cType.contains("html") || cType.contains("text/plain")) {
                    error("Unable to download update package. Please sign in and retry.")
                }

                val total = body.contentLength()
                var downloaded = 0L
                var lastPct = -1

                body.byteStream().use { input ->
                    FileOutputStream(tempFile).use { output ->
                        val buffer = ByteArray(8192)
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            downloaded += read
                            if (total > 0L) {
                                val pct = ((downloaded * 100L) / total).toInt().coerceIn(0, 100)
                                if (pct != lastPct) {
                                    lastPct = pct
                                    onProgress(pct)
                                }
                            }
                        }
                        output.flush()
                    }
                }

                if (tempFile.length() < 100_000L) {
                    tempFile.delete()
                    error("Downloaded update file is incomplete. Please try again.")
                }

                @Suppress("DEPRECATION")
                val pkgInfo = context.packageManager.getPackageArchiveInfo(tempFile.absolutePath, 0)
                if (pkgInfo == null || pkgInfo.packageName != context.packageName) {
                    tempFile.delete()
                    error("Downloaded update package signature/ID mismatch.")
                }

                if (finalFile.exists()) finalFile.delete()
                if (!tempFile.renameTo(finalFile)) {
                    tempFile.copyTo(finalFile, overwrite = true)
                    tempFile.delete()
                }
                finalFile
            }
        }
    }

    fun needsInstallPermission(context: Context): Boolean {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !context.packageManager.canRequestPackageInstalls()
    }

    fun openInstallPermissionSettings(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
        return runCatching {
            val i = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(i)
            true
        }.getOrDefault(false)
    }

    fun launchInstaller(context: Context, apkFile: File): Boolean {
        if (!apkFile.exists()) return false
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apkFile)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return runCatching {
            context.startActivity(intent)
            true
        }.getOrDefault(false)
    }
}
