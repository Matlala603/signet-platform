package com.kanairy.monarch.vpn

import android.content.Context
import android.os.Build
import android.util.Log
import dalvik.system.DexClassLoader
import java.io.File
import java.io.FileOutputStream
import java.lang.reflect.InvocationHandler
import java.lang.reflect.Method
import java.lang.reflect.Proxy
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Loads the bundled gomobile-generated libv2ray bindings from a Dex asset at runtime,
 * while using the native libgojni.so and related native libraries bundled into this app.
 *
 * This avoids having to compile against generated Java stubs directly.
 */
class FriendLibv2rayBridge private constructor(
    private val appContext: Context,
    private val onStatus: (String) -> Unit,
) {
    companion object {
        private const val TAG = "FriendLibv2ray"
        private const val DEX_ASSET_PATH = "friend/libv2ray_classes.dex"

        private val loaderLock = Any()

        @Volatile
        private var sharedLoader: DexClassLoader? = null

        fun isPotentiallyAvailable(context: Context): Boolean {
            val nativeDir = context.applicationInfo.nativeLibraryDir ?: return false
            val gojni = File(nativeDir, "libgojni.so")
            return gojni.exists()
        }

        fun createOrNull(
            context: Context,
            onStatus: (String) -> Unit,
        ): FriendLibv2rayBridge? {
            return try {
                if (!isPotentiallyAvailable(context)) return null
                FriendLibv2rayBridge(context.applicationContext, onStatus)
            } catch (t: Throwable) {
                Log.w(TAG, "Monarch libv2ray bridge unavailable", t)
                null
            }
        }
    }

    private val started = AtomicBoolean(false)
    private val optimizedDir = File(appContext.codeCacheDir, "friend-v2ray-opt").apply { mkdirs() }
    private val extractedDexDir = File(appContext.filesDir, "friend-v2ray-dcl").apply { mkdirs() }
    private val extractedDex = File(extractedDexDir, "libv2ray_classes.dex")

    @Volatile
    private var controller: Any? = null

    init {
        extractDexIfNeeded()
    }

    fun start(configContent: String, assetPath: String, tunFd: Int = 0) {
        synchronized(this) {
            if (started.get()) return
            val cl = getLoader()

            // Load and initialize go.Seq first so libgojni.so is loaded once and reused.
            val seqClass = cl.loadClass("go.Seq")
            invokeBestStatic(seqClass, "touch")
            invokeBestStatic(seqClass, "setContext", appContext)

            val libClass = cl.loadClass("libv2ray.Libv2ray")
            invokeBestStatic(libClass, "initCoreEnv", assetPath, "")

            val callbackInterface = cl.loadClass("libv2ray.CoreCallbackHandler")
            val callbackProxy = Proxy.newProxyInstance(
                cl,
                arrayOf(callbackInterface),
                CallbackInvocationHandler(onStatus),
            )

            val newControllerMethod = libClass.methods.firstOrNull {
                it.name == "newCoreController" &&
                    it.parameterTypes.size == 1 &&
                    it.parameterTypes[0].isAssignableFrom(callbackInterface)
            } ?: throw IllegalStateException("libv2ray newCoreController() not found")

            val createdController = try {
                newControllerMethod.invoke(null, callbackProxy)
            } catch (t: Throwable) {
                throw unwrapReflectionFailure(t)
            } ?: throw IllegalStateException("libv2ray controller creation returned null")

            val startLoopMethod = createdController.javaClass.methods.firstOrNull {
                it.name == "startLoop" &&
                    it.parameterTypes.size == 1 &&
                    it.parameterTypes[0] == String::class.java
            } ?: createdController.javaClass.methods.firstOrNull {
                it.name == "startLoop" &&
                    it.parameterTypes.size == 2 &&
                    it.parameterTypes[0] == String::class.java &&
                    (it.parameterTypes[1] == Int::class.javaPrimitiveType ||
                        it.parameterTypes[1] == Integer::class.java)
            } ?: throw IllegalStateException("libv2ray CoreController.startLoop() not found")

            try {
                when (startLoopMethod.parameterTypes.size) {
                    1 -> startLoopMethod.invoke(createdController, configContent)
                    2 -> startLoopMethod.invoke(createdController, configContent, tunFd)
                    else -> throw IllegalStateException("Unsupported startLoop() signature")
                }
            } catch (t: Throwable) {
                throw unwrapReflectionFailure(t)
            }

            controller = createdController
            started.set(true)
            Log.i(TAG, "Monarch libv2ray core started on ${Build.SUPPORTED_ABIS.joinToString()}")
        }
    }

    fun stop() {
        synchronized(this) {
            val local = controller ?: return
            try {
                val stopLoopMethod = local.javaClass.methods.firstOrNull {
                    it.name == "stopLoop" && it.parameterTypes.isEmpty()
                }
                if (stopLoopMethod != null) {
                    stopLoopMethod.invoke(local)
                }
            } catch (t: Throwable) {
                Log.w(TAG, "Monarch libv2ray stop failed", t)
            } finally {
                controller = null
                started.set(false)
            }
        }
    }

    private fun extractDexIfNeeded() {
        if (extractedDex.exists() && extractedDex.length() > 0L && !extractedDex.canWrite()) return

        if (extractedDex.exists()) {
            extractedDex.delete()
        }
        extractedDex.parentFile?.mkdirs()

        FileOutputStream(extractedDex).use { output ->
            appContext.assets.open(DEX_ASSET_PATH).use { input ->
                input.copyTo(output)
            }

            try {
                output.fd.sync()
            } catch (_: Throwable) {
            }
        }

        if (!extractedDex.setReadOnly()) {
            try {
                extractedDex.setWritable(false, false)
            } catch (_: Throwable) {
            }
        }

        if (extractedDex.canWrite()) {
            throw IllegalStateException("Dynamic dex must be read-only before loading: ${extractedDex.absolutePath}")
        }
    }

    private fun getLoader(): DexClassLoader {
        sharedLoader?.let { return it }
        synchronized(loaderLock) {
            sharedLoader?.let { return it }
            val created = DexClassLoader(
                extractedDex.absolutePath,
                optimizedDir.absolutePath,
                appContext.applicationInfo.nativeLibraryDir,
                appContext.classLoader,
            )
            sharedLoader = created
            return created
        }
    }

    private fun invokeBestStatic(clazz: Class<*>, methodName: String, vararg args: Any?) {
        val method = clazz.methods.firstOrNull { m ->
            m.name == methodName && m.parameterTypes.size == args.size && matches(m.parameterTypes, args)
        } ?: clazz.declaredMethods.firstOrNull { m ->
            m.name == methodName && m.parameterTypes.size == args.size && matches(m.parameterTypes, args)
        } ?: throw IllegalStateException("${clazz.name}.$methodName(${args.size}) not found")

        method.isAccessible = true
        try {
            method.invoke(null, *args)
        } catch (t: Throwable) {
            throw unwrapReflectionFailure(t)
        }
    }

    private fun matches(paramTypes: Array<Class<*>>, args: Array<out Any?>): Boolean {
        if (paramTypes.size != args.size) return false
        for (i in paramTypes.indices) {
            val arg = args[i] ?: continue
            val want = wrap(paramTypes[i])
            if (!want.isAssignableFrom(arg.javaClass)) return false
        }
        return true
    }

    private fun wrap(type: Class<*>): Class<*> {
        if (!type.isPrimitive) return type
        return when (type) {
            java.lang.Boolean.TYPE -> java.lang.Boolean::class.java
            java.lang.Byte.TYPE -> java.lang.Byte::class.java
            java.lang.Character.TYPE -> java.lang.Character::class.java
            java.lang.Short.TYPE -> java.lang.Short::class.java
            java.lang.Integer.TYPE -> java.lang.Integer::class.java
            java.lang.Long.TYPE -> java.lang.Long::class.java
            java.lang.Float.TYPE -> java.lang.Float::class.java
            java.lang.Double.TYPE -> java.lang.Double::class.java
            else -> type
        }
    }

    private fun unwrapReflectionFailure(t: Throwable): Throwable {
        return when (t) {
            is java.lang.reflect.InvocationTargetException -> t.targetException ?: t
            else -> t.cause ?: t
        }
    }

    private class CallbackInvocationHandler(
        private val onStatus: (String) -> Unit,
    ) : InvocationHandler {
        override fun invoke(proxy: Any?, method: Method, args: Array<out Any?>?): Any? {
            return when (method.name) {
                "startup", "Startup" -> {
                    onStatus("Monarch core startup")
                    0L
                }
                "shutdown", "Shutdown" -> {
                    onStatus("Monarch core shutdown")
                    0L
                }
                "onEmitStatus", "OnEmitStatus" -> {
                    val statusText = when {
                        args == null || args.isEmpty() -> ""
                        args.size >= 2 && args[1] != null -> args[1].toString()
                        else -> args.mapNotNull { it?.toString() }.joinToString(" | ")
                    }
                    if (statusText.isNotBlank()) onStatus(statusText)
                    0L
                }
                "toString" -> "MonarchLibv2rayCallbackProxy"
                "hashCode" -> System.identityHashCode(this)
                "equals" -> proxy === args?.firstOrNull()
                else -> defaultValue(method.returnType)
            }
        }

        private fun defaultValue(returnType: Class<*>): Any? {
            return when (returnType) {
                java.lang.Boolean.TYPE -> false
                java.lang.Byte.TYPE -> 0.toByte()
                java.lang.Character.TYPE -> 0.toChar()
                java.lang.Short.TYPE -> 0.toShort()
                java.lang.Integer.TYPE -> 0
                java.lang.Long.TYPE -> 0L
                java.lang.Float.TYPE -> 0f
                java.lang.Double.TYPE -> 0.0
                java.lang.Void.TYPE -> null
                else -> null
            }
        }
    }
}
