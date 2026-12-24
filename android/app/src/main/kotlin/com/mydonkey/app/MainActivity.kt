package com.mydonkey.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.PictureInPictureParams
import android.app.UiModeManager
import android.content.ComponentCallbacks2
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.speech.RecognizerIntent
import android.util.Rational
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import kotlin.math.roundToInt
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject

class MainActivity : ComponentActivity() {

    companion object {
        private const val HOME_URL = "https://www.mydonkey.in"

        private val TRUSTED_HOST_SUFFIXES = listOf(
            "mydonkey.in",
            "nxsha.space",
            "vegaplay.im",
            "accounts.google.com",
            "accounts.youtube.com",
            "firebaseapp.com",
            "googleapis.com",
            "google.com",
            "gstatic.com",
            "appleid.apple.com",
            "apple.com",
            "razorpay.com",
            "youtube.com",
            "youtu.be"
        )
    }

    private var mainWebView: WebView? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermissionRequest: PermissionRequest? = null

    private var customVideoView by mutableStateOf<View?>(null)
    private var customVideoHostView: FrameLayout? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null

    private var isAirMouseEnabled by mutableStateOf(false)
    private var airMouseX by mutableFloatStateOf(0f)
    private var airMouseY by mutableFloatStateOf(0f)
    private var airMouseClicking by mutableStateOf(false)

    private val mainHandler = Handler(Looper.getMainLooper())
    private var dpadCenterLongPressHandled = false
    private val dpadCenterLongPressRunnable = Runnable {
        dpadCenterLongPressHandled = true
        toggleAirMouseMode(showToast = true)
    }

    private var isInitialLoading by mutableStateOf(true)
    private var loadProgress by mutableIntStateOf(0)
    private var hasNetworkError by mutableStateOf(false)
    private var errorDescription by mutableStateOf("Check your Wi-Fi or mobile data connection.")

    private var lastBackPressTime = 0L

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val req = pendingPermissionRequest ?: return@registerForActivityResult
        pendingPermissionRequest = null

