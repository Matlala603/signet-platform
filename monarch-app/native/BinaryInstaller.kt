package com.kanairy.monarch.vpn

import android.content.Context
import java.io.File

object BinaryInstaller {
    fun installAll(context: Context) {
        val outDir = File(context.filesDir, "xray").apply { mkdirs() }
        copyAsset(context, "xray/geoip.dat", File(outDir, "geoip.dat"))
        copyAsset(context, "xray/geosite.dat", File(outDir, "geosite.dat"))
        ensureExecutableFromNativeLib(context, "pdnsd")
        ensureExecutableFromNativeLib(context, "vtun2socks")
    }

    fun ensureExecutableFromNativeLib(context: Context, baseName: String): File {
        val source = File(context.applicationInfo.nativeLibraryDir, "lib${baseName}.so")
        require(source.exists()) { "Missing native library: ${source.absolutePath}" }
        return source
    }

    private fun copyAsset(context: Context, assetPath: String, outFile: File) {
        if (outFile.isFile && outFile.length() > 0L) return
        outFile.parentFile?.mkdirs()
        context.assets.open(assetPath).use { input ->
            outFile.outputStream().use { output -> input.copyTo(output) }
        }
    }
}
