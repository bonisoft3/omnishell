package com.pronto.omnishell.android

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.PictureDrawable
import com.caverock.androidsvg.SVG
import java.io.ByteArrayInputStream
import android.net.Uri
import android.view.ContextThemeWrapper
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.LifecycleOwner
import com.pronto.omnishell.divkit.DivImageSupport
import com.pronto.omnishell.divkit.FlipCardDivCustomAdapter
import com.pronto.omnishell.divkit.OmnishellDivKitHost
import com.yandex.div.DivDataTag
import com.yandex.div.core.Div2Context
import com.yandex.div.core.DivActionHandler
import com.yandex.div.core.DivConfiguration
import com.yandex.div.core.DivCustomContainerViewAdapter
import com.yandex.div.core.DivViewFacade
import com.yandex.div.core.expression.variables.DivVariableController as UpstreamDivVariableController
import com.yandex.div.core.images.CachedBitmap
import com.yandex.div.core.images.DivImageDownloadCallback
import com.yandex.div.core.images.DivImageLoader
import com.yandex.div.core.images.LoadReference
import com.yandex.div.core.state.DivStatePath
import com.yandex.div.core.view2.Div2View
import com.yandex.div.data.DivParsingEnvironment
import com.yandex.div.data.Variable
import com.yandex.div.json.ParsingErrorLogger
import com.yandex.div.json.expressions.ExpressionResolver
import com.yandex.div2.DivAction
import com.yandex.div2.DivCustom
import com.yandex.div2.DivData
import com.yandex.div2.DivPatch
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.Executors

fun interface KineticAndroidViewFactory {
    fun createView(context: Context, custom: DivCustom): View?
}

/**
 * Upstream Android DivKit (`com.yandex.div:div`) host binding Omnishell's headless
 * [OmnishellDivKitHost], bidirectional [DivVariableController] scalar updates, and
 * `div-custom` mounts (including `kinetic:*` views) into a real [Div2View].
 */
class OmnishellDiv2ViewHost(
    private val host: OmnishellDivKitHost,
    private val onAction: ((String) -> Unit)? = null,
    private val kineticViewFactory: KineticAndroidViewFactory? = null
) {
    init {
        if (onAction != null) {
            host.setActionCallback(onAction)
        }
    }

    private val upstreamVariables = UpstreamDivVariableController()
    private val httpClient = OkHttpClient()
    private val imageExecutor = Executors.newFixedThreadPool(4)
    private var divContext: Div2Context? = null
    private var div2View: Div2View? = null
    private var lastAppliedAstCount = -1
    private var unsubscribeVars: (() -> Unit)? = null

    fun mountView(activity: AppCompatActivity): Div2View {
        val imageLoader = OmnishellDivImageLoader(activity.applicationContext, httpClient, imageExecutor)
        val configBuilder = DivConfiguration.Builder(imageLoader)
            .divVariableController(upstreamVariables)
            .divCustomContainerViewAdapter(OmnishellCustomViewAdapter(host, { divContext }, kineticViewFactory))
            .actionHandler(object : DivActionHandler() {
                override fun handleAction(
                    action: DivAction,
                    view: DivViewFacade,
                    resolver: ExpressionResolver
                ): Boolean {
                    val uri = action.url?.evaluate(resolver)?.toString()
                    if (!uri.isNullOrBlank()) {
                        if (uri.startsWith("pronto://") || uri.startsWith("omnishell://")) {
                            host.dispatchActionUri(uri)
                            return true
                        }
                        if (uri.startsWith("div-action://")) {
                            host.dispatchActionUri(uri)
                        }
                    }
                    return super.handleAction(action, view, resolver)
                }
            })

        val ctx = Div2Context(
            baseContext = ContextThemeWrapper(activity, activity.applicationInfo.theme),
            configuration = configBuilder.build(),
            lifecycleOwner = activity as LifecycleOwner
        )
        divContext = ctx
        val view = Div2View(ctx)
        view.layoutParams = ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        )
        div2View = view

        unsubscribeVars?.invoke()
        unsubscribeVars = host.variableController.addListener { name, value ->
            syncSingleVariable(name, value)
        }
        syncAllVariables()
        if (host.lastRenderedAst.isNotBlank()) {
            applyCard(host.lastRenderedAst)
        }
        return view
    }

    fun applyCard(cardJson: String) {
        val view = div2View ?: return
        val obj = JSONObject(cardJson)
        val cardObj = obj.optJSONObject("card") ?: return
        val templatesObj = obj.optJSONObject("templates")
        val env = DivParsingEnvironment(ParsingErrorLogger.LOG)
        if (templatesObj != null) {
            env.parseTemplates(templatesObj)
        }
        val divData = DivData(env, cardObj)
        val tag = DivDataTag(host.currentCardId.ifBlank { "omnishell_card" })
        syncAllVariables()
        view.setData(divData, tag)
        lastAppliedAstCount = host.astParseCount
    }

    fun applyPatch(patchJson: String) {
        val view = div2View ?: return
        val obj = JSONObject(patchJson)
        val patchObj = obj.optJSONObject("patch") ?: obj
        val env = DivParsingEnvironment(ParsingErrorLogger.LOG)
        val patch = DivPatch(env, patchObj)
        view.applyPatch(patch)
    }

    private fun syncAllVariables() {
        for ((k, v) in host.variableController.snapshot()) {
            syncSingleVariable(k, v)
        }
    }

    private fun syncSingleVariable(name: String, value: Any) {
        val variable: Variable = when (value) {
            is Boolean -> Variable.BooleanVariable(name, value)
            is Int -> Variable.IntegerVariable(name, value.toLong())
            is Long -> Variable.IntegerVariable(name, value)
            is Float -> Variable.DoubleVariable(name, value.toDouble())
            is Double -> Variable.DoubleVariable(name, value)
            else -> Variable.StringVariable(name, value.toString())
        }
        upstreamVariables.putOrUpdate(variable)
    }

    fun destroy() {
        unsubscribeVars?.invoke()
        unsubscribeVars = null
        div2View?.cleanup()
        div2View = null
        divContext = null
        imageExecutor.shutdownNow()
    }
}