        val grantedResources = mutableListOf<String>()
        for (res in req.resources) {
            when (res) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    val camGranted = results[Manifest.permission.CAMERA] == true ||
                        ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                    if (camGranted) grantedResources.add(res)
                }
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    val micGranted = results[Manifest.permission.RECORD_AUDIO] == true ||
                        ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                    if (micGranted) grantedResources.add(res)
                }
                PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID -> grantedResources.add(res)
            }
        }

        if (grantedResources.isNotEmpty()) {
            req.grant(grantedResources.toTypedArray())
        } else {
            req.deny()
        }
    }

    private val voiceSearchLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val matches = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
        val spoken = matches?.firstOrNull()?.trim().orEmpty()
        val payload = JSONObject().apply {
            put("query", spoken)
            if (result.resultCode != RESULT_OK && spoken.isEmpty()) {
                put("cancelled", true)
            }
        }.toString()
        mainWebView?.post {
            mainWebView?.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('mydonkey-voice-search', { detail: $payload }));",
                null
            )
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null
        val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        callback.onReceiveValue(uris)
    }

    inner class MyDonkeyAndroidBridge {
        @JavascriptInterface
        fun isAndroidApp(): Boolean = true

        @JavascriptInterface
        fun isTv(): Boolean = isTelevisionDevice()

        @JavascriptInterface
        fun canUseCustomTabs(): Boolean = !isTelevisionDevice()

        @JavascriptInterface
        fun isAirMouseEnabled(): Boolean = isAirMouseEnabled

        @JavascriptInterface
        fun toggleAirMouse(): Boolean {
            runOnUiThread {
                toggleAirMouseMode(showToast = true)
            }
            return !isAirMouseEnabled
        }

        @JavascriptInterface
        fun setAirMouseEnabled(enabled: Boolean) {
            runOnUiThread {
                if (isAirMouseEnabled != enabled) {
                    toggleAirMouseMode(showToast = true)
                }
            }
        }

        @JavascriptInterface
        fun openAuthTab(url: String) {
            if (!isTrustedHost(url) || !url.startsWith("https://")) return
            runOnUiThread {
                launchAuthInSystemBrowser(url)
            }
        }

        @JavascriptInterface
        fun startVoiceSearch() {
            runOnUiThread {
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak movie or TV show name...")
                }
                runCatching {
                    voiceSearchLauncher.launch(intent)
                }.onFailure {
                    val payload = JSONObject().apply {
                        put("error", "Voice search service is unavailable on this device.")
                    }.toString()
                    mainWebView?.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('mydonkey-voice-search', { detail: $payload }));",
                        null
                    )
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT)
        )
        WindowCompat.setDecorFitsSystemWindows(window, false)

        if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        val initialUrl = extractInitialUrl(intent)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    isAirMouseEnabled -> toggleAirMouseMode(showToast = false)
                    customVideoView != null -> exitFullscreenVideo()
                    mainWebView?.canGoBack() == true -> mainWebView?.goBack()
                    else -> {
                        val now = System.currentTimeMillis()
                        if (now - lastBackPressTime < 2000L) {
                            finish()
                        } else {
                            lastBackPressTime = now
                            Toast.makeText(this@MainActivity, "Press back again to exit", Toast.LENGTH_SHORT).show()
                        }
                    }
                }
            }
        })

        setContent {
            MyDonkeyAppScreen(
                initialUrl = initialUrl,
                isInitialLoading = isInitialLoading,
                loadProgress = loadProgress,
                hasNetworkError = hasNetworkError,
                errorDescription = errorDescription,
                customVideoView = customVideoView,
                isAirMouseEnabled = isAirMouseEnabled,
                airMouseX = airMouseX,
                airMouseY = airMouseY,
                airMouseClicking = airMouseClicking,
                onCustomVideoHostReady = { host -> customVideoHostView = host },
                onRetry = { retryLoad() },
                onOpenNetworkSettings = {
                    runCatching {
                        startActivity(Intent(Settings.ACTION_WIRELESS_SETTINGS))
                    }
                },
                onCreateMainWebView = { createConfiguredWebView(it) }
            )
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)

        val data = intent.data ?: return
        if (data.scheme?.lowercase() == "mydonkey" && data.host?.lowercase() == "auth-callback") {
            val sessionId = data.getQueryParameter("sessionId").orEmpty()
            val cancelled = data.getQueryParameter("cancelled") == "1"
            val payload = JSONObject().apply {
                put("sessionId", sessionId)
                put("cancelled", cancelled)
            }.toString()

            mainWebView?.post {
                mainWebView?.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mydonkey-app-auth-callback', { detail: $payload }));",
                    null
                )
            }
            return
        }

        val url = extractInitialUrl(intent)
        if (url != HOME_URL) {
            hasNetworkError = false
            mainWebView?.loadUrl(url)
        }
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (customVideoView != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val canPip = packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
            if (canPip) {
                runCatching {
                    val params = PictureInPictureParams.Builder()
                        .setAspectRatio(Rational(16, 9))
                        .build()
                    enterPictureInPictureMode(params)
                }
            }
        }
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        if (!isInPictureInPictureMode && customVideoView != null) {
            setSystemBarsVisible(false)
        }
    }

    override fun onResume() {
        super.onResume()
        mainWebView?.onResume()
    }

    override fun onPause() {
        mainWebView?.onPause()
        super.onPause()
    }

    override fun onLowMemory() {
        super.onLowMemory()
        mainWebView?.clearCache(false)
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            mainWebView?.clearCache(false)
        }
    }

    private fun getActiveCursorTargetView(): View? {
        return customVideoHostView ?: mainWebView
    }

    private fun toggleAirMouseMode(showToast: Boolean) {
        val next = !isAirMouseEnabled
        isAirMouseEnabled = next
        if (next) {
            val target = getActiveCursorTargetView()
            val w = (target?.width ?: window.decorView.width).coerceAtLeast(1)
            val h = (target?.height ?: window.decorView.height).coerceAtLeast(1)
            if (airMouseX <= 0f || airMouseY <= 0f || airMouseX >= w || airMouseY >= h) {
                airMouseX = w / 2f
                airMouseY = h / 2f
            }
            dispatchAirMouseHover(target)
            if (showToast) {
                Toast.makeText(
                    this,
                    "Air-Mouse ON: D-pad moves pointer, OK clicks, Menu/Back exits",
                    Toast.LENGTH_SHORT
                ).show()
            }
        } else {
            if (showToast) {
                Toast.makeText(this, "Air-Mouse OFF", Toast.LENGTH_SHORT).show()
            }
        }
        mainWebView?.post {
            mainWebView?.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('mydonkey-airmouse-changed', { detail: { enabled: $next } }));",
                null
            )
        }
    }

    private fun dispatchAirMouseHover(target: View?) {
        val view = target ?: return
        val now = SystemClock.uptimeMillis()
        val hover = MotionEvent.obtain(
            now,
            now,
            MotionEvent.ACTION_HOVER_MOVE,
            airMouseX,
            airMouseY,
            0
        ).apply {
            source = InputDevice.SOURCE_MOUSE
        }
        view.dispatchGenericMotionEvent(hover)
        hover.recycle()
    }

    private fun dispatchAirMouseScroll(target: View?, vScrollDelta: Float) {
        val view = target ?: return
        val now = SystemClock.uptimeMillis()
        val props = arrayOf(
            MotionEvent.PointerProperties().apply {
                id = 0
                toolType = MotionEvent.TOOL_TYPE_MOUSE
            }
        )
        val coords = arrayOf(
            MotionEvent.PointerCoords().apply {
                x = airMouseX
                y = airMouseY
                setAxisValue(MotionEvent.AXIS_VSCROLL, vScrollDelta)
            }
        )
        val scroll = MotionEvent.obtain(
            now,
            now,
            MotionEvent.ACTION_SCROLL,
            1,
            props,
            coords,
            0,
            0,
            1f,
            1f,
            0,
            0,
            InputDevice.SOURCE_MOUSE,
            0
        )
        view.dispatchGenericMotionEvent(scroll)
        scroll.recycle()
    }

    private fun dispatchAirMouseClick() {
        val view = getActiveCursorTargetView() ?: return
        val downTime = SystemClock.uptimeMillis()
        val down = MotionEvent.obtain(
            downTime,
            downTime,
            MotionEvent.ACTION_DOWN,
            airMouseX,
            airMouseY,
            0
        ).apply {
            source = InputDevice.SOURCE_TOUCHSCREEN
        }
        val up = MotionEvent.obtain(
            downTime,
            downTime + 35L,
            MotionEvent.ACTION_UP,
            airMouseX,
            airMouseY,
            0
        ).apply {
            source = InputDevice.SOURCE_TOUCHSCREEN
        }
        view.dispatchTouchEvent(down)
        view.dispatchTouchEvent(up)
        down.recycle()
        up.recycle()

        airMouseClicking = true
        mainHandler.postDelayed({ airMouseClicking = false }, 160L)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val keyCode = event.keyCode

        // Hardware Menu / Info / Top-Menu / F2 toggles Air-Mouse Cursor cleanly from any TV remote
        if (keyCode == KeyEvent.KEYCODE_MENU ||
            keyCode == KeyEvent.KEYCODE_INFO ||
            keyCode == KeyEvent.KEYCODE_MEDIA_TOP_MENU ||
            keyCode == KeyEvent.KEYCODE_BOOKMARK ||
            keyCode == KeyEvent.KEYCODE_F2
        ) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                toggleAirMouseMode(showToast = true)
            }
            return true
        }

        // Long-press OK / Enter toggles Air-Mouse ON/OFF so standard 4-button remotes can toggle without Menu key
        if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER ||
            keyCode == KeyEvent.KEYCODE_ENTER ||
            keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER
        ) {
            if (event.action == KeyEvent.ACTION_DOWN) {
                if (event.repeatCount == 0) {
                    dpadCenterLongPressHandled = false
                    mainHandler.removeCallbacks(dpadCenterLongPressRunnable)
                    mainHandler.postDelayed(dpadCenterLongPressRunnable, 550L)
                }
                if (isAirMouseEnabled) {
                    return true
                }
            } else if (event.action == KeyEvent.ACTION_UP) {
                mainHandler.removeCallbacks(dpadCenterLongPressRunnable)
                if (dpadCenterLongPressHandled) {
                    dpadCenterLongPressHandled = false
                    return true
                }
                if (isAirMouseEnabled) {
                    dispatchAirMouseClick()
                    return true
                }
            }
        }

        if (isAirMouseEnabled) {
            when (keyCode) {
                KeyEvent.KEYCODE_DPAD_UP,
                KeyEvent.KEYCODE_DPAD_DOWN,
                KeyEvent.KEYCODE_DPAD_LEFT,
                KeyEvent.KEYCODE_DPAD_RIGHT -> {
                    if (event.action == KeyEvent.ACTION_DOWN) {
                        val target = getActiveCursorTargetView()
                        val w = (target?.width ?: window.decorView.width).toFloat().coerceAtLeast(100f)
                        val h = (target?.height ?: window.decorView.height).toFloat().coerceAtLeast(100f)
                        val baseStep = resources.displayMetrics.density * 13f
                        val accel = 1f + (event.repeatCount.coerceAtMost(12) * 0.22f)
                        val step = baseStep * accel

                        var nextX = airMouseX
                        var nextY = airMouseY
                        when (keyCode) {
                            KeyEvent.KEYCODE_DPAD_UP -> {
                                if (airMouseY <= 8f) dispatchAirMouseScroll(target, 1.5f)
                                nextY -= step
                            }
                            KeyEvent.KEYCODE_DPAD_DOWN -> {
                                if (airMouseY >= h - 8f) dispatchAirMouseScroll(target, -1.5f)
                                nextY += step
                            }
                            KeyEvent.KEYCODE_DPAD_LEFT -> nextX -= step
                            KeyEvent.KEYCODE_DPAD_RIGHT -> nextX += step
                        }
                        airMouseX = nextX.coerceIn(2f, w - 2f)
                        airMouseY = nextY.coerceIn(2f, h - 2f)
                        dispatchAirMouseHover(target)
                    }
                    return true
                }
                KeyEvent.KEYCODE_PAGE_UP,
                KeyEvent.KEYCODE_CHANNEL_UP -> {
                    if (event.action == KeyEvent.ACTION_DOWN) {
                        dispatchAirMouseScroll(getActiveCursorTargetView(), 2.5f)
                    }
                    return true
                }
                KeyEvent.KEYCODE_PAGE_DOWN,
                KeyEvent.KEYCODE_CHANNEL_DOWN -> {
                    if (event.action == KeyEvent.ACTION_DOWN) {
                        dispatchAirMouseScroll(getActiveCursorTargetView(), -2.5f)
                    }
                    return true
                }
            }
        }

        return super.dispatchKeyEvent(event)
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(dpadCenterLongPressRunnable)
        mainWebView?.apply {
            stopLoading()
            destroy()
        }
        mainWebView = null
        super.onDestroy()
    }

    private fun extractInitialUrl(intent: Intent?): String {
        val data = intent?.data ?: return HOME_URL
        val host = data.host?.lowercase() ?: return HOME_URL
        return if (host == "mydonkey.in" || host == "www.mydonkey.in") {
            data.toString().replaceFirst("http://", "https://")
        } else {
            HOME_URL
        }
    }

    private fun isTelevisionDevice(): Boolean {
        val uiModeManager = getSystemService(UI_MODE_SERVICE) as? UiModeManager
        val isTvMode = uiModeManager?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION
        val hasLeanback = packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
        return isTvMode || hasLeanback
    }

    private fun findExternalBrowserPackage(): String? {
        val probeIntent = Intent(Intent.ACTION_VIEW, Uri.parse("https://accounts.google.com")).apply {
            addCategory(Intent.CATEGORY_BROWSABLE)
        }
        val resolved = runCatching {
            packageManager.queryIntentActivities(probeIntent, PackageManager.MATCH_DEFAULT_ONLY)
        }.getOrNull().orEmpty()

        val candidates = resolved
            .mapNotNull { it.activityInfo?.packageName }
            .filter { it != packageName }
            .distinct()

        return candidates.firstOrNull { it == "com.android.chrome" }
            ?: candidates.firstOrNull { it.contains("chrome") || it.contains("browser") }
            ?: candidates.firstOrNull()
    }

    private fun launchAuthInSystemBrowser(url: String) {
        val uri = Uri.parse(url)
        val browserPkg = findExternalBrowserPackage()

        // Launch directly in the user's real external browser (e.g. Chrome) so existing Google accounts are already signed in
        val launchedBrowser = runCatching {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (!browserPkg.isNullOrBlank()) {
                    setPackage(browserPkg)
                }
            }
            startActivity(intent)
            true
        }.getOrDefault(false)

        if (!launchedBrowser) {
            runCatching {
                val colorScheme = CustomTabColorSchemeParams.Builder()
                    .setToolbarColor(AndroidColor.parseColor("#0A0A0C"))
                    .build()
                CustomTabsIntent.Builder()
                    .setDefaultColorSchemeParams(colorScheme)
                    .setShowTitle(true)
                    .build()
                    .launchUrl(this, uri)
            }.onFailure {
                openExternalUrl(url)
            }
        }
    }

    private fun isNetworkAvailable(): Boolean {
        val cm = getSystemService(CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        val activeNetwork = cm.activeNetwork ?: return false
        val capabilities = cm.getNetworkCapabilities(activeNetwork) ?: return false
        return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun isTrustedHost(urlString: String?): Boolean {
        if (urlString.isNullOrBlank()) return false
        if (urlString == "about:blank") return true
        val host = runCatching { Uri.parse(urlString).host?.lowercase() }.getOrNull() ?: return false
        return TRUSTED_HOST_SUFFIXES.any { suffix ->
            host == suffix || host.endsWith(".$suffix")
        }
    }

    private fun retryLoad() {
        hasNetworkError = false
        isInitialLoading = true
        val webView = mainWebView ?: return
        val target = webView.url
        if (target.isNullOrBlank() || target == "about:blank") {
            webView.loadUrl(HOME_URL)
        } else {
            webView.reload()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun applyCommonWebSettings(settings: WebSettings) {
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(false)
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        settings.allowFileAccess = true
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.textZoom = 100

        // Clean UA without '; wv' so Google Auth works cleanly on redirect without blocked-webview errors
        val defaultUa = settings.userAgentString ?: ""
        val cleanUa = defaultUa
            .replace("; wv", "")
            .replace("Version/4.0 ", "")
            .replace(Regex("\\s+"), " ")
            .trim()
        val tvSuffix = if (isTelevisionDevice() && !cleanUa.contains("Android TV", ignoreCase = true)) {
            " Android TV"
        } else {
            ""
        }
        settings.userAgentString = "$cleanUa$tvSuffix"
        settings.allowContentAccess = true
    }

    private fun createConfiguredWebView(initialUrl: String): WebView {
        val webView = WebView(this).apply {
            setBackgroundColor(AndroidColor.parseColor("#0A0A0C"))
            overScrollMode = View.OVER_SCROLL_NEVER
            isFocusable = true
            isFocusableInTouchMode = true
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        applyCommonWebSettings(webView.settings)
        webView.setLayerType(View.LAYER_TYPE_NONE, null)
        webView.addJavascriptInterface(MyDonkeyAndroidBridge(), "MyDonkeyAndroid")

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            if (url.startsWith("http://") || url.startsWith("https://")) {
                runCatching {
                    val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                    val request = DownloadManager.Request(Uri.parse(url)).apply {
                        setMimeType(mimeType)
                        addRequestHeader("User-Agent", userAgent)
                        setTitle(fileName)
                        setDescription("Downloading from My Donkey")
                        setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                    }
                    val dm = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
                    dm.enqueue(request)
                    Toast.makeText(this, "Downloading $fileName", Toast.LENGTH_SHORT).show()
                }.onFailure {
                    openExternalUrl(url)
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (!url.isNullOrBlank() && url != "about:blank") {
                    hasNetworkError = false
                }
            }

            override fun onPageCommitVisible(view: WebView?, url: String?) {
                super.onPageCommitVisible(view, url)
                isInitialLoading = false
                if (isTelevisionDevice()) {
                    view?.requestFocus()
                }
                CookieManager.getInstance().flush()
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                isInitialLoading = false
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    isInitialLoading = false
                    hasNetworkError = true
                    errorDescription = if (!isNetworkAvailable()) {
                        "You appear to be offline. Connect to Wi-Fi or mobile data and retry."
                    } else {
                        "Unable to reach My Donkey servers (${error?.description ?: "Network error"})."
                    }
                }
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase() ?: return false
                val urlStr = uri.toString()

                if (scheme == "http" || scheme == "https") {
                    // Allow nested player subframes inside sandboxed video embeds (e.g. Nxsha mirrors)
                    if (!request.isForMainFrame) {
                        return false
                    }
                    if (isTrustedHost(urlStr)) {
                        return false
                    }
                    return if (request.hasGesture()) {
                        openExternalUrl(urlStr)
                        true
                    } else {
                        true
                    }
                }

                if (scheme == "intent") {
                    runCatching {
                        val parsed = Intent.parseUri(urlStr, Intent.URI_INTENT_SCHEME)
                        if (parsed.resolveActivity(packageManager) != null) {
                            startActivity(parsed)
                        } else {
                            val fallbackUrl = parsed.getStringExtra("browser_fallback_url")
                            if (!fallbackUrl.isNullOrBlank()) openExternalUrl(fallbackUrl)
                        }
                    }
                    return true
                }

                if (scheme == "mailto" || scheme == "tel" || scheme == "whatsapp") {
                    openExternalUrl(urlStr)
                    return true
                }

                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun getDefaultVideoPoster(): Bitmap {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
            }

            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                loadProgress = newProgress
                if (newProgress >= 65 && isInitialLoading) {
                    isInitialLoading = false
                }
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (view == null) return
                if (customVideoView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                customVideoView = view
                customViewCallback = callback
                window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                setSystemBarsVisible(false)
                if (!isTelevisionDevice()) {
                    requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                }
            }

            override fun onHideCustomView() {
                exitFullscreenVideo()
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                runOnUiThread {
                    handleWebPermissionRequest(request)
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val chooserIntent = runCatching { fileChooserParams?.createIntent() }.getOrNull()
                    ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "image/*"
                    }
                return runCatching {
                    fileChooserLauncher.launch(chooserIntent)
                    true
                }.getOrElse {
                    filePathCallback = null
                    false
                }
            }
        }

        mainWebView = webView
        webView.loadUrl(initialUrl)
        return webView
    }

    private fun handleWebPermissionRequest(request: PermissionRequest) {
        val neededPermissions = mutableListOf<String>()
        val alreadyGranted = mutableListOf<String>()

        for (resource in request.resources) {
            when (resource) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        alreadyGranted.add(resource)
                    } else {
                        neededPermissions.add(Manifest.permission.CAMERA)
                    }
                }
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        alreadyGranted.add(resource)
                    } else {
                        neededPermissions.add(Manifest.permission.RECORD_AUDIO)
                    }
                }
                PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID -> {
                    alreadyGranted.add(resource)
                }
            }
        }

        if (neededPermissions.isEmpty()) {
            if (alreadyGranted.isNotEmpty()) {
                request.grant(alreadyGranted.toTypedArray())
            } else {
                request.deny()
            }
        } else {
            pendingPermissionRequest?.deny()
            pendingPermissionRequest = request
            permissionLauncher.launch(neededPermissions.toTypedArray())
        }
    }

    private fun exitFullscreenVideo() {
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        customVideoHostView = null
        customVideoView = null
        window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setSystemBarsVisible(true)
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }

    private fun setSystemBarsVisible(visible: Boolean) {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        if (visible) {
            controller.show(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    private fun openExternalUrl(url: String) {
        runCatching {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        }
    }
}

@Composable
private fun MyDonkeyAppScreen(
    initialUrl: String,
    isInitialLoading: Boolean,
    loadProgress: Int,
    hasNetworkError: Boolean,
    errorDescription: String,
    customVideoView: View?,
    isAirMouseEnabled: Boolean,
    airMouseX: Float,
    airMouseY: Float,
    airMouseClicking: Boolean,
    onCustomVideoHostReady: (FrameLayout?) -> Unit,
    onRetry: () -> Unit,
    onOpenNetworkSettings: () -> Unit,
    onCreateMainWebView: (String) -> WebView
) {
    val containerModifier = if (customVideoView != null) {
        Modifier
            .fillMaxSize()
            .background(Color.Black)
    } else {
        Modifier
            .fillMaxSize()
            .background(Color(0xFF0A0A0C))
            .windowInsetsPadding(WindowInsets.safeDrawing)
    }

    Box(modifier = containerModifier) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { onCreateMainWebView(initialUrl) }
        )

        if (customVideoView != null) {
            AndroidView(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black),
                factory = { context ->
                    FrameLayout(context).apply {
                        (customVideoView.parent as? ViewGroup)?.removeView(customVideoView)
                        addView(
                            customVideoView,
                            FrameLayout.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.MATCH_PARENT
                            )
                        )
                        onCustomVideoHostReady(this)
                    }
                }
            )
        } else {
            onCustomVideoHostReady(null)
        }

        if (isAirMouseEnabled) {
            AirMouseCursorOverlay(
                xPx = airMouseX,
                yPx = airMouseY,
                clicking = airMouseClicking
            )
        }

        if (hasNetworkError && customVideoView == null) {
            OfflineOverlay(
                message = errorDescription,
                onRetry = onRetry,
                onOpenNetworkSettings = onOpenNetworkSettings
            )
        }

        AnimatedVisibility(
            visible = isInitialLoading && !hasNetworkError,
            enter = fadeIn(),
            exit = fadeOut()
        ) {
            LaunchSplashOverlay(progress = loadProgress)
        }
    }
}

