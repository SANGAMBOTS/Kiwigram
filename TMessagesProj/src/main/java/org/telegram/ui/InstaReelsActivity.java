/*
 * Kiwigram - Instagram Reels (Official Instagram Login + Session Fetch + TG Share)
 */

package org.telegram.ui;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;

import org.telegram.messenger.AndroidUtilities;
import org.telegram.messenger.ApplicationLoader;
import org.telegram.messenger.R;
import org.telegram.messenger.SendMessagesHelper;
import org.telegram.ui.ActionBar.ActionBar;
import org.telegram.ui.ActionBar.BaseFragment;
import org.telegram.ui.Components.BulletinFactory;
import org.telegram.ui.Components.LayoutHelper;

public class InstaReelsActivity extends BaseFragment {

    private static final int COLOR_BG_BLACK = Color.parseColor("#0B0B0E");
    private static final int COLOR_GOLD = Color.parseColor("#F5C451");
    private static final int COLOR_GOLD_DARK = Color.parseColor("#D4AF37");
    private static final String OFFICIAL_IG_REELS_URL = "https://www.instagram.com/reels/";
    private static final String PREFS_NAME = "kiwigram_ig_prefs";
    private static final String KEY_IG_SESSION_ID = "ig_cookie_sessionid";
    private static final String KEY_IG_CSRF = "ig_cookie_csrftoken";

    private final String initialReelCode;
    private WebView webView;

    public InstaReelsActivity() {
        this(null);
    }

    public InstaReelsActivity(String initialReelCode) {
        this.initialReelCode = initialReelCode;
    }

    private SharedPreferences getPrefs() {
        return ApplicationLoader.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    public View createView(Context context) {
        actionBar.setBackButtonImage(R.drawable.ic_ab_back);
        actionBar.setAllowOverlayTitle(true);
        actionBar.setBackgroundColor(COLOR_BG_BLACK);
        actionBar.setTitleColor(COLOR_GOLD);
        actionBar.setItemsColor(COLOR_GOLD, false);
        actionBar.setTitle("Instagram Reels");

        actionBar.setActionBarMenuOnItemClick(new ActionBar.ActionBarMenuOnItemClick() {
            @Override
            public void onItemClick(int id) {
                if (id == -1) {
                    finishFragment();
                }
            }
        });

        FrameLayout root = new FrameLayout(context);
        root.setBackgroundColor(COLOR_BG_BLACK);
        fragmentView = root;

        webView = new WebView(context);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setDatabaseEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                captureInstagramSessionCookie(url);
            }
        });

        String startUrl = TextUtils.isEmpty(initialReelCode)
                ? OFFICIAL_IG_REELS_URL
                : "https://www.instagram.com/reel/" + initialReelCode + "/";
        webView.loadUrl(startUrl);
        root.addView(webView, LayoutHelper.createFrame(LayoutHelper.MATCH_PARENT, LayoutHelper.MATCH_PARENT));

        Button shareBtn = new Button(context);
        shareBtn.setText("Share Reel to TG ➤");
        shareBtn.setAllCaps(false);
        shareBtn.setTextColor(COLOR_BG_BLACK);
        GradientDrawable goldBtn = new GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{COLOR_GOLD_DARK, COLOR_GOLD}
        );
        goldBtn.setCornerRadius(AndroidUtilities.dp(20));
        shareBtn.setBackground(goldBtn);
        shareBtn.setPadding(AndroidUtilities.dp(16), 0, AndroidUtilities.dp(16), 0);
        shareBtn.setOnClickListener(v -> {
            String url = webView.getUrl();
            if (TextUtils.isEmpty(url)) {
                url = OFFICIAL_IG_REELS_URL;
            }
            openSharePicker(url);
        });
        root.addView(shareBtn, LayoutHelper.createFrame(LayoutHelper.WRAP_CONTENT, 42, Gravity.BOTTOM | Gravity.RIGHT, 0, 0, 14, 16));

        return fragmentView;
    }

    private void captureInstagramSessionCookie(String url) {
        if (TextUtils.isEmpty(url) || !url.contains("instagram.com")) {
            return;
        }
        String cookies = CookieManager.getInstance().getCookie("https://www.instagram.com/");
        if (TextUtils.isEmpty(cookies)) {
            return;
        }
        String sessionId = extractCookie(cookies, "sessionid");
        String csrf = extractCookie(cookies, "csrftoken");
        if (!TextUtils.isEmpty(sessionId)) {
            getPrefs().edit()
                    .putString(KEY_IG_SESSION_ID, sessionId)
                    .putString(KEY_IG_CSRF, csrf != null ? csrf : "")
                    .apply();
        }
    }

    private String extractCookie(String cookieHeader, String key) {
        String[] parts = cookieHeader.split(";");
        for (String part : parts) {
            String trimmed = part.trim();
            if (trimmed.startsWith(key + "=")) {
                return trimmed.substring(key.length() + 1);
            }
        }
        return null;
    }

    private void openSharePicker(String textToShare) {
        Bundle args = new Bundle();
        args.putBoolean("onlySelect", true);
        args.putInt("dialogsType", DialogsActivity.DIALOGS_TYPE_FORWARD);
        DialogsActivity fragment = new DialogsActivity(args);
        fragment.setDelegate((fragment1, dids, message, param, notify, scheduleDate, scheduleRepeatPeriod, topicsFragment) -> {
            for (int i = 0; i < dids.size(); i++) {
                long did = dids.get(i).dialogId;
                SendMessagesHelper.getInstance(currentAccount).sendMessage(
                        SendMessagesHelper.SendMessageParams.of(textToShare, did, null, null, null, true, null, null, null, notify, scheduleDate, 0, null, false)
                );
            }
            fragment1.finishFragment();
            BulletinFactory.of(InstaReelsActivity.this).createSimpleBulletin(R.drawable.msg_share, "Reel shared to Telegram!").show();
            return true;
        });
        presentFragment(fragment);
    }

    @Override
    public void onFragmentDestroy() {
        super.onFragmentDestroy();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
    }
}