private class FlipCardContainer(context: Context) : FrameLayout(context) {
    var unsubscribe: (() -> Unit)? = null
    var frontView: Div2View? = null
    var backView: Div2View? = null
    var isFlipped: Boolean = false
}

private class OmnishellCustomViewAdapter(
    private val host: OmnishellDivKitHost,
    private val divContextProvider: () -> Div2Context?,
    private val kineticViewFactory: KineticAndroidViewFactory?
) : DivCustomContainerViewAdapter {
    override fun isCustomTypeSupported(type: String): Boolean =
        type.startsWith("kinetic") || type == "flip-card" || type == "print-realm" || type == "web-realm"

    @SuppressLint("SetJavaScriptEnabled")
    override fun createView(
        div: DivCustom,
        divView: Div2View,
        expressionResolver: ExpressionResolver,
        path: DivStatePath
    ): View {
        val customType = div.customType
        if (customType == "flip-card") {
            val container = FlipCardContainer(divView.context)
            bindFlipCard(container, div)
            return container
        }
        if (customType.startsWith("kinetic") && kineticViewFactory != null) {
            kineticViewFactory.createView(divView.context, div)?.let { return it }
        }
        val customUrl = div.customProps?.optString("src")?.takeIf { it.isNotBlank() }
        if ((customType == "print-realm" || customType == "web-realm" || customType.startsWith("kinetic")) && (customUrl != null || customType.startsWith("kinetic"))) {
            val ctx = divView.context
            val hasBundledKinetic = try {
                ctx.assets.list("kinetic")?.contains("index.html") == true
            } catch (_: Throwable) {
                false
            }
            if (customUrl == null && !hasBundledKinetic) {
                return FrameLayout(ctx)
            }
            return WebView(ctx).apply {
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.mediaPlaybackRequiresUserGesture = false
                webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                        val u = request.url
                        if (u.host != "appassets.androidplatform.net") return null
                        val relPath = (u.encodedPath ?: "/").trimStart('/').ifEmpty { "index.html" }
                        val assetPath = "kinetic/$relPath"
                        return try {
                            val stream = ctx.assets.open(assetPath)
                            val mime = when {
                                relPath.endsWith(".html") -> "text/html"
                                relPath.endsWith(".js") || relPath.endsWith(".mjs") -> "application/javascript"
                                relPath.endsWith(".css") -> "text/css"
                                relPath.endsWith(".json") -> "application/json"
                                relPath.endsWith(".webp") -> "image/webp"
                                relPath.endsWith(".png") -> "image/png"
                                relPath.endsWith(".jpg") || relPath.endsWith(".jpeg") -> "image/jpeg"
                                relPath.endsWith(".glb") -> "model/gltf-binary"
                                else -> "application/octet-stream"
                            }
                            WebResourceResponse(mime, "UTF-8", stream)
                        } catch (_: Throwable) {
                            null
                        }
                    }
                }
                loadUrl(customUrl ?: "https://appassets.androidplatform.net/index.html")
            }
        }
        return FrameLayout(divView.context)
    }

    override fun bindView(
        view: View,
        div: DivCustom,
        divView: Div2View,
        expressionResolver: ExpressionResolver,
        path: DivStatePath
    ) {
        if (view is FlipCardContainer) {
            bindFlipCard(view, div)
        }
    }

    override fun release(view: View, div: DivCustom) {
        if (view is FlipCardContainer) {
            view.unsubscribe?.invoke()
            view.unsubscribe = null
            view.frontView?.cleanup()
            view.frontView = null
            view.backView?.cleanup()
            view.backView = null
        } else if (view is WebView) {
            view.destroy()
        }
    }

    private fun bindFlipCard(container: FlipCardContainer, div: DivCustom) {
        container.unsubscribe?.invoke()
        container.unsubscribe = null
        container.removeAllViews()
        container.frontView?.cleanup()
        container.backView?.cleanup()
        container.frontView = null
        container.backView = null

        val divContext = divContextProvider() ?: return
        val props = div.customProps
        val flippedVar = props?.optString("flipped_variable")?.takeIf { it.isNotBlank() }
            ?: props?.optString("flipped")?.removePrefix("@{")?.removeSuffix("}")?.takeIf { it.isNotBlank() }
            ?: "flipped"
        val perspectivePx = props?.optDouble("perspective_px", 1200.0)?.toFloat() ?: 1200f
        val durationMs = props?.optLong("duration_ms", 600L)?.coerceAtLeast(0L) ?: 600L
        val cardId = div.id ?: "flip-card"
        val items = div.items ?: emptyList()

        @OptIn(com.yandex.div.data.DivModelInternalApi::class)
        fun makeFaceView(index: Int, suffix: String): Div2View? {
            val childDiv = items.getOrNull(index) ?: return null
            return Div2View(divContext).apply {
                layoutParams = FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                cameraDistance = FlipCardDivCustomAdapter.computeCameraDistancePx(
                    perspectivePx,
                    resources.displayMetrics.density
                )
                setData(
                    DivData(
                        logId = "${cardId}_$suffix",
                        states = listOf(DivData.State(div = childDiv, stateId = 0L))
                    ),
                    DivDataTag("${cardId}_$suffix")
                )
            }
        }

        val front = makeFaceView(0, "front")
        val back = makeFaceView(1, "back")
        container.frontView = front
        container.backView = back
        if (front != null) container.addView(front)
        if (back != null) container.addView(back)

        fun applyFlip(flipped: Boolean, animate: Boolean) {
            container.isFlipped = flipped
            val dir = if (host.isRtl) -1f else 1f
            val frontRot = if (flipped) dir * 180f else 0f
            val backRot = if (flipped) 0f else -dir * 180f
            front?.isClickable = !flipped
            back?.isClickable = flipped
            if (!animate || durationMs == 0L) {
                front?.rotationY = frontRot
                back?.rotationY = backRot
                front?.visibility = if (flipped) View.INVISIBLE else View.VISIBLE
                back?.visibility = if (flipped) View.VISIBLE else View.INVISIBLE
                return
            }
            val half = durationMs / 2L
            front?.animate()?.cancel()
            back?.animate()?.cancel()
            if (flipped) {
                front?.animate()?.rotationY(dir * 90f)?.setDuration(half)?.setListener(object : AnimatorListenerAdapter() {
                    override fun onAnimationEnd(animation: Animator) {
                        front.visibility = View.INVISIBLE
                        front.rotationY = frontRot
                        back?.rotationY = -dir * 90f
                        back?.visibility = View.VISIBLE
                        back?.animate()?.rotationY(0f)?.setDuration(half)?.setListener(null)?.start()
                    }
                })?.start() ?: run {
                    back?.visibility = View.VISIBLE
                    back?.rotationY = 0f
                }
            } else {
                back?.animate()?.rotationY(-dir * 90f)?.setDuration(half)?.setListener(object : AnimatorListenerAdapter() {
                    override fun onAnimationEnd(animation: Animator) {
                        back.visibility = View.INVISIBLE
                        back.rotationY = backRot
                        front?.rotationY = dir * 90f
                        front?.visibility = View.VISIBLE
                        front?.animate()?.rotationY(0f)?.setDuration(half)?.setListener(null)?.start()
                    }
                })?.start() ?: run {
                    front?.visibility = View.VISIBLE
                    front?.rotationY = 0f
                }
            }
        }

        val initial = host.variableController.getString(flippedVar, "no")
        applyFlip(FlipCardDivCustomAdapter.isTruthyFlip(initial), animate = false)

        container.setOnClickListener {
            host.variableController.setVariable(flippedVar, if (container.isFlipped) "no" else "yes")
        }

        container.unsubscribe = host.variableController.addListener { name, value ->
            if (name == flippedVar) {
                val next = FlipCardDivCustomAdapter.isTruthyFlip(value.toString())
                container.post {
                    if (next != container.isFlipped) {
                        applyFlip(next, animate = true)
                    }
                }
            }
        }
    }
}