@Composable
private fun AirMouseCursorOverlay(
    xPx: Float,
    yPx: Float,
    clicking: Boolean
) {
    Box(modifier = Modifier.fillMaxSize()) {
        // Mode hint badge at top center
        Row(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = 12.dp)
                .clip(RoundedCornerShape(50))
                .background(Color.Black.copy(alpha = 0.72f))
                .border(1.dp, Color.White.copy(alpha = 0.18f), RoundedCornerShape(50))
                .padding(horizontal = 12.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(7.dp)
                    .clip(CircleShape)
                    .background(Color(0xFFE50914))
            )
            Text(
                text = "Air-Mouse · D-Pad Move · OK Click · Back Exit",
                color = Color.White,
                fontSize = 11.sp,
                fontWeight = FontWeight.Medium
            )
        }

        // High-contrast pointer centered at (xPx, yPx)
        val radiusPx = if (clicking) 14 else 18
        val cursorSize = if (clicking) 22.dp else 28.dp
        Box(
            modifier = Modifier
                .offset {
                    IntOffset(
                        (xPx - radiusPx).roundToInt(),
                        (yPx - radiusPx).roundToInt()
                    )
                }
                .size(cursorSize)
                .shadow(10.dp, CircleShape, ambientColor = Color(0xFFE50914), spotColor = Color(0xFFE50914))
                .clip(CircleShape)
                .background(
                    if (clicking) Color(0xFFE50914).copy(alpha = 0.55f)
                    else Color.Black.copy(alpha = 0.35f)
                )
                .border(2.5.dp, Color.White, CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Box(
                modifier = Modifier
                    .size(6.dp)
                    .clip(CircleShape)
                    .background(Color(0xFFE50914))
            )
        }
    }
}

