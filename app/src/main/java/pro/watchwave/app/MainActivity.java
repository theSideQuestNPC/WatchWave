package pro.watchwave.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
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
import android.webkit.URLUtil;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebHistoryItem;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.Toast;
import android.util.Rational;

public final class MainActivity extends Activity {
    private static final String HOME_URL = "https://watchwave.pro/";
    private static final String LOG_TAG = "WatchWave";
    private static final int PAGE_BACKGROUND = 0xFF141414;
    private static final float STATUS_BAR_FALLBACK_CSS_PX = 28f;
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
    private boolean playerOpen;
    private boolean videoPlaying;
    private boolean barsHidden;
    private int safeTopPx;
    private int safeBottomPx;
    private int safeLeftPx;
    private int safeRightPx;
    private boolean insetsInjected;
    private boolean backNavigationPending;
    private long pageLoadGeneration;
    private float downX;
    private float downY;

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
            + "st.textContent+='@media(min-width:768px){html.android-app [data-mobile-safe-page] .ww-hero-wrap{padding-top:calc(var(--safe-top,28px) + var(--ww-header-content-height,68px) + 16px)!important;padding-bottom:72px!important}html.android-app [data-mobile-safe-page] .ww-hero-wrap>.ww-hero-surface{height:clamp(420px,58vh,520px)!important;min-height:0!important}}';"
            + "st.textContent+='@media(max-width:639px){html.android-app [data-mobile-safe-page] .ww-hero-surface{overflow:visible!important}html.android-app [data-mobile-safe-page] .ww-hero-content{translate:none!important;transform:translateY(clamp(68px,9svh,108px))!important;padding-bottom:0!important}html.android-app [data-mobile-safe-page] .ww-hero-content [role=\"tablist\"]{margin-top:12px!important}html.android-app [data-mobile-safe-page] .ww-hero-wrap{padding-bottom:clamp(136px,18svh,168px)!important}}';"
            + "(document.head||document.documentElement).appendChild(st);"
            + "if(window.__watchwaveNativeHooks)return;window.__watchwaveNativeHooks=true;"
            + "var hideErrorToasts=function(){document.querySelectorAll('[data-sonner-toast]').forEach(function(t){"
            + "var text=(t.textContent||'').replace(/\\s+/g,' ').trim();"
            + "if(/^Something went wrong[.!]?\\s*Script error\\.?$/i.test(text))t.style.setProperty('display','none','important');});};"
            + "hideErrorToasts();var syncPlayerOpen=function(){try{Android.setPlayerOpen(!!(document.body&&document.body.hasAttribute('data-player-open')));}catch(err){}};"
            + "syncPlayerOpen();new MutationObserver(function(){hideErrorToasts();syncPlayerOpen();}).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['data-player-open']});"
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
                videoPlaying = true;
                updateKeepScreenOn();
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
                if (message != null && message.trim().matches(
                        "(?i)(?:something went wrong[.!]?\\s*)?script error\\.?")) {
                    android.util.Log.w(LOG_TAG, "Suppressed opaque JavaScript error alert");
                    result.cancel();
                    return true;
                }
                return super.onJsAlert(view, url, message, result);
            }
        });
        webView.setWebViewClient(new WebViewClient() {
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

        Uri deepLink = getIntent() == null ? null : getIntent().getData();
        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else if (isWatchWaveLink(deepLink)) {
            webView.loadUrl(deepLink.toString());
        } else {
            webView.loadUrl(HOME_URL);
        }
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
            if (top != safeTopPx || bottom != safeBottomPx
                    || left != safeLeftPx || right != safeRightPx) {
                safeTopPx = top;
                safeBottomPx = bottom;
                safeLeftPx = left;
                safeRightPx = right;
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
            request.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, filename);
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) request.addRequestHeader("Cookie", cookie);
            if (userAgent != null) request.addRequestHeader("User-Agent", userAgent);
            if (webView.getUrl() != null) request.addRequestHeader("Referer", webView.getUrl());
            manager.enqueue(request);
            Toast.makeText(this, "Download started", Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "Unable to start download", Toast.LENGTH_LONG).show();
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
        videoPlaying = false;
        updateKeepScreenOn();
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
        if (fullscreenView != null) {
            exitFullscreen();
            return true;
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
        if (handleWebViewBack()) return;
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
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
        public void setPlayerOpen(boolean open) {
            runOnUiThread(() -> {
                playerOpen = open;
                updateKeepScreenOn();
            });
        }

        @JavascriptInterface
        public void setMediaState(boolean playing, boolean video) {
            runOnUiThread(() -> {
                mediaPlaying = playing;
                videoPlaying = playing && video;
                updateKeepScreenOn();
                if (playing) startMediaService();
                else stopService(new Intent(MainActivity.this, MediaPlaybackService.class));
            });
        }
    }

    private void setPlayerOrientation(boolean fullscreen) {
        int orientation;
        if (fullscreen) {
            orientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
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

    private void updateKeepScreenOn() {
        int flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        if (playerOpen || videoPlaying || fullscreenView != null) {
            getWindow().addFlags(flag);
        } else {
            getWindow().clearFlags(flag);
        }
    }
}