private class OmnishellDivImageLoader(
    private val context: Context,
    private val client: OkHttpClient,
    private val executor: java.util.concurrent.ExecutorService
) : DivImageLoader {
    private fun decodeSvgToBitmap(svgBytes: ByteArray): Bitmap? {
        return try {
            val svg = SVG.getFromInputStream(ByteArrayInputStream(svgBytes))
            val viewBox = svg.documentViewBox
            val rawW = if (svg.documentWidth > 0f) svg.documentWidth else viewBox?.width() ?: 256f
            val rawH = if (svg.documentHeight > 0f) svg.documentHeight else viewBox?.height() ?: 256f
            val width = rawW.toInt().coerceIn(1, 2048)
            val height = rawH.toInt().coerceIn(1, 2048)
            svg.setDocumentWidth(width.toFloat())
            svg.setDocumentHeight(height.toFloat())
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            svg.renderToCanvas(canvas)
            bitmap
        } catch (_: Throwable) {
            null
        }
    }

    override fun loadImage(imageUrl: String, callback: DivImageDownloadCallback): LoadReference {
        val svgBytes = DivImageSupport.decodeSvgDataUri(imageUrl)
        if (svgBytes != null) {
            val svgBitmap = decodeSvgToBitmap(svgBytes)
            if (svgBitmap != null) {
                callback.onSuccess(CachedBitmap(svgBitmap, Uri.parse(imageUrl), com.yandex.div.core.images.BitmapSource.MEMORY))
            } else {
                callback.onError()
            }
            return LoadReference {}
        }
        val future = executor.submit {
            try {
                val req = Request.Builder().url(imageUrl).build()
                client.newCall(req).execute().use { resp ->
                    val bytes = resp.body?.bytes()
                    if (!resp.isSuccessful || bytes == null) {
                        callback.onError()
                        return@submit
                    }
                    val contentType = resp.header("Content-Type")?.lowercase() ?: ""
                    val isSvg = contentType.contains("image/svg") || imageUrl.substringBefore('?').endsWith(".svg", ignoreCase = true)
                    val bmp = if (isSvg) decodeSvgToBitmap(bytes) else BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    if (bmp != null) {
                        callback.onSuccess(CachedBitmap(bmp, Uri.parse(imageUrl), com.yandex.div.core.images.BitmapSource.NETWORK))
                    } else {
                        callback.onError()
                    }
                }
            } catch (_: Throwable) {
                callback.onError()
            }
        }
        return LoadReference { future.cancel(true) }
    }

    override fun loadImageBytes(imageUrl: String, callback: DivImageDownloadCallback): LoadReference =
        loadImage(imageUrl, callback)

    override fun loadImage(imageUrl: String, imageView: ImageView): LoadReference =
        loadImage(imageUrl, object : DivImageDownloadCallback() {
            override fun onSuccess(cachedBitmap: CachedBitmap) {
                imageView.post {
                    imageView.setImageDrawable(BitmapDrawable(context.resources, cachedBitmap.bitmap))
                }
            }
            override fun onSuccess(pictureDrawable: PictureDrawable) = Unit
            override fun onError() = Unit
        })
}
