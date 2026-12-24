package pro.watchwave.app;

import android.app.Activity;
import android.app.Dialog;
import android.app.DownloadManager;
import android.app.PictureInPictureParams;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.ContentUris;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.inputmethod.InputMethodManager;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebHistoryItem;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.util.Rational;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.Closeable;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

public final class MainActivity extends Activity {
    private static final String HOME_URL = "https://watchwave.pro/";
    private static final String LATEST_RELEASE_API =
            "https://api.github.com/repos/theSideQuestNPC/WatchWave/releases?per_page=20";
    private static final String LOG_TAG = "WatchWave";
    private static final int PAGE_BACKGROUND = 0xFF141414;
    private static final float STATUS_BAR_FALLBACK_CSS_PX = 28f;
    private static final int INSTALL_PERMISSION_REQUEST = 4107;
    private static final String APK_MIME_TYPE = "application/vnd.android.package-archive";
    private static final String UPDATE_STATE_PREFERENCES = "mandatory_update_state";
    private static final long UPDATE_CHECK_RETRY_DELAY_MS = 5 * 60 * 1000L;
    /** Content is laid out behind both bars; nothing is pushed away from the screen edges. */
    private static final int EDGE_TO_EDGE_FLAGS = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
    private FrameLayout root;
    private WebView webView;
    private ProgressBar progressBar;
    private View loadingCover;
    private View fullscreenView;
    private View errorView;
    private ConnectivityManager.NetworkCallback networkCallback;
    /** True while the visible status view is the offline one. */
    private boolean statusOffline;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private android.window.OnBackInvokedCallback backCallback;
    private boolean mediaPlaying;
    private boolean barsHidden;
    /** Settings toggle, off by default: forces landscape when a video goes fullscreen. */
    private boolean autoLandscapeEnabled;
    private static final String APP_SETTINGS_PREFERENCES = "app_settings";
    private static final String AUTO_LANDSCAPE_PREFERENCE_KEY = "auto_landscape_enabled";
    private static final String DOWNLOAD_FOLDER_PREFERENCE_KEY = "download_folder_name";
    private static final String DEFAULT_DOWNLOAD_FOLDER = "WatchWave";
    /** Same-origin path the page fetches downloaded files from for in-app playback. */
    private static final String DOWNLOADS_SERVE_PREFIX = "/__ww_downloads__/";
    private static final Set<String> PLAYABLE_EXTENSIONS =
            new HashSet<>(java.util.Arrays.asList("mp4", "webm", "m4v", "mov", "3gp"));
    private String downloadFolderName;
    private int safeTopPx;
    private int safeBottomPx;
    private int safeLeftPx;
    private int safeRightPx;
    private boolean insetsInjected;
    private boolean backNavigationPending;
    private long pageLoadGeneration;
    private float downX;
    private float downY;
    private int lastBottomInset;
    private boolean keyboardVisible;
    private long keyboardDismissedTime;
    private final Handler updateHandler = new Handler(Looper.getMainLooper());
    private Dialog updateDialog;
    private TextView updateMessage;
    private TextView updateProgressLabel;
    private TextView updateProgressPercent;
    private TextView updateAction;
    private LinearLayout updateProgressContainer;
    private ProgressBar updateProgressBar;
    private Uri completedUpdateUri;
    private String pendingUpdateCurrentVersion;
    private String pendingUpdateVersion;
    private String pendingUpdateUrl;
    private long pendingUpdateSize;
    private String pendingUpdateNotes;
    private final Runnable updateProgressPoll = new Runnable() {
        @Override
        public void run() {
            pollUpdateProgress();
        }
    };
    private UpdateRelease deferredUpdate;
    private long updateDownloadId = -1;
    private boolean updateReceiverRegistered;
    private boolean activityResumed;
    private boolean updateCheckInFlight;
    private boolean updateCheckCompleted;
    private final Runnable updateCheckRetry = this::checkForUpdate;
    private final BroadcastReceiver updateDownloadReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) {
                long completedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                if (completedId == updateDownloadId) handleUpdateDownloadComplete(completedId);
            }
        }
    };

    /**
     * Hooks the page up to the native shell: the app marker class for the Android-only
     * edge-to-edge CSS, plus media/PiP state. The safe-area CSS variables are injected
     * separately by {@link #injectSafeInsets()} whenever the window insets change.
     */
    private static final String INJECT_PAGE_SCRIPT =
            "(function(){"
            + "if(!document.documentElement)return;"
            + "document.documentElement.classList.add('android-app');"
            + "var sid='watchwave-android-safe-area';"
            + "var st=document.getElementById(sid);if(!st){st=document.createElement('style');st.id=sid;}"
            + "st.textContent='html.android-app::before{background:transparent!important}html.android-app header.wwave-header>[aria-hidden=\"true\"]{opacity:0!important}html.android-app header.wwave-header{box-sizing:content-box;padding-top:var(--safe-top,28px)!important}html.android-app [data-mobile-safe-page]{padding-top:var(--safe-top,28px)!important}html.android-app [data-mobile-safe-page] .ww-hero-wrap{margin-top:calc(0px - var(--safe-top,28px))!important}html.android-app [data-mobile-safe-page] .ww-hero-wrap>div:nth-child(2){height:min(calc(86svh + var(--safe-top,28px)),calc(100svh - 120px + var(--safe-top,28px) - var(--safe-bottom,0px)))!important;min-height:0!important}@media (min-width:640px){html.android-app [data-mobile-safe-page] .ww-hero-wrap>div:nth-child(2){height:min(calc(82vh + var(--safe-top,28px)),calc(100vh - 120px + var(--safe-top,28px) - var(--safe-bottom,0px)))!important}}@media (min-width:768px){html.android-app [data-mobile-safe-page] .ww-hero-wrap>div:nth-child(2){height:clamp(0px,calc(84vh + var(--safe-top,28px) - var(--safe-bottom,0px)),900px)!important;min-height:0!important}}@media (max-width:359px){html.android-app [data-ww-dock] nav{zoom:.92!important}}html.android-app [data-mobile-safe-page] .profile-picker-viewport{height:calc(100dvh - var(--safe-top,28px))!important}html.android-app [role=\"dialog\"][aria-labelledby=\"settings-title\"]{padding-top:var(--safe-top,28px)!important}html.android-app main[data-tv-content]:has([role=\"dialog\"][aria-labelledby=\"settings-title\"]){position:relative!important;z-index:150!important}html.android-app .christmas-ambient-decoration,html.android-app .christmas-snow-layer,html.android-app .christmas-snow-canvas{display:none!important}html.android-app [data-top-progress-bar],html.android-app [aria-hidden][class~=\"fixed\"][class~=\"top-0\"][class~=\"left-0\"][class~=\"right-0\"][class~=\"h-[3px]\"]{display:none!important}';"
            + "st.textContent+='html.android-app,html.android-app body,html.android-app #root{background-color:#141414!important}html.android-app [data-mobile-safe-page] .ww-hero-wrap{padding-top:0!important;padding-bottom:0!important}html.android-app [data-mobile-safe-page] .ww-hero-wrap>.ww-hero-surface{height:100dvh!important;min-height:0!important}@media (min-width:640px){html.android-app [data-mobile-safe-page] .ww-hero-wrap>.ww-hero-surface{height:min(calc(82vh + 60px - var(--ww-header-content-height,68px)),calc(100vh - 60px - var(--ww-header-content-height,68px) - var(--safe-bottom,0px)))!important}}@media (min-width:768px){html.android-app [data-mobile-safe-page] .ww-hero-wrap>.ww-hero-surface{height:clamp(0px,min(calc(84vh + 60px - var(--ww-header-content-height,68px) - var(--safe-bottom,0px)),calc(960px - var(--safe-top,28px) - var(--ww-header-content-height,68px))),900px)!important;min-height:0!important}}html.android-app [data-profile-picker-background]{position:fixed!important}html.android-app [data-profile-picker-shade]{-webkit-mask-image:linear-gradient(to bottom,transparent 0,black calc(var(--safe-top,28px) + 120px))!important;mask-image:linear-gradient(to bottom,transparent 0,black calc(var(--safe-top,28px) + 120px))!important}html.android-app [role=\"dialog\"][aria-labelledby=\"settings-title\"] button[aria-label=\"Back to settings\"]{display:grid!important}';"
            + "st.textContent+='@media (min-width:768px) and (orientation:landscape){html.android-app [data-mobile-safe-page] .ww-hero-wrap>.ww-hero-surface{height:100dvh!important;min-height:0!important}html.android-app [data-mobile-safe-page] .ww-hero-content{bottom:136px!important}}';"
            + "(document.head||document.documentElement).appendChild(st);"
            + "if(window.__watchwaveNativeHooks)return;window.__watchwaveNativeHooks=true;"
            + "var hideErrorToasts=function(){document.querySelectorAll('[data-sonner-toast]').forEach(function(t){"
            + "var text=(t.textContent||'').replace(/\\s+/g,' ').trim();"
            + "if(/^Something went wrong\\s*Script error\\.?$/i.test(text))t.style.setProperty('display','none','important');});};"
            + "hideErrorToasts();new MutationObserver(hideErrorToasts).observe(document.documentElement,{childList:true,subtree:true});"
            + "var sync=function(e){try{var x=e&&e.target;if(x&&(x.tagName==='VIDEO'||x.tagName==='AUDIO'))Android.setMediaState(!x.paused&&!x.ended,x.tagName==='VIDEO');}catch(err){}};"
            + "document.addEventListener('play',sync,true);"
            + "document.addEventListener('pause',sync,true);"
            + "document.addEventListener('ended',sync,true);"
            + "document.addEventListener('webkitfullscreenchange',function(){if(document.webkitFullscreenElement)Android.enterFullscreen();},true);"
            + "window.addEventListener('pagehide',function(){Android.exitFullscreen();});"
            + "})();";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        autoLandscapeEnabled = getSharedPreferences(APP_SETTINGS_PREFERENCES, MODE_PRIVATE)
                .getBoolean(AUTO_LANDSCAPE_PREFERENCE_KEY, false);
        downloadFolderName = getSharedPreferences(APP_SETTINGS_PREFERENCES, MODE_PRIVATE)
                .getString(DOWNLOAD_FOLDER_PREFERENCE_KEY, DEFAULT_DOWNLOAD_FOLDER);
        setPlayerOrientation(false);
        enableEdgeToEdge();
        root = new FrameLayout(this) {
            @Override
            public boolean dispatchTouchEvent(MotionEvent event) {
                if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    downX = event.getX();
                    downY = event.getY();
                } else if (event.getActionMasked() == MotionEvent.ACTION_UP) {
                    handleNativeGesture(event.getX(), event.getY());
                }
                return super.dispatchTouchEvent(event);
            }
        };
        // Keep the edge-to-edge launch surface dark until the page paints.
        root.setBackgroundColor(PAGE_BACKGROUND);
        webView = new WebView(this);
        webView.setBackgroundColor(PAGE_BACKGROUND);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setSupportMultipleWindows(false);
        // The site is laid out for the viewport; pinch/double-tap zoom only
        // breaks the fixed chrome and makes taps miss.
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        // Embedded players and provider logins can set cookies from their own
        // frames; accept those so playback/auth survives the WebView.
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        String userAgent = settings.getUserAgentString();
        settings.setUserAgentString(userAgent.replace("; wv)", ")").replace(" Version/4.0", ""));
        webView.addJavascriptInterface(new PlayerBridge(), "Android");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreenView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                fullscreenView = view;
                fullscreenCallback = callback;
                setPlayerOrientation(true);
                mediaPlaying = true;
                startMediaService();
                webView.setVisibility(View.INVISIBLE);
                if (progressBar != null) progressBar.setVisibility(View.GONE);
                if (loadingCover != null) loadingCover.setVisibility(View.GONE);
                root.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                view.bringToFront();
                // A full-screen video is the one place the bars step aside.
                enterImmersiveBars();
            }

            @Override
            public void onHideCustomView() {
                exitFullscreen();
            }

            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (progressBar == null) return;
                boolean covered = loadingCover != null
                        && loadingCover.getVisibility() == View.VISIBLE;
                progressBar.setVisibility(newProgress >= 100 && !covered
                        ? View.GONE : View.VISIBLE);
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message,
                                     android.webkit.JsResult result) {
                if (message != null && message.trim().matches("(?i)script error\\.?")) {
                    android.util.Log.w(LOG_TAG, "Suppressed opaque JavaScript error alert");
                    result.cancel();
                    return true;
                }
                return super.onJsAlert(view, url, message, result);
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String path = request.getUrl().getPath();
                if (path != null && path.startsWith(DOWNLOADS_SERVE_PREFIX)) {
                    WebResourceResponse served = serveDownloadedFile(
                            path.substring(DOWNLOADS_SERVE_PREFIX.length()), request.getRequestHeaders());
                    if (served != null) return served;
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return routeUrl(view, request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return routeUrl(view, Uri.parse(url));
            }

            @Override
            public void onReceivedError(WebView view, android.webkit.WebResourceRequest request,
                                         android.webkit.WebResourceError error) {
                if (request.isForMainFrame()) showLoadError();
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                pageLoadGeneration++;
                hideLoadError();
                if (loadingCover != null) loadingCover.setVisibility(View.VISIBLE);
                if (progressBar != null) {
                    progressBar.setVisibility(View.VISIBLE);
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                long generation = pageLoadGeneration;
                view.evaluateJavascript(INJECT_PAGE_SCRIPT, ignored -> {
                    if (view != webView || generation != pageLoadGeneration) return;
                    injectSafeInsets();
                    view.postVisualStateCallback(generation,
                            new WebView.VisualStateCallback() {
                                @Override
                                public void onComplete(long requestId) {
                                    hidePageLoadingCover(generation);
                                }
                            });
                });
            }
        });
        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                enqueueDownload(url, userAgent, contentDisposition, mimeType);
            }
        });
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        loadingCover = new View(this);
        loadingCover.setBackgroundColor(Color.BLACK);
        root.addView(loadingCover, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        progressBar = createProgressBar();
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(
                dp(28), dp(28), Gravity.RIGHT | Gravity.BOTTOM);
        progressParams.rightMargin = dp(16);
        progressParams.bottomMargin = dp(16) + safeBottomPx;
        root.addView(progressBar, progressParams);
        setContentView(root);
        installInsetListener();
        registerNetworkMonitor();
        applySystemBars();
        registerBackHandler();
        registerUpdateReceiver();

        Uri deepLink = getIntent() == null ? null : getIntent().getData();
        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else if (isWatchWaveLink(deepLink)) {
            webView.loadUrl(deepLink.toString());
        } else {
            webView.loadUrl(HOME_URL);
        }
        updateHandler.postDelayed(() -> {
            if (!restorePendingUpdate()) checkForUpdate();
        }, 2500L);
    }

    /**
     * True edge-to-edge: the window is laid out behind both system bars, the bars are fully
     * transparent so the page shows through them, and the window stays black until the WebView
     * has finished loading the page.
     */
    private void enableEdgeToEdge() {
        Window window = getWindow();
        window.setBackgroundDrawable(
                new android.graphics.drawable.ColorDrawable(PAGE_BACKGROUND));
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
        } else {
            window.getDecorView().setSystemUiVisibility(EDGE_TO_EDGE_FLAGS);
        }
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams attrs = window.getAttributes();
            attrs.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(attrs);
        }
        applySystemBars();
    }

    /**
     * Keeps both bars visible and fully transparent with light (white) icons, and turns off the
     * platform's automatic grey/black contrast scrims so nothing is painted behind them.
     */
    private void applySystemBars() {
        barsHidden = false;
        Window window = getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 28) {
            window.setNavigationBarDividerColor(Color.TRANSPARENT);
        }
        if (Build.VERSION.SDK_INT >= 29) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                android.view.WindowInsetsController controller = window.getInsetsController();
                if (controller != null) {
                    controller.setSystemBarsBehavior(
                            android.view.WindowInsetsController.BEHAVIOR_DEFAULT);
                    controller.show(WindowInsets.Type.systemBars());
                    // 0 = no LIGHT_* appearance bits => white status/navigation icons.
                    int mask = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    controller.setSystemBarsAppearance(0, mask);
                }
            } catch (IllegalStateException | NullPointerException notAttachedYet) {
                // onWindowFocusChanged re-applies once the window is attached.
            }
        } else {
            window.getDecorView().setSystemUiVisibility(EDGE_TO_EDGE_FLAGS);
        }
    }

    /** Only a full-screen video hides the bars; everything after it calls applySystemBars(). */
    private void enterImmersiveBars() {
        barsHidden = true;
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                android.view.WindowInsetsController controller =
                        getWindow().getInsetsController();
                if (controller != null) {
                    controller.setSystemBarsBehavior(
                            android.view.WindowInsetsController
                                    .BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    controller.hide(WindowInsets.Type.systemBars());
                }
            } catch (IllegalStateException | NullPointerException notAttachedYet) {
                // Video still plays; the bars simply stay visible.
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    /**
     * Measures the real bar and cutout sizes from the window and reports them to the page as CSS
     * pixels. The insets are returned unconsumed: the WebView keeps the whole window and no
     * padding is ever added natively.
     */
    private void installInsetListener() {
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            int top;
            int bottom;
            int left;
            int right;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                top = bars.top;
                bottom = bars.bottom;
                left = bars.left;
                right = bars.right;
            } else {
                top = insets.getSystemWindowInsetTop();
                bottom = insets.getSystemWindowInsetBottom();
                left = insets.getSystemWindowInsetLeft();
                right = insets.getSystemWindowInsetRight();
                if (Build.VERSION.SDK_INT >= 28) {
                    android.view.DisplayCutout cutout = insets.getDisplayCutout();
                    if (cutout != null) {
                        top = Math.max(top, cutout.getSafeInsetTop());
                        bottom = Math.max(bottom, cutout.getSafeInsetBottom());
                        left = Math.max(left, cutout.getSafeInsetLeft());
                        right = Math.max(right, cutout.getSafeInsetRight());
                    }
                }
            }
            // Detect keyboard visibility: if bottom inset is significantly larger than safeBottom
            // (which only includes navigation bar), the keyboard is showing
            int diff = bottom - safeBottomPx;
            boolean wasKeyboardVisible = keyboardVisible;
            keyboardVisible = diff > dp(48);

            // Track when keyboard is dismissed
            if (wasKeyboardVisible && !keyboardVisible) {
                keyboardDismissedTime = System.currentTimeMillis();
            }

            if (top != safeTopPx || bottom != safeBottomPx
                    || left != safeLeftPx || right != safeRightPx
                    || keyboardVisible != wasKeyboardVisible) {
                safeTopPx = top;
                safeBottomPx = bottom;
                safeLeftPx = left;
                safeRightPx = right;
                lastBottomInset = bottom;
                offsetProgressBar();
                injectSafeInsets();
            }
            return insets;
        });
        root.requestApplyInsets();
    }

    /** Sends --safe-top/right/bottom/left (CSS px) to the page; the soft keyboard is untouched. */
    private void injectSafeInsets() {
        if (webView == null) return;
        float density = getResources().getDisplayMetrics().density;
        if (density <= 0f) density = 1f;
        float safeTopCssPx = barsHidden ? 0f
                : safeTopPx > 0
                        ? Math.max(0f, safeTopPx / density)
                        : STATUS_BAR_FALLBACK_CSS_PX;
        String js = "(function(){var r=document.documentElement;if(!r)return;"
                + "r.classList.add('android-app');"
                + "var s=r.style;"
                + "s.setProperty('--safe-top'," + cssPx(safeTopCssPx) + ");"
                + "s.setProperty('--safe-bottom'," + cssPx(safeBottomPx / density) + ");"
                + "s.setProperty('--safe-left'," + cssPx(safeLeftPx / density) + ");"
                + "s.setProperty('--safe-right'," + cssPx(safeRightPx / density) + ");"
                + "})();";
        insetsInjected = true;
        webView.evaluateJavascript(js, null);
    }

    private static String cssPx(float value) {
        return String.format(java.util.Locale.US, "%.2fpx", Math.max(0f, value));
    }

    /** Keeps the loading spinner above the bottom system inset. */
    private void offsetProgressBar() {
        if (progressBar == null) return;
        ViewGroup.LayoutParams params = progressBar.getLayoutParams();
        if (params instanceof FrameLayout.LayoutParams) {
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) params;
            int bottomMargin = dp(16) + safeBottomPx;
            if (lp.bottomMargin != bottomMargin) {
                lp.bottomMargin = bottomMargin;
                progressBar.setLayoutParams(lp);
            }
        }
    }

    private void hidePageLoadingCover(long generation) {
        if (webView == null || generation != pageLoadGeneration) return;
        if (loadingCover != null) loadingCover.setVisibility(View.GONE);
        if (progressBar != null) progressBar.setVisibility(View.GONE);
    }

    private ProgressBar createProgressBar() {
        ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleSmall);
        bar.setIndeterminate(true);
        bar.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(
                Color.rgb(230, 230, 235)));
        bar.setContentDescription("Loading WatchWave");
        bar.setVisibility(View.VISIBLE);
        return bar;
    }

    private void showLoadError() {
        showStatusView(isOffline());
    }

    /**
     * Flat, borderless status screen owned by the app (never the website). The
     * offline variant is chosen from the real network state and retries itself
     * once a connection is available again.
     */
    private void showStatusView(boolean offline) {
        hideLoadError();
        if (progressBar != null) progressBar.setVisibility(View.GONE);
        statusOffline = offline;

        FrameLayout screen = new FrameLayout(this);
        screen.setBackgroundColor(Color.rgb(11, 11, 15));
        screen.setClickable(true);

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(dp(32), dp(32) + safeTopPx, dp(32), dp(32) + safeBottomPx);

        android.widget.TextView brand = new android.widget.TextView(this);
        brand.setText("WATCHWAVE");
        brand.setTextColor(Color.rgb(107, 107, 118));
        brand.setTextSize(11);
        brand.setLetterSpacing(0.32f);
        brand.setGravity(Gravity.CENTER);
        panel.addView(brand, wrapParams());

        android.graphics.Typeface medium = android.graphics.Typeface.create(
                "sans-serif-medium", android.graphics.Typeface.NORMAL);

        android.widget.TextView title = new android.widget.TextView(this);
        title.setText(offline ? "You're offline" : "Something went wrong");
        title.setTextColor(Color.rgb(244, 244, 245));
        title.setTextSize(23);
        title.setTypeface(medium);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = wrapParams();
        titleLp.topMargin = dp(24);
        panel.addView(title, titleLp);

        android.widget.TextView body = new android.widget.TextView(this);
        body.setText(offline
                ? "WatchWave needs an internet connection. We'll reconnect automatically when you're back online."
                : "WatchWave couldn't be reached. Check your connection and try again.");
        body.setTextColor(Color.rgb(155, 155, 164));
        body.setTextSize(14);
        body.setGravity(Gravity.CENTER);
        body.setLineSpacing(dp(5), 1f);
        body.setMaxWidth(dp(320));
        LinearLayout.LayoutParams bodyLp = wrapParams();
        bodyLp.topMargin = dp(10);
        panel.addView(body, bodyLp);

        android.widget.Button retry = new android.widget.Button(this);
        retry.setText("Try again");
        retry.setAllCaps(false);
        retry.setTextColor(Color.WHITE);
        retry.setTextSize(14);
        retry.setTypeface(medium);
        GradientDrawable retryBg = new GradientDrawable();
        retryBg.setColor(Color.rgb(236, 8, 8));
        retryBg.setCornerRadius(dp(999));
        retry.setBackground(retryBg);
        retry.setPadding(dp(30), dp(12), dp(30), dp(12));
        retry.setMinWidth(0);
        retry.setMinimumWidth(0);
        retry.setMinHeight(0);
        retry.setMinimumHeight(0);
        retry.setStateListAnimator(null);
        retry.setOnClickListener(v -> {
            if (webView == null) return;
            hideLoadError();
            webView.reload();
        });
        LinearLayout.LayoutParams retryLp = wrapParams();
        retryLp.topMargin = dp(28);
        retryLp.gravity = Gravity.CENTER_HORIZONTAL;
        panel.addView(retry, retryLp);

        FrameLayout.LayoutParams panelLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        panelLp.gravity = Gravity.CENTER;
        screen.addView(panel, panelLp);

        errorView = screen;
        root.addView(screen, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        screen.bringToFront();
    }

    private LinearLayout.LayoutParams wrapParams() {
        return new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private void hideLoadError() {
        statusOffline = false;
        if (errorView != null) {
            root.removeView(errorView);
            errorView = null;
        }
    }

    /** True when no network currently reports internet capability. */
    private boolean isOffline() {
        try {
            ConnectivityManager manager =
                    (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (manager == null) return false;
            Network active = manager.getActiveNetwork();
            if (active == null) return true;
            NetworkCapabilities capabilities = manager.getNetworkCapabilities(active);
            return capabilities == null
                    || !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (RuntimeException unavailable) {
            return false;
        }
    }

    /** Reloads an offline status screen as soon as the network comes back. */
    private void registerNetworkMonitor() {
        ConnectivityManager manager =
                (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (manager == null) return;
        NetworkRequest request = new NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build();
        ConnectivityManager.NetworkCallback callback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                runOnUiThread(() -> {
                    if (errorView != null && statusOffline && webView != null) {
                        hideLoadError();
                        webView.reload();
                    }
                });
            }
        };
        try {
            manager.registerNetworkCallback(request, callback);
            networkCallback = callback;
        } catch (RuntimeException ignored) {
            // The screen still works with its manual retry.
        }
    }

    private void enqueueDownload(String url, String userAgent, String contentDisposition, String mimeType) {
        try {
            DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            Uri uri = Uri.parse(url);
            DownloadManager.Request request = new DownloadManager.Request(uri);
            String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
            request.setTitle(filename);
            request.setDescription("Downloading from WatchWave");
            request.setMimeType(mimeType);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(
                    android.os.Environment.DIRECTORY_DOWNLOADS, downloadFolderName + "/" + filename);
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) request.addRequestHeader("Cookie", cookie);
            if (userAgent != null) request.addRequestHeader("User-Agent", userAgent);
            if (webView.getUrl() != null) request.addRequestHeader("Referer", webView.getUrl());
            long id = manager.enqueue(request);
            addActiveDownloadId(id);
            Toast.makeText(this, "Download started", Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "Unable to start download", Toast.LENGTH_LONG).show();
        }
    }

    /** The public Downloads/&lt;folder&gt; directory the in-app Downloads page reads from. */
    private File downloadDir() {
        File base = android.os.Environment.getExternalStoragePublicDirectory(
                android.os.Environment.DIRECTORY_DOWNLOADS);
        return new File(base, downloadFolderName);
    }

    /** Resolves a name the page asks for strictly inside the download folder (no traversal). */
    private File resolveDownloadFile(String name) {
        if (name == null || name.isEmpty()) return null;
        File dir = downloadDir();
        File file = new File(dir, name).getAbsoluteFile();
        try {
            String dirPath = dir.getCanonicalPath();
            String filePath = file.getCanonicalPath();
            if (!filePath.equals(dirPath) && !filePath.startsWith(dirPath + File.separator)) return null;
        } catch (IOException e) {
            return null;
        }
        return file;
    }

    /** The MediaStore RELATIVE_PATH value matching files inside the download folder (API 29+). */
    private String downloadRelativePath() {
        return Environment.DIRECTORY_DOWNLOADS + "/" + downloadFolderName + "/";
    }

    /** Looks up the content:// URI for a downloaded file by name (API 29+ scoped storage). */
    private Uri findMediaStoreUri(String name) {
        Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        String[] projection = { MediaStore.Downloads._ID };
        String selection = MediaStore.Downloads.RELATIVE_PATH + "=? AND "
                + MediaStore.Downloads.DISPLAY_NAME + "=?";
        String[] args = { downloadRelativePath(), name };
        try (Cursor cursor = getContentResolver().query(collection, projection, selection, args, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                long id = cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.Downloads._ID));
                return ContentUris.withAppendedId(collection, id);
            }
        } catch (Exception ignored) {
            // falls through to null
        }
        return null;
    }

    private static WebResourceResponse notFoundResponse() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                new HashMap<>(), new java.io.ByteArrayInputStream(new byte[0]));
    }

    private static WebResourceResponse serverErrorResponse() {
        return new WebResourceResponse("text/plain", "utf-8", 500, "Server Error",
                new HashMap<>(), new java.io.ByteArrayInputStream(new byte[0]));
    }

    /** Serves a downloaded file to the page over its own origin, with Range support
     *  (needed so the in-app player can seek). Scoped storage (API 29+) means a
     *  self-owned public-Downloads file must be opened via its MediaStore content
     *  URI, not a raw file path, so this branches on SDK level. */
    private WebResourceResponse serveDownloadedFile(String encodedName, Map<String, String> headers) {
        String name;
        try {
            name = java.net.URLDecoder.decode(encodedName, "UTF-8");
        } catch (Exception e) {
            return null;
        }
        String ext = MimeTypeMap.getFileExtensionFromUrl(name).toLowerCase(java.util.Locale.US);
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if (mime == null) mime = "application/octet-stream";
        String range = headers == null ? null : headers.get("Range");

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Uri uri = findMediaStoreUri(name);
            if (uri == null) return notFoundResponse();
            try {
                ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(uri, "r");
                if (pfd == null) return notFoundResponse();
                long length = pfd.getStatSize();
                long[] bounds = parseRange(range, length);
                long start = bounds[0];
                long end = bounds[1];
                boolean partial = bounds[2] == 1;
                long readLength = end - start + 1;
                if (start > 0) {
                    android.system.Os.lseek(pfd.getFileDescriptor(), start, android.system.OsConstants.SEEK_SET);
                }
                java.io.InputStream stream = new java.io.BufferedInputStream(
                        new LimitedInputStream(new ParcelFileDescriptor.AutoCloseInputStream(pfd), readLength));
                return rangeResponse(mime, stream, start, end, length, readLength, partial);
            } catch (Exception e) {
                return serverErrorResponse();
            }
        }

        File file = resolveDownloadFile(name);
        if (file == null || !file.isFile()) return notFoundResponse();
        long length = file.length();
        long[] bounds = parseRange(range, length);
        long start = bounds[0];
        long end = bounds[1];
        boolean partial = bounds[2] == 1;
        long readLength = end - start + 1;
        try {
            RandomAccessFile raf = new RandomAccessFile(file, "r");
            raf.seek(start);
            java.io.InputStream stream = new java.io.BufferedInputStream(
                    new LimitedInputStream(new java.io.FileInputStream(raf.getFD()), readLength, raf));
            return rangeResponse(mime, stream, start, end, length, readLength, partial);
        } catch (IOException e) {
            return serverErrorResponse();
        }
    }

    /** Parses a "bytes=start-end" Range header; returns {start, end, isPartial ? 1 : 0}. */
    private static long[] parseRange(String range, long length) {
        long start = 0;
        long end = length - 1;
        if (range != null && range.startsWith("bytes=")) {
            try {
                String[] parts = range.substring(6).split("-", 2);
                if (!parts[0].isEmpty()) start = Long.parseLong(parts[0]);
                if (parts.length > 1 && !parts[1].isEmpty()) end = Long.parseLong(parts[1]);
                return new long[] { start, end, 1 };
            } catch (NumberFormatException ignored) {
                return new long[] { 0, length - 1, 0 };
            }
        }
        return new long[] { start, end, 0 };
    }

    private static WebResourceResponse rangeResponse(String mime, java.io.InputStream stream,
            long start, long end, long length, long readLength, boolean partial) {
        Map<String, String> respHeaders = new HashMap<>();
        respHeaders.put("Accept-Ranges", "bytes");
        respHeaders.put("Content-Length", String.valueOf(readLength));
        if (partial) {
            respHeaders.put("Content-Range", "bytes " + start + "-" + end + "/" + length);
            return new WebResourceResponse(mime, null, 206, "Partial Content", respHeaders, stream);
        }
        return new WebResourceResponse(mime, null, 200, "OK", respHeaders, stream);
    }

    /** Reads only up to {@code length} bytes from the wrapped stream, then closes it
     *  (and, for the legacy RandomAccessFile path, the file it shares a descriptor with). */
    private static final class LimitedInputStream extends java.io.InputStream {
        private final java.io.InputStream source;
        private final Closeable extra;
        private long remaining;

        LimitedInputStream(java.io.InputStream source, long length) {
            this(source, length, null);
        }

        LimitedInputStream(java.io.InputStream source, long length, Closeable extra) {
            this.source = source;
            this.remaining = length;
            this.extra = extra;
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0) return -1;
            int b = source.read();
            if (b >= 0) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (remaining <= 0) return -1;
            int toRead = (int) Math.min(len, remaining);
            int read = source.read(b, off, toRead);
            if (read > 0) remaining -= read;
            return read;
        }

        @Override
        public void close() throws IOException {
            source.close();
            if (extra != null) extra.close();
        }
    }

    /** JSON array of {name, size, mtime, playable} for every file in the download folder.
     *  Scoped storage (API 29+) means listing must go through MediaStore, not a raw
     *  directory listing, for the results to actually reflect what's accessible. */
    private String listDownloadsJson() {
        JSONArray out = new JSONArray();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            String[] projection = {
                    MediaStore.Downloads.DISPLAY_NAME,
                    MediaStore.Downloads.SIZE,
                    MediaStore.Downloads.DATE_MODIFIED,
            };
            String selection = MediaStore.Downloads.RELATIVE_PATH + "=?";
            String[] args = { downloadRelativePath() };
            try (Cursor cursor = getContentResolver().query(collection, projection, selection, args, null)) {
                if (cursor != null) {
                    int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Downloads.DISPLAY_NAME);
                    int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Downloads.SIZE);
                    int dateCol = cursor.getColumnIndexOrThrow(MediaStore.Downloads.DATE_MODIFIED);
                    while (cursor.moveToNext()) {
                        try {
                            String name = cursor.getString(nameCol);
                            JSONObject entry = new JSONObject();
                            entry.put("name", name);
                            entry.put("size", cursor.getLong(sizeCol));
                            entry.put("mtime", cursor.getLong(dateCol) * 1000L);
                            String ext = MimeTypeMap.getFileExtensionFromUrl(name).toLowerCase(java.util.Locale.US);
                            entry.put("playable", PLAYABLE_EXTENSIONS.contains(ext));
                            out.put(entry);
                        } catch (JSONException ignored) {
                            // skip this entry
                        }
                    }
                }
            } catch (Exception ignored) {
                // returns whatever was collected so far (likely none)
            }
            return out.toString();
        }

        File[] files = downloadDir().listFiles();
        if (files != null) {
            for (File file : files) {
                if (!file.isFile()) continue;
                try {
                    JSONObject entry = new JSONObject();
                    entry.put("name", file.getName());
                    entry.put("size", file.length());
                    entry.put("mtime", file.lastModified());
                    String ext = MimeTypeMap.getFileExtensionFromUrl(file.getName())
                            .toLowerCase(java.util.Locale.US);
                    entry.put("playable", PLAYABLE_EXTENSIONS.contains(ext));
                    out.put(entry);
                } catch (JSONException ignored) {
                    // skip this entry
                }
            }
        }
        return out.toString();
    }

    private static final String ACTIVE_DOWNLOAD_IDS_KEY = "active_download_ids";

    private void addActiveDownloadId(long id) {
        SharedPreferences prefs = getSharedPreferences(APP_SETTINGS_PREFERENCES, MODE_PRIVATE);
        String existing = prefs.getString(ACTIVE_DOWNLOAD_IDS_KEY, "");
        String updated = existing.isEmpty() ? String.valueOf(id) : existing + "," + id;
        prefs.edit().putString(ACTIVE_DOWNLOAD_IDS_KEY, updated).apply();
    }

    private long[] readActiveDownloadIds() {
        String raw = getSharedPreferences(APP_SETTINGS_PREFERENCES, MODE_PRIVATE)
                .getString(ACTIVE_DOWNLOAD_IDS_KEY, "");
        if (raw.isEmpty()) return new long[0];
        String[] parts = raw.split(",");
        long[] ids = new long[parts.length];
        for (int i = 0; i < parts.length; i++) {
            try {
                ids[i] = Long.parseLong(parts[i].trim());
            } catch (NumberFormatException e) {
                ids[i] = -1;
            }
        }
        return ids;
    }

    private void removeActiveDownloadId(long id) {
        long[] ids = readActiveDownloadIds();
        StringBuilder updated = new StringBuilder();
        for (long existingId : ids) {
            if (existingId == id || existingId < 0) continue;
            if (updated.length() > 0) updated.append(",");
            updated.append(existingId);
        }
        getSharedPreferences(APP_SETTINGS_PREFERENCES, MODE_PRIVATE)
                .edit().putString(ACTIVE_DOWNLOAD_IDS_KEY, updated.toString()).apply();
    }

    /** JSON array of in-progress downloads. DownloadManager has no app-level pause/resume
     *  (only the system can pause one, e.g. for no network), so this only supports cancel. */
    private String listActiveDownloadsJson() {
        JSONArray out = new JSONArray();
        long[] ids = readActiveDownloadIds();
        if (ids.length == 0) return out.toString();
        DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        DownloadManager.Query query = new DownloadManager.Query().setFilterById(ids);
        try (Cursor cursor = manager.query(query)) {
            while (cursor.moveToNext()) {
                long id = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_ID));
                int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                String state;
                if (status == DownloadManager.STATUS_SUCCESSFUL) {
                    state = "completed";
                    removeActiveDownloadId(id);
                } else if (status == DownloadManager.STATUS_FAILED) {
                    state = "interrupted";
                    removeActiveDownloadId(id);
                } else if (status == DownloadManager.STATUS_PAUSED) {
                    state = "paused";
                } else {
                    state = "progressing";
                }
                try {
                    JSONObject entry = new JSONObject();
                    entry.put("id", String.valueOf(id));
                    entry.put("name", cursor.getString(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TITLE)));
                    entry.put("receivedBytes", cursor.getLong(
                            cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)));
                    entry.put("totalBytes", cursor.getLong(
                            cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)));
                    entry.put("state", state);
                    entry.put("startTime", 0);
                    out.put(entry);
                } catch (JSONException ignored) {
                    // skip this entry
                }
            }
        }
        return out.toString();
    }

    private void cancelDownloadById(long id) {
        DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        manager.remove(id);
        removeActiveDownloadId(id);
    }

    private void registerUpdateReceiver() {
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(updateDownloadReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(updateDownloadReceiver, filter);
        }
        updateReceiverRegistered = true;
    }

    private void checkForUpdate() {
        if (isFinishing() || isDestroyed() || updateCheckInFlight || updateCheckCompleted) return;
        updateCheckInFlight = true;
        new Thread(() -> {
            UpdateRelease release = null;
            boolean retry = false;
            try {
                release = fetchLatestRelease();
            } catch (IOException | JSONException | PackageManager.NameNotFoundException error) {
                Log.w(LOG_TAG, "GitHub update check failed", error);
                retry = true;
            }
            UpdateRelease foundRelease = release;
            boolean shouldRetry = retry;
            runOnUiThread(() -> {
                updateCheckInFlight = false;
                if (shouldRetry) {
                    if (!isFinishing() && !isDestroyed()) {
                        updateHandler.removeCallbacks(updateCheckRetry);
                        updateHandler.postDelayed(
                                updateCheckRetry, UPDATE_CHECK_RETRY_DELAY_MS);
                    }
                    return;
                }
                updateCheckCompleted = true;
                updateHandler.removeCallbacks(updateCheckRetry);
                if (foundRelease != null) showMandatoryUpdate(foundRelease);
            });
        }, "watchwave-update-check").start();
    }

    private UpdateRelease fetchLatestRelease()
            throws IOException, JSONException, PackageManager.NameNotFoundException {
        HttpURLConnection connection = (HttpURLConnection) new URL(LATEST_RELEASE_API)
                .openConnection();
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(8000);
        connection.setRequestProperty("Accept", "application/vnd.github+json");
        connection.setRequestProperty("User-Agent", "WatchWave-Android");
        try {
            int responseCode = connection.getResponseCode();
            if (responseCode != HttpURLConnection.HTTP_OK) {
                throw new IOException("GitHub update API returned HTTP " + responseCode);
            }

            StringBuilder response = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(connection.getInputStream(), "UTF-8"))) {
                String line;
                while ((line = reader.readLine()) != null) response.append(line);
            }

            JSONArray releases = new JSONArray(response.toString());
            PackageInfo installed = getPackageManager().getPackageInfo(getPackageName(), 0);
            String installedVersion = installed.versionName == null ? "" : installed.versionName;
            if (!isNumericVersion(installedVersion)) {
                throw new IOException("Installed or release version has an invalid format.");
            }

            UpdateRelease newestApk = null;
            for (int releaseIndex = 0; releaseIndex < releases.length(); releaseIndex++) {
                JSONObject release = releases.getJSONObject(releaseIndex);
                if (release.optBoolean("draft") || release.optBoolean("prerelease")) continue;
                String version = release.optString("tag_name", "").replaceFirst("^[vV]", "");
                if (!isNumericVersion(version)) continue;
                int versionOrder = compareVersions(installedVersion, version);
                if (versionOrder == Integer.MIN_VALUE) {
                    throw new IOException("A GitHub release version is too large to compare.");
                }
                if (versionOrder >= 0
                        || (newestApk != null
                                && compareVersions(version, newestApk.version) <= 0)) continue;

                JSONArray assets = release.optJSONArray("assets");
                if (assets == null) continue;
                for (int assetIndex = 0; assetIndex < assets.length(); assetIndex++) {
                    JSONObject asset = assets.getJSONObject(assetIndex);
                    String name = asset.optString("name", "");
                    String downloadUrl = asset.optString("browser_download_url", "");
                    if (!name.startsWith("WatchWave-") || !name.endsWith(".apk")) continue;
                    if (!isTrustedUpdateUrl(downloadUrl)) {
                        throw new IOException(
                                "Release APK URL is not a trusted GitHub release.");
                    }
                    newestApk = new UpdateRelease(installedVersion, version, downloadUrl,
                            asset.optLong("size", 0L), release.optString("body", ""));
                    break;
                }
            }

            return newestApk;
        } finally {
            connection.disconnect();
        }
    }

    private static boolean isTrustedUpdateUrl(String downloadUrl) {
        if (downloadUrl == null) return false;
        Uri uri = Uri.parse(downloadUrl);
        String path = uri.getPath();
        return "https".equalsIgnoreCase(uri.getScheme())
                && "github.com".equalsIgnoreCase(uri.getHost())
                && path != null
                && path.startsWith("/theSideQuestNPC/WatchWave/releases/download/");
    }

    private boolean restorePendingUpdate() {
        SharedPreferences state = getSharedPreferences(
                UPDATE_STATE_PREFERENCES, MODE_PRIVATE);
        long downloadId = state.getLong("download_id", -1L);
        if (downloadId < 0) return false;

        String currentVersion = state.getString("current_version", null);
        String version = state.getString("target_version", null);
        String downloadUrl = state.getString("download_url", null);
        long size = state.getLong("release_size", 0L);
        String notes = state.getString("release_notes", "");
        if (!isNumericVersion(currentVersion)
                || !isNumericVersion(version)
                || compareVersions(currentVersion, version) >= 0
                || !isTrustedUpdateUrl(downloadUrl)) {
            clearPersistedUpdateState();
            return false;
        }

        pendingUpdateCurrentVersion = currentVersion;
        pendingUpdateVersion = version;
        pendingUpdateUrl = downloadUrl;
        updateDownloadId = downloadId;
        finishUpdateIfInstalled();
        if (pendingUpdateVersion == null) return false;

        showMandatoryUpdate(new UpdateRelease(currentVersion, version, downloadUrl, size, notes));
        resumeUpdateDownloadUi();
        return true;
    }

    private void resumeUpdateDownloadUi() {
        if (updateDownloadId < 0
                || updateDialog == null
                || !updateDialog.isShowing()
                || updateProgressContainer == null) return;
        updateProgressContainer.setVisibility(View.VISIBLE);
        if (completedUpdateUri != null) {
            updateProgress(1, 1);
            updateProgressLabel.setText("Download complete");
            updateMessage.setText("The update wasn’t installed. Tap below to try again.");
            updateAction.setText("Open installer");
            updateAction.setEnabled(true);
            updateAction.setAlpha(1f);
            return;
        }
        updateProgressLabel.setText("Checking download");
        updateProgressPercent.setText("");
        updateProgressBar.setIndeterminate(true);
        updateAction.setText("Downloading…");
        updateAction.setEnabled(false);
        updateAction.setAlpha(0.62f);
        updateHandler.removeCallbacks(updateProgressPoll);
        updateHandler.post(updateProgressPoll);
    }

    private boolean persistUpdateDownload() {
        boolean saved = getSharedPreferences(UPDATE_STATE_PREFERENCES, MODE_PRIVATE)
                .edit()
                .putLong("download_id", updateDownloadId)
                .putString("current_version", pendingUpdateCurrentVersion)
                .putString("target_version", pendingUpdateVersion)
                .putString("download_url", pendingUpdateUrl)
                .putLong("release_size", pendingUpdateSize)
                .putString("release_notes", pendingUpdateNotes == null ? "" : pendingUpdateNotes)
                .commit();
        if (!saved) Log.e(LOG_TAG, "Unable to save the WatchWave update download state");
        return saved;
    }

    private void clearPersistedUpdateState() {
        boolean cleared = getSharedPreferences(UPDATE_STATE_PREFERENCES, MODE_PRIVATE)
                .edit()
                .clear()
                .commit();
        if (!cleared) Log.e(LOG_TAG, "Unable to clear the WatchWave update download state");
    }

    private void removeUpdateDownload(long downloadId) {
        if (downloadId < 0) return;
        try {
            DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            if (manager == null) {
                Log.w(LOG_TAG, "Unable to remove the WatchWave update download record");
                return;
            }
            manager.remove(downloadId);
        } catch (RuntimeException error) {
            Log.w(LOG_TAG, "Unable to remove the WatchWave update download record", error);
        }
    }

    private static boolean isNumericVersion(String version) {
        return version != null && version.matches("\\d+(\\.\\d+)*");
    }

    private static int compareVersions(String left, String right) {
        if (!isNumericVersion(left) || !isNumericVersion(right)) return Integer.MIN_VALUE;
        String[] leftParts = left.split("\\.");
        String[] rightParts = right.split("\\.");
        int parts = Math.max(leftParts.length, rightParts.length);
        try {
            for (int i = 0; i < parts; i++) {
                long leftPart = i < leftParts.length ? Long.parseLong(leftParts[i]) : 0;
                long rightPart = i < rightParts.length ? Long.parseLong(rightParts[i]) : 0;
                if (leftPart != rightPart) return Long.compare(leftPart, rightPart);
            }
        } catch (NumberFormatException invalidPart) {
            return Integer.MIN_VALUE;
        }
        return 0;
    }

    private void showMandatoryUpdate(UpdateRelease release) {
        if (isFinishing() || isDestroyed()) return;
        if (!activityResumed) {
            deferredUpdate = release;
            return;
        }
        pendingUpdateCurrentVersion = release.currentVersion;
        pendingUpdateVersion = release.version;
        pendingUpdateUrl = release.downloadUrl;
        pendingUpdateSize = release.size;
        pendingUpdateNotes = release.notes;
        if (updateDialog != null && updateDialog.isShowing()) return;

        Dialog dialog = new Dialog(this);
        FrameLayout outer = new FrameLayout(this);
        outer.setBackgroundColor(0xFF141414);

        android.widget.ScrollView scroll = new android.widget.ScrollView(this);
        scroll.setFillViewport(true);
        FrameLayout.LayoutParams scrollParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        scrollParams.leftMargin = dp(24);
        scrollParams.rightMargin = dp(24);
        outer.addView(scroll, scrollParams);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(0, dp(28), 0, dp(28));
        scroll.addView(card, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        android.widget.ImageView brandLogo = new android.widget.ImageView(this);
        brandLogo.setContentDescription("WatchWave");
        try (java.io.InputStream logoStream = getAssets().open("watchwave_icon.png")) {
            brandLogo.setImageBitmap(android.graphics.BitmapFactory.decodeStream(logoStream));
        } catch (IOException error) {
            Log.w(LOG_TAG, "Unable to load the WatchWave logo asset", error);
        }
        LinearLayout.LayoutParams brandParams = new LinearLayout.LayoutParams(dp(44), dp(44));
        brandParams.gravity = Gravity.CENTER_HORIZONTAL;
        card.addView(brandLogo, brandParams);

        TextView heading = createUpdateText(
                "Update required", 24, Color.WHITE, true);
        heading.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams headingParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        headingParams.topMargin = dp(18);
        card.addView(heading, headingParams);

        SpannableStringBuilder versionLine = new SpannableStringBuilder();
        versionLine.append(pendingUpdateCurrentVersion);
        int arrowStart = versionLine.length();
        versionLine.append("  →  ");
        versionLine.setSpan(
                new ForegroundColorSpan(0xFFE50914),
                arrowStart,
                versionLine.length(),
                Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        int newVersionStart = versionLine.length();
        versionLine.append(pendingUpdateVersion);
        versionLine.setSpan(
                new ForegroundColorSpan(0xFFE50914),
                newVersionStart,
                versionLine.length(),
                Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        TextView versions = createUpdateText(
                versionLine, 15, Color.WHITE, true);
        versions.setGravity(Gravity.CENTER);
        versions.setPadding(dp(14), dp(12), dp(14), dp(12));
        GradientDrawable versionBackground = new GradientDrawable();
        versionBackground.setColor(0xFF26262B);
        versionBackground.setCornerRadius(dp(14));
        versions.setBackground(versionBackground);
        LinearLayout.LayoutParams versionParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        versionParams.topMargin = dp(16);
        card.addView(versions, versionParams);

        updateMessage = createUpdateText(
                release.size > 0
                        ? "A new version is ready (" + formatUpdateBytes(release.size) + ")."
                        : "A new version is ready. Download it to keep using WatchWave.",
                14,
                0xFFA1A1AA,
                false);
        updateMessage.setGravity(Gravity.CENTER);
        updateMessage.setLineSpacing(dp(3), 1f);
        LinearLayout.LayoutParams messageParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        messageParams.topMargin = dp(14);
        card.addView(updateMessage, messageParams);

        String cleanNotes = plainTextFromMarkdown(release.notes);
        if (!cleanNotes.isEmpty()) {
            TextView notesHeading = createUpdateText("What's new", 13, 0xFFA1A1AA, true);
            notesHeading.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams notesHeadingParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            notesHeadingParams.topMargin = dp(22);
            card.addView(notesHeading, notesHeadingParams);

            TextView notesView = createUpdateText(cleanNotes, 14, 0xFFD4D4D8, false);
            notesView.setLineSpacing(dp(4), 1f);
            notesView.setPadding(dp(16), dp(14), dp(16), dp(14));
            GradientDrawable notesBackground = new GradientDrawable();
            notesBackground.setColor(0xFF1C1C21);
            notesBackground.setCornerRadius(dp(14));
            notesView.setBackground(notesBackground);
            LinearLayout.LayoutParams notesParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            notesParams.topMargin = dp(10);
            card.addView(notesView, notesParams);
        }

        updateProgressContainer = new LinearLayout(this);
        updateProgressContainer.setOrientation(LinearLayout.VERTICAL);
        updateProgressContainer.setVisibility(View.GONE);
        LinearLayout progressDetails = new LinearLayout(this);
        progressDetails.setGravity(Gravity.CENTER_VERTICAL);
        updateProgressLabel = createUpdateText(
                "Downloading update", 12, 0xFFA1A1AA, false);
        progressDetails.addView(
                updateProgressLabel,
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        updateProgressPercent = createUpdateText("0%", 12, Color.WHITE, true);
        progressDetails.addView(updateProgressPercent);
        updateProgressContainer.addView(progressDetails);

        updateProgressBar = new ProgressBar(
                this, null, android.R.attr.progressBarStyleHorizontal);
        updateProgressBar.setMax(100);
        updateProgressBar.setIndeterminate(false);
        updateProgressBar.setProgressTintList(
                android.content.res.ColorStateList.valueOf(0xFFE50914));
        updateProgressBar.setProgressBackgroundTintList(
                android.content.res.ColorStateList.valueOf(0xFF333338));
        LinearLayout.LayoutParams progressBarParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(4));
        progressBarParams.topMargin = dp(10);
        updateProgressContainer.addView(updateProgressBar, progressBarParams);
        LinearLayout.LayoutParams progressContainerParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        progressContainerParams.topMargin = dp(20);
        card.addView(updateProgressContainer, progressContainerParams);

        updateAction = createUpdateText(
                "Download and install", 15, Color.WHITE, true);
        updateAction.setGravity(Gravity.CENTER);
        updateAction.setMinHeight(dp(52));
        updateAction.setPadding(dp(18), dp(14), dp(18), dp(14));
        updateAction.setClickable(true);
        updateAction.setFocusable(true);
        GradientDrawable actionBackground = new GradientDrawable();
        actionBackground.setColor(0xFFE50914);
        actionBackground.setCornerRadius(dp(999));
        updateAction.setBackground(actionBackground);
        updateAction.setOnClickListener(view -> beginUpdateInstall());
        LinearLayout.LayoutParams actionParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        actionParams.topMargin = dp(22);
        card.addView(updateAction, actionParams);

        dialog.setContentView(outer);
        dialog.setCancelable(false);
        dialog.setCanceledOnTouchOutside(false);
        dialog.setOnDismissListener(ignored -> clearUpdateDialogViews());
        dialog.show();
        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawable(
                    new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
            window.setLayout(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT);
            // A Dialog owns its own Window, so the activity's own edge-to-edge setup
            // doesn't carry over here; without this the card's dark background stops
            // short of the status bar instead of running fully behind it.
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            if (Build.VERSION.SDK_INT >= 30) {
                window.setDecorFitsSystemWindows(false);
            }
        }
        updateDialog = dialog;
    }

    private TextView createUpdateText(
            CharSequence text, float sizeSp, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextColor(color);
        view.setTextSize(sizeSp);
        view.setIncludeFontPadding(false);
        view.setTypeface(android.graphics.Typeface.create(
                "sans-serif", bold
                        ? android.graphics.Typeface.BOLD
                        : android.graphics.Typeface.NORMAL));
        return view;
    }

    private void clearUpdateDialogViews() {
        updateMessage = null;
        updateProgressLabel = null;
        updateProgressPercent = null;
        updateAction = null;
        updateProgressContainer = null;
        updateProgressBar = null;
    }

    private void beginUpdateInstall() {
        if (pendingUpdateUrl == null || updateDialog == null) return;
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            updateMessage.setText(
                    "Allow WatchWave to install this update in Android settings, then return here.");
            try {
                Intent settings = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName()));
                startActivityForResult(settings, INSTALL_PERMISSION_REQUEST);
            } catch (ActivityNotFoundException error) {
                Log.e(LOG_TAG, "Unable to open Android's install-permission settings", error);
                updateMessage.setText("Open Android settings and allow WatchWave to install updates.");
            }
            return;
        }
        if (completedUpdateUri != null) {
            launchUpdateInstaller(completedUpdateUri);
            return;
        }
        startUpdateDownload();
    }

    private void startUpdateDownload() {
        DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        if (manager == null || pendingUpdateUrl == null) {
            updateMessage.setText("The update download is unavailable. Try again later.");
            return;
        }

        updateHandler.removeCallbacks(updateProgressPoll);
        completedUpdateUri = null;
        updateMessage.setText("Downloading version " + pendingUpdateVersion + ".");
        updateProgressContainer.setVisibility(View.VISIBLE);
        updateProgressLabel.setText("Starting download");
        updateProgressPercent.setText("0%");
        updateProgressBar.setIndeterminate(true);
        updateAction.setText("Downloading…");
        updateAction.setEnabled(false);
        updateAction.setAlpha(0.62f);

        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(pendingUpdateUrl));
            request.setTitle("WatchWave " + pendingUpdateVersion);
            request.setDescription("Downloading the WatchWave update");
            request.setMimeType(APK_MIME_TYPE);
            request.setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setAllowedOverMetered(true);
            request.setDestinationInExternalFilesDir(
                    this,
                    Environment.DIRECTORY_DOWNLOADS,
                    "WatchWave-" + pendingUpdateVersion + ".apk");
            updateDownloadId = manager.enqueue(request);
            if (!persistUpdateDownload()) {
                removeUpdateDownload(updateDownloadId);
                updateDownloadId = -1;
                showUpdateDownloadFailure();
                return;
            }
            updateHandler.post(updateProgressPoll);
        } catch (RuntimeException error) {
            Log.e(LOG_TAG, "Unable to download the WatchWave update", error);
            showUpdateDownloadFailure();
        }
    }

    private void pollUpdateProgress() {
        if (updateDownloadId < 0 || updateDialog == null || !updateDialog.isShowing()) return;
        DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        if (manager == null) {
            showUpdateDownloadFailure();
            return;
        }

        DownloadManager.Query query = new DownloadManager.Query().setFilterById(updateDownloadId);
        try (Cursor cursor = manager.query(query)) {
            if (cursor == null || !cursor.moveToFirst()) {
                showUpdateDownloadFailure();
                return;
            }
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (status == DownloadManager.STATUS_SUCCESSFUL
                    || status == DownloadManager.STATUS_FAILED) {
                handleUpdateDownloadComplete(updateDownloadId);
                return;
            }

            long downloaded = cursor.getLong(
                    cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            long total = cursor.getLong(
                    cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            updateProgress(downloaded, total);
            updateHandler.postDelayed(updateProgressPoll, 350L);
        } catch (RuntimeException error) {
            Log.e(LOG_TAG, "Unable to read the WatchWave update download progress", error);
            showUpdateDownloadFailure();
        }
    }

    private void updateProgress(long downloaded, long total) {
        if (updateProgressBar == null || updateProgressLabel == null) return;
        boolean hasTotal = total > 0;
        updateProgressBar.setIndeterminate(!hasTotal);
        if (!hasTotal) {
            updateProgressPercent.setText("");
            updateProgressLabel.setText("Downloading update");
            return;
        }
        int percent = (int) Math.min(100, downloaded * 100L / total);
        updateProgressBar.setProgress(percent);
        updateProgressPercent.setText(percent + "%");
        updateProgressLabel.setText(
                "Downloaded " + formatUpdateBytes(downloaded) + " of " + formatUpdateBytes(total));
    }

    /** Release notes are Markdown; strip the few markers we actually use for plain display. */
    private static String plainTextFromMarkdown(String notes) {
        if (notes == null) return "";
        String[] lines = notes.replace("\r\n", "\n").split("\n");
        StringBuilder out = new StringBuilder();
        for (String line : lines) {
            String cleaned = line.replaceFirst("^#{1,6}\\s*", "").replaceFirst("^[-*]\\s*", "").trim();
            if (cleaned.isEmpty()) continue;
            if (out.length() > 0) out.append('\n');
            out.append(cleaned);
        }
        return out.toString();
    }

    private String formatUpdateBytes(long bytes) {
        if (bytes < 1024L * 1024L) return (bytes / 1024L) + " KB";
        return String.format(java.util.Locale.US, "%.1f MB", bytes / (1024d * 1024d));
    }

    private void handleUpdateDownloadComplete(long downloadId) {
        if (downloadId != updateDownloadId) return;
        if (completedUpdateUri != null) return;
        updateHandler.removeCallbacks(updateProgressPoll);
        DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        if (manager == null) {
            showUpdateDownloadFailure();
            return;
        }

        DownloadManager.Query query = new DownloadManager.Query().setFilterById(downloadId);
        try (Cursor cursor = manager.query(query)) {
            if (cursor == null || !cursor.moveToFirst()) {
                showUpdateDownloadFailure();
                return;
            }
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (status == DownloadManager.STATUS_SUCCESSFUL) {
                Uri apkUri = manager.getUriForDownloadedFile(downloadId);
                if (apkUri == null) {
                    showUpdateDownloadFailure();
                    return;
                }
                completedUpdateUri = apkUri;
                updateProgress(1, 1);
                updateProgressLabel.setText("Download complete");
                updateMessage.setText("Confirm the update in Android’s installer.");
                updateAction.setText("Open installer");
                updateAction.setEnabled(true);
                updateAction.setAlpha(1f);
                launchUpdateInstaller(apkUri);
            } else if (status == DownloadManager.STATUS_FAILED) {
                showUpdateDownloadFailure();
            }
        } catch (RuntimeException error) {
            Log.e(LOG_TAG, "Unable to read the WatchWave update download status", error);
            showUpdateDownloadFailure();
        }
    }

    private void launchUpdateInstaller(Uri apkUri) {
        Intent installer = new Intent(Intent.ACTION_VIEW);
        installer.setDataAndType(apkUri, APK_MIME_TYPE);
        installer.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            updateMessage.setText("Confirm the update in Android’s installer.");
            startActivity(installer);
        } catch (ActivityNotFoundException | SecurityException error) {
            Log.e(LOG_TAG, "Unable to open Android's APK installer", error);
            updateMessage.setText("Android could not open the installer. Try opening it again.");
            updateAction.setText("Open installer");
            updateAction.setEnabled(true);
            updateAction.setAlpha(1f);
        }
    }

    private void showUpdateDownloadFailure() {
        updateHandler.removeCallbacks(updateProgressPoll);
        updateDownloadId = -1;
        completedUpdateUri = null;
        clearPersistedUpdateState();
        if (updateProgressContainer != null) updateProgressContainer.setVisibility(View.GONE);
        if (updateMessage != null) {
            updateMessage.setText("The update download failed. Check your connection and retry.");
        }
        if (updateAction != null) {
            updateAction.setText("Retry download");
            updateAction.setEnabled(true);
            updateAction.setAlpha(1f);
        }
    }

    private void finishUpdateIfInstalled() {
        if (pendingUpdateVersion == null) return;
        try {
            PackageInfo installed = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (installed.versionName == null
                    || compareVersions(installed.versionName, pendingUpdateVersion) < 0) {
                if (completedUpdateUri != null && updateMessage != null) {
                    updateMessage.setText("The update wasn’t installed. Tap below to try again.");
                    updateAction.setText("Open installer");
                    updateAction.setEnabled(true);
                    updateAction.setAlpha(1f);
                }
                return;
            }
            updateHandler.removeCallbacks(updateProgressPoll);
            removeUpdateDownload(updateDownloadId);
            if (updateDialog != null) {
                updateDialog.dismiss();
                updateDialog = null;
            }
            pendingUpdateCurrentVersion = null;
            pendingUpdateVersion = null;
            pendingUpdateUrl = null;
            completedUpdateUri = null;
            updateDownloadId = -1;
            clearPersistedUpdateState();
        } catch (PackageManager.NameNotFoundException error) {
            Log.e(LOG_TAG, "Unable to verify the installed WatchWave version", error);
        }
    }

    private static final class UpdateRelease {
        final String currentVersion;
        final String version;
        final String downloadUrl;
        final long size;
        final String notes;

        UpdateRelease(String currentVersion, String version, String downloadUrl,
                long size, String notes) {
            this.currentVersion = currentVersion;
            this.version = version;
            this.downloadUrl = downloadUrl;
            this.size = size;
            this.notes = notes;
        }
    }

    private void handleNativeGesture(float upX, float upY) {
        if (fullscreenView != null || webView == null) return;
        float dx = upX - downX;
        float dy = upY - downY;
        if (downX < dp(24) && dx > dp(72) && Math.abs(dx) > Math.abs(dy) * 1.3f) {
            handleWebViewBack();
        } else if (downY < dp(120) && dy > dp(96) && Math.abs(dy) > Math.abs(dx) * 1.4f) {
            // WebView.getScrollY() is always 0 for a web page (the content
            // scrolls inside the document, not the view), so ask the page.
            webView.evaluateJavascript(
                    "(window.scrollY||document.documentElement.scrollTop||0)",
                    value -> {
                        try {
                            if (Double.parseDouble(value) <= 8) webView.reload();
                        } catch (Exception ignored) {
                            // unparsable value: leave the page alone
                        }
                    });
        }
    }

    private boolean routeUrl(WebView view, Uri uri) {
        String scheme = uri.getScheme();
        if (scheme == null) return true;
        if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
            String host = uri.getHost();
            if (host != null && (host.equalsIgnoreCase("watchwave.pro")
                    || host.toLowerCase().endsWith(".watchwave.pro"))) {
                view.loadUrl(uri.toString());
                return true;
            }
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
            Toast.makeText(this, "No app can open this link", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private boolean isWatchWaveLink(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
        String host = uri.getHost();
        return host != null && (host.equalsIgnoreCase("watchwave.pro")
                || host.toLowerCase().endsWith(".watchwave.pro"));
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void exitFullscreen() {
        if (fullscreenView == null) return;
        View view = fullscreenView;
        fullscreenView = null;
        root.removeView(view);
        webView.setVisibility(View.VISIBLE);
        setPlayerOrientation(false);
        applySystemBars();
        if (fullscreenCallback != null) fullscreenCallback.onCustomViewHidden();
        fullscreenCallback = null;
        mediaPlaying = false;
        stopService(new Intent(this, MediaPlaybackService.class));
    }

    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT >= 26 && mediaPlaying && !isInPictureInPictureMode()) {
            try {
                enterPictureInPictureMode(new PictureInPictureParams.Builder()
                        .setAspectRatio(new Rational(16, 9)).build());
            } catch (IllegalStateException ignored) {
                // PiP may be disabled by the device or current window state.
            }
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (isWatchWaveLink(intent.getData()) && webView != null) {
            webView.loadUrl(intent.getData().toString());
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        activityResumed = true;
        finishUpdateIfInstalled();
        if (deferredUpdate != null) {
            UpdateRelease release = deferredUpdate;
            deferredUpdate = null;
            showMandatoryUpdate(release);
        }
        resumeUpdateDownloadUi();
    }

    @Override
    protected void onPause() {
        activityResumed = false;
        super.onPause();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != INSTALL_PERMISSION_REQUEST) return;
        if (Build.VERSION.SDK_INT >= 26 && getPackageManager().canRequestPackageInstalls()) {
            beginUpdateInstall();
        } else if (updateMessage != null) {
            updateMessage.setText(
                    "Allow WatchWave to install this update in Android settings, then return here.");
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPictureInPictureMode,
                                              android.content.res.Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPictureInPictureMode, newConfig);
        if (inPictureInPictureMode) {
            if (fullscreenView != null) fullscreenView.setVisibility(View.VISIBLE);
            if (progressBar != null) progressBar.setVisibility(View.GONE);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && webView != null && !barsHidden) {
            applySystemBars();
            if (!insetsInjected) injectSafeInsets();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    private void registerBackHandler() {
        if (Build.VERSION.SDK_INT < 33) return;
        backCallback = () -> {
            if (handleWebViewBack()) return;
            // Nothing left in the WebView history: switch this callback off so the
            // platform performs its own default back action, then leave the app.
            unregisterBackHandler();
            finish();
        };
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_OVERLAY, backCallback);
    }

    private void unregisterBackHandler() {
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
            backCallback = null;
        }
    }

    /**
     * Consumes one back press.
     *
     * @return true when the press was handled or queued for WebView handling.
     */
    private boolean handleWebViewBack() {
        if (updateDialog != null && updateDialog.isShowing()) return true;
        if (fullscreenView != null) {
            exitFullscreen();
            return true;
        }
        // Check if an HTML input is focused in the WebView
        if (webView != null) {
            webView.evaluateJavascript(
                "(function(){" +
                "  var active = document.activeElement;" +
                "  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {" +
                "    active.blur();" +
                "    return 'input_focused';" +
                "  }" +
                "  return 'no_input';" +
                "})()",
                value -> {
                    if ("input_focused".equals(value)) {
                        // Input was focused and blurred - consume the back event
                        // This is handled asynchronously, so we already consumed it below
                    }
                }
            );
            // Check if input is focused - if yes, consume back and hide keyboard
            // Since the check is async, we need to always consume back when keyboard is visible
            if (keyboardVisible) {
                InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) {
                    imm.hideSoftInputFromWindow(webView.getWindowToken(), 0);
                }
                return true;
            }
        }
        if (webView == null) return false;
        if (backNavigationPending) return true;
        backNavigationPending = true;
        webView.evaluateJavascript(
                "(function(){"
                        + "var settings=document.querySelector('[aria-labelledby=\"settings-title\"]');"
                        + "var e=new CustomEvent('watchwave:android-back',{cancelable:true});"
                        + "if(!window.dispatchEvent(e))return true;"
                        + "if(settings){"
                        + "var close=settings.querySelector('a[aria-label=\"Close settings\"]');"
                        + "if(close&&close.getClientRects().length){close.click();return true;}}"
                        + "var dialogs=Array.from(document.querySelectorAll("
                        + "'[role=\"dialog\"][aria-modal=\"true\"]')).filter(function(d){"
                        + "return d.getClientRects().length>0;});"
                        + "if(dialogs.length){dialogs.sort(function(a,b){"
                        + "return parseInt(getComputedStyle(a).zIndex||'0',10)-"
                        + "parseInt(getComputedStyle(b).zIndex||'0',10);});"
                        + "var d=dialogs[dialogs.length-1],a=document.activeElement;"
                        + "var t=a&&d.contains(a)?a:d;"
                        + "var k=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});"
                        + "t.dispatchEvent(k);"
                        + "if(!k.defaultPrevented){var c=d.querySelector("
                        + "'button[aria-label*=\"Close\" i],button[aria-label*=\"Cancel\" i],"
                        + "a[aria-label*=\"Close\" i],a[aria-label*=\"Cancel\" i]');"
                        + "if(c)c.click();}return true;}"
                        + "var closeSearch=document.querySelector('button[aria-label=\"Close search\"]');"
                        + "if(closeSearch&&closeSearch.getClientRects().length){closeSearch.click();return true;}"
                        + "var expanded=Array.from(document.querySelectorAll('[aria-expanded=\"true\"]'));"
                        + "for(var i=expanded.length-1;i>=0;i--){if(expanded[i].getClientRects().length){"
                        + "expanded[i].click();return true;}}"
                        + "return false;})()",
                handled -> {
                    backNavigationPending = false;
                    if (!"true".equals(handled)) goBackOrFinish();
                });
        return true;
    }

    private void goBackOrFinish() {
        if (webView == null) {
            finish();
            return;
        }
        WebBackForwardList history = webView.copyBackForwardList();
        int currentIndex = history.getCurrentIndex();
        for (int steps = 1; currentIndex - steps >= 0; steps++) {
            WebHistoryItem item = history.getItemAtIndex(currentIndex - steps);
            if (isProfilePickerUrl(item.getUrl())) continue;
            webView.goBackOrForward(-steps);
            return;
        }
        if (isHomeUrl(webView.getUrl())) {
            finish();
        } else {
            webView.evaluateJavascript(
                    "window.location.replace('" + HOME_URL + "')", null);
        }
    }

    private boolean isProfilePickerUrl(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        String path = uri.getPath();
        return "/profiles".equals(path) || "/profiles/".equals(path);
    }

    private boolean isHomeUrl(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        String path = uri.getPath();
        return "watchwave.pro".equalsIgnoreCase(uri.getHost())
                && (path == null || path.isEmpty() || "/".equals(path));
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (webView != null && event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) return true;
            if (event.getAction() == KeyEvent.ACTION_UP) return handleWebViewBack();
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onBackPressed() {
        // Always check if keyboard is showing first - if so, hide it and consume back
        if (keyboardVisible) {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null && webView != null) {
                imm.hideSoftInputFromWindow(webView.getWindowToken(), 0);
            }
            return;
        }
        if (handleWebViewBack()) return;
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        updateHandler.removeCallbacksAndMessages(null);
        if (updateReceiverRegistered) {
            unregisterReceiver(updateDownloadReceiver);
            updateReceiverRegistered = false;
        }
        if (networkCallback != null) {
            try {
                ConnectivityManager manager =
                        (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (manager != null) manager.unregisterNetworkCallback(networkCallback);
            } catch (RuntimeException ignored) {
                // Already unregistered or the process is tearing down.
            }
            networkCallback = null;
        }
        unregisterBackHandler();
        if (!mediaPlaying) stopService(new Intent(this, MediaPlaybackService.class));
        if (fullscreenView != null) exitFullscreen();
        if (webView != null) {
            webView.removeJavascriptInterface("Android");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private final class PlayerBridge {
        @JavascriptInterface
        public void enterFullscreen() {
            runOnUiThread(() -> {
                setPlayerOrientation(true);
                mediaPlaying = true;
                startMediaService();
            });
        }

        @JavascriptInterface
        public void exitFullscreen() {
            runOnUiThread(() -> {
                setPlayerOrientation(false);
                mediaPlaying = false;
                stopService(new Intent(MainActivity.this, MediaPlaybackService.class));
            });
        }

        @JavascriptInterface
        public void setMediaPlaying(boolean playing) {
            setMediaState(playing, true);
        }

        @JavascriptInterface
        public void setMediaState(boolean playing, boolean video) {
            runOnUiThread(() -> {
                mediaPlaying = playing;
                if (playing) startMediaService();
                else stopService(new Intent(MainActivity.this, MediaPlaybackService.class));
            });
        }

        /** Settings page toggle (off by default); persisted so it survives restarts. */
        @JavascriptInterface
        public void setAutoLandscapeEnabled(boolean enabled) {
            runOnUiThread(() -> {
                autoLandscapeEnabled = enabled;
                getSharedPreferences(APP_SETTINGS_PREFERENCES, MODE_PRIVATE)
                        .edit()
                        .putBoolean(AUTO_LANDSCAPE_PREFERENCE_KEY, enabled)
                        .apply();
            });
        }

        @JavascriptInterface
        public String getDownloadFolderName() {
            return downloadFolderName;
        }

        /** Renames the Downloads subfolder new files land in; existing files are left where they are. */
        @JavascriptInterface
        public void setDownloadFolderName(String name) {
            if (name == null) return;
            String sanitized = name.trim().replaceAll("[\\\\/:*?\"<>|]", "");
            if (sanitized.isEmpty()) sanitized = DEFAULT_DOWNLOAD_FOLDER;
            String finalName = sanitized;
            runOnUiThread(() -> {
                downloadFolderName = finalName;
                getSharedPreferences(APP_SETTINGS_PREFERENCES, MODE_PRIVATE)
                        .edit()
                        .putString(DOWNLOAD_FOLDER_PREFERENCE_KEY, finalName)
                        .apply();
            });
        }

        @JavascriptInterface
        public String listDownloads() {
            return listDownloadsJson();
        }

        @JavascriptInterface
        public String listActiveDownloads() {
            return listActiveDownloadsJson();
        }

        /** No app-level pause/resume on Android — DownloadManager only supports cancel. */
        @JavascriptInterface
        public void cancelActiveDownload(String id) {
            try {
                long parsed = Long.parseLong(id);
                runOnUiThread(() -> cancelDownloadById(parsed));
            } catch (NumberFormatException ignored) {
                // bad id from the page; nothing to cancel
            }
        }

        @JavascriptInterface
        public boolean deleteDownload(String name) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                Uri uri = findMediaStoreUri(name);
                if (uri == null) return false;
                try {
                    return getContentResolver().delete(uri, null, null) > 0;
                } catch (SecurityException e) {
                    return false;
                }
            }
            File file = resolveDownloadFile(name);
            return file != null && file.isFile() && file.delete();
        }

        /** Opens the specific file in another app via its MediaStore content:// URI (API 29+,
         *  no FileProvider needed since MediaStore grants its own URI permissions). Below that,
         *  this hand-rolled build has no AndroidX/FileProvider to safely expose a file:// URI,
         *  so it falls back to just opening the system Downloads app. */
        @JavascriptInterface
        public void revealDownload(String name) {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    Uri uri = findMediaStoreUri(name);
                    if (uri != null) {
                        try {
                            Intent intent = new Intent(Intent.ACTION_VIEW);
                            intent.setDataAndType(uri, getContentResolver().getType(uri));
                            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            startActivity(intent);
                            return;
                        } catch (Exception ignored) {
                            // falls through to the generic Downloads app below
                        }
                    }
                }
                try {
                    startActivity(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS));
                } catch (Exception ignored) {
                    // No app can handle this; nothing more we can do here.
                }
            });
        }
    }

    private void setPlayerOrientation(boolean fullscreen) {
        int orientation;
        if (fullscreen) {
            // Off by default: respect the device's own rotation lock instead of
            // forcing landscape, unless the user opted in from Settings.
            orientation = autoLandscapeEnabled
                    ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    : ActivityInfo.SCREEN_ORIENTATION_USER;
        } else if (getResources().getConfiguration().smallestScreenWidthDp >= 600) {
            orientation = ActivityInfo.SCREEN_ORIENTATION_USER;
        } else {
            orientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
        }
        setRequestedOrientation(orientation);
    }

    private void startMediaService() {
        Intent intent = new Intent(this, MediaPlaybackService.class);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent);
        else startService(intent);
    }
}