@Composable
private fun LaunchSplashOverlay(progress: Int) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0A0A0C)),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier
                .padding(horizontal = 32.dp)
                .widthIn(max = 320.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Image(
                painter = painterResource(id = R.drawable.mydonkey_logo),
                contentDescription = "My Donkey",
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .height(72.dp)
                    .fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(28.dp))
            LinearProgressIndicator(
                progress = { (progress.coerceIn(10, 100)) / 100f },
                modifier = Modifier
                    .width(180.dp)
                    .height(3.dp)
                    .clip(RoundedCornerShape(50)),
                color = Color(0xFFE50914),
                trackColor = Color.White.copy(alpha = 0.12f)
            )
        }
    }
}

@Composable
private fun OfflineOverlay(
    message: String,
    onRetry: () -> Unit,
    onOpenNetworkSettings: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0A0A0C))
            .padding(24.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = 420.dp)
                .clip(RoundedCornerShape(24.dp))
                .background(Color(0xFF141418))
                .border(1.dp, Color.White.copy(alpha = 0.1f), RoundedCornerShape(24.dp))
                .padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Image(
                painter = painterResource(id = R.drawable.mydonkey_logo),
                contentDescription = "My Donkey",
                contentScale = ContentScale.Fit,
                modifier = Modifier.height(48.dp)
            )
            Spacer(modifier = Modifier.height(20.dp))
            Text(
                text = "Connection Unavailable",
                color = Color.White,
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(10.dp))
            Text(
                text = message,
                color = Color(0xFFA1A1AA),
                fontSize = 14.sp,
                lineHeight = 20.sp,
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(24.dp))
            Button(
                onClick = onRetry,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = Color(0xFFE50914),
                    contentColor = Color.White
                )
            ) {
                Text(text = "Retry Connection", fontWeight = FontWeight.Bold, fontSize = 15.sp)
            }
            Spacer(modifier = Modifier.height(10.dp))
            OutlinedButton(
                onClick = onOpenNetworkSettings,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(46.dp),
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.16f))
            ) {
                Text(text = "Network Settings", color = Color.White, fontSize = 14.sp)
            }
        }
    }
}
