/*
 * Kiwigram - Hybrid Reels System (KiwiGram Channel Reels + Official Instagram WebView)
 */

package org.telegram.ui;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.VideoView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.PagerSnapHelper;
import androidx.recyclerview.widget.RecyclerView;

import org.telegram.messenger.AndroidUtilities;
import org.telegram.messenger.DialogObject;
import org.telegram.messenger.FileLoader;
import org.telegram.messenger.MessageObject;
import org.telegram.messenger.MessagesController;
import org.telegram.messenger.R;
import org.telegram.messenger.SendMessagesHelper;
import org.telegram.tgnet.TLRPC;
import org.telegram.ui.ActionBar.ActionBar;
import org.telegram.ui.ActionBar.BaseFragment;
import org.telegram.ui.Components.BulletinFactory;
import org.telegram.ui.Components.LayoutHelper;

import java.io.File;
import java.util.ArrayList;

public class InstaReelsActivity extends BaseFragment {

    private static final int COLOR_BG_BLACK = Color.parseColor("#0B0B0E");
    private static final int COLOR_SURFACE = Color.parseColor("#14141A");
    private static final int COLOR_GOLD = Color.parseColor("#F5C451");
    private static final int COLOR_GOLD_DARK = Color.parseColor("#D4AF37");
    private static final String OFFICIAL_IG_REELS_URL = "https://www.instagram.com/reels/";

    private final String initialReelCode;
    private final ArrayList<MessageObject> channelReels = new ArrayList<>();

    private boolean isInstagramMode;
    private Button tabKiwigramBtn;
    private Button tabInstagramBtn;
    private FrameLayout kiwigramFeedContainer;
    private FrameLayout instagramContainer;
    private RecyclerView reelsRecycler;
    private LinearLayoutManager layoutManager;
    private ReelsAdapter reelsAdapter;
    private WebView webView;
    private int currentSnapPos = 0;

    public InstaReelsActivity() {
        this(null);
    }

    public InstaReelsActivity(String initialReelCode) {
        this.initialReelCode = initialReelCode;
        this.isInstagramMode = !TextUtils.isEmpty(initialReelCode);
    }

    @Override
    public View createView(Context context) {
        actionBar.setBackButtonImage(R.drawable.ic_ab_back);
        actionBar.setAllowOverlayTitle(true);
        actionBar.setBackgroundColor(COLOR_BG_BLACK);
        actionBar.setTitleColor(COLOR_GOLD);
        actionBar.setItemsColor(COLOR_GOLD, false);
        actionBar.setTitle("KiwiGram Hybrid Reels");

        actionBar.setActionBarMenuOnItemClick(new ActionBar.ActionBarMenuOnItemClick() {
            @Override
            public void onItemClick(int id) {
                if (id == -1) {
                    finishFragment();
                }
            }
        });

        LinearLayout root = new LinearLayout(context);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(COLOR_BG_BLACK);
        fragmentView = root;

        LinearLayout tabsRow = new LinearLayout(context);
        tabsRow.setOrientation(LinearLayout.HORIZONTAL);
        tabsRow.setBackgroundColor(COLOR_SURFACE);
        tabsRow.setPadding(AndroidUtilities.dp(12), AndroidUtilities.dp(8), AndroidUtilities.dp(12), AndroidUtilities.dp(8));

        tabKiwigramBtn = new Button(context);
        tabKiwigramBtn.setText("KiwiGram Reels");
        tabKiwigramBtn.setAllCaps(false);
        tabKiwigramBtn.setOnClickListener(v -> switchMode(false));
        tabsRow.addView(tabKiwigramBtn, LayoutHelper.createLinear(0, 38, 1f, 0, 0, 6, 0));

        tabInstagramBtn = new Button(context);
        tabInstagramBtn.setText("Instagram Official");
        tabInstagramBtn.setAllCaps(false);
        tabInstagramBtn.setOnClickListener(v -> switchMode(true));
        tabsRow.addView(tabInstagramBtn, LayoutHelper.createLinear(0, 38, 1f, 6, 0, 0, 0));

        root.addView(tabsRow, LayoutHelper.createLinear(LayoutHelper.MATCH_PARENT, LayoutHelper.WRAP_CONTENT));

        FrameLayout contentHost = new FrameLayout(context);
        root.addView(contentHost, LayoutHelper.createLinear(LayoutHelper.MATCH_PARENT, 0, 1f));

        buildKiwigramFeed(context, contentHost);
        buildInstagramOfficialWebView(context, contentHost);

        switchMode(isInstagramMode);
        return fragmentView;
    }

    private void buildKiwigramFeed(Context context, FrameLayout host) {
        kiwigramFeedContainer = new FrameLayout(context);
        kiwigramFeedContainer.setBackgroundColor(Color.BLACK);

        loadChannelVideos();

        if (channelReels.isEmpty()) {
            TextView empty = new TextView(context);
            empty.setText("No Telegram channel videos cached yet.\nOpen a channel with videos and come back to Reels!");
            empty.setTextColor(COLOR_GOLD);
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(AndroidUtilities.dp(24), 0, AndroidUtilities.dp(24), 0);
            kiwigramFeedContainer.addView(empty, LayoutHelper.createFrame(LayoutHelper.MATCH_PARENT, LayoutHelper.MATCH_PARENT));
        } else {
            reelsRecycler = new RecyclerView(context);
            layoutManager = new LinearLayoutManager(context, LinearLayoutManager.VERTICAL, false);
            reelsRecycler.setLayoutManager(layoutManager);
            PagerSnapHelper snapHelper = new PagerSnapHelper();
            snapHelper.attachToRecyclerView(reelsRecycler);
            reelsAdapter = new ReelsAdapter();
            reelsRecycler.setAdapter(reelsAdapter);

            reelsRecycler.addOnScrollListener(new RecyclerView.OnScrollListener() {
                @Override
                public void onScrollStateChanged(@NonNull RecyclerView recyclerView, int newState) {
                    if (newState == RecyclerView.SCROLL_STATE_IDLE) {
                        View snapped = snapHelper.findSnapView(layoutManager);
                        if (snapped != null) {
                            int pos = layoutManager.getPosition(snapped);
                            if (pos != RecyclerView.NO_POSITION && pos != currentSnapPos) {
                                currentSnapPos = pos;
                                preloadAdjacent(pos);
                                reelsAdapter.notifyDataSetChanged();
                            }
                        }
                    }
                }
            });

            preloadAdjacent(0);
            kiwigramFeedContainer.addView(reelsRecycler, LayoutHelper.createFrame(LayoutHelper.MATCH_PARENT, LayoutHelper.MATCH_PARENT));
        }

        host.addView(kiwigramFeedContainer, LayoutHelper.createFrame(LayoutHelper.MATCH_PARENT, LayoutHelper.MATCH_PARENT));
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void buildInstagramOfficialWebView(Context context, FrameLayout host) {
        instagramContainer = new FrameLayout(context);
        instagramContainer.setBackgroundColor(COLOR_BG_BLACK);

        webView = new WebView(context);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setDatabaseEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient());

        String startUrl = TextUtils.isEmpty(initialReelCode)
                ? OFFICIAL_IG_REELS_URL
                : "https://www.instagram.com/reel/" + initialReelCode + "/";
        webView.loadUrl(startUrl);
        instagramContainer.addView(webView, LayoutHelper.createFrame(LayoutHelper.MATCH_PARENT, LayoutHelper.MATCH_PARENT));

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
        instagramContainer.addView(shareBtn, LayoutHelper.createFrame(LayoutHelper.WRAP_CONTENT, 42, Gravity.BOTTOM | Gravity.RIGHT, 0, 0, 14, 16));

        host.addView(instagramContainer, LayoutHelper.createFrame(LayoutHelper.MATCH_PARENT, LayoutHelper.MATCH_PARENT));
    }

    private void switchMode(boolean instagram) {
        isInstagramMode = instagram;
        kiwigramFeedContainer.setVisibility(instagram ? View.GONE : View.VISIBLE);
        instagramContainer.setVisibility(instagram ? View.VISIBLE : View.GONE);
        styleModeButton(tabKiwigramBtn, !instagram);
        styleModeButton(tabInstagramBtn, instagram);
    }

    private void styleModeButton(Button btn, boolean active) {
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(AndroidUtilities.dp(10));
        if (active) {
            bg.setColor(COLOR_GOLD);
            btn.setTextColor(COLOR_BG_BLACK);
        } else {
            bg.setColor(Color.parseColor("#1D1D24"));
            bg.setStroke(AndroidUtilities.dp(1), Color.parseColor("#44D4AF37"));
            btn.setTextColor(COLOR_GOLD);
        }
        btn.setBackground(bg);
    }

    private void loadChannelVideos() {
        channelReels.clear();
        MessagesController mc = MessagesController.getInstance(currentAccount);
        ArrayList<TLRPC.Dialog> dialogs = mc.getDialogs(0);
        for (int i = 0; i < dialogs.size() && channelReels.size() < 40; i++) {
            TLRPC.Dialog dialog = dialogs.get(i);
            MessageObject msg = mc.dialogMessage.get(dialog.id);
            if (msg != null && msg.isVideo() && !msg.isRoundVideo()) {
                channelReels.add(msg);
            }
        }
    }

    private void preloadAdjacent(int position) {
        for (int offset = 0; offset <= 1; offset++) {
            int idx = position + offset;
            if (idx >= 0 && idx < channelReels.size()) {
                MessageObject msg = channelReels.get(idx);
                TLRPC.Document doc = msg.getDocument();
                if (doc != null) {
                    FileLoader.getInstance(currentAccount).loadFile(doc, msg, FileLoader.PRIORITY_HIGH, 0);
                }
            }
        }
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

    private void reactToMessage(MessageObject msg) {
        if (msg == null) return;
        TLRPC.TL_reactionEmoji reaction = new TLRPC.TL_reactionEmoji();
        reaction.emoticon = "❤️";
        SendMessagesHelper.getInstance(currentAccount).sendReaction(msg, reaction, false, true, this, null);
    }

    @Override
    public void onFragmentDestroy() {
        super.onFragmentDestroy();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
    }

    private class ReelsAdapter extends RecyclerView.Adapter<ReelsAdapter.ReelViewHolder> {

        @NonNull
        @Override
        public ReelViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            FrameLayout slide = new FrameLayout(parent.getContext());
            slide.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            slide.setBackgroundColor(Color.BLACK);
            return new ReelViewHolder(slide);
        }

        @Override
        public void onBindViewHolder(@NonNull ReelViewHolder holder, int position) {
            holder.bind(channelReels.get(position), position == currentSnapPos);
        }

        @Override
        public int getItemCount() {
            return channelReels.size();
        }

        class ReelViewHolder extends RecyclerView.ViewHolder {
            final VideoView videoView;
            final TextView heartBurst;
            final TextView titleView;
            final TextView captionView;
            final Button likeBtn;
            final Button shareBtn;

            ReelViewHolder(FrameLayout container) {
                super(container);
                Context ctx = container.getContext();

                videoView = new VideoView(ctx);
                container.addView(videoView, LayoutHelper.createFrame(LayoutHelper.MATCH_PARENT, LayoutHelper.MATCH_PARENT, Gravity.CENTER));

                heartBurst = new TextView(ctx);
                heartBurst.setText("♥");
                heartBurst.setTextColor(COLOR_GOLD);
                heartBurst.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 64);
                heartBurst.setVisibility(View.GONE);
                container.addView(heartBurst, LayoutHelper.createFrame(LayoutHelper.WRAP_CONTENT, LayoutHelper.WRAP_CONTENT, Gravity.CENTER));

                LinearLayout info = new LinearLayout(ctx);
                info.setOrientation(LinearLayout.VERTICAL);
                info.setPadding(AndroidUtilities.dp(16), AndroidUtilities.dp(24), AndroidUtilities.dp(88), AndroidUtilities.dp(20));

                titleView = new TextView(ctx);
                titleView.setTextColor(COLOR_GOLD);
                titleView.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 15);
                info.addView(titleView);

                captionView = new TextView(ctx);
                captionView.setTextColor(Color.WHITE);
                captionView.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 13);
                captionView.setMaxLines(3);
                info.addView(captionView);

                container.addView(info, LayoutHelper.createFrame(LayoutHelper.MATCH_PARENT, LayoutHelper.WRAP_CONTENT, Gravity.BOTTOM));

                LinearLayout actions = new LinearLayout(ctx);
                actions.setOrientation(LinearLayout.VERTICAL);
                actions.setPadding(0, 0, AndroidUtilities.dp(12), AndroidUtilities.dp(24));

                likeBtn = new Button(ctx);
                likeBtn.setText("♥");
                likeBtn.setTextColor(COLOR_GOLD);
                likeBtn.setBackgroundColor(Color.parseColor("#880B0B0E"));
                actions.addView(likeBtn, LayoutHelper.createLinear(56, 44, 0, 0, 0, 10));

                shareBtn = new Button(ctx);
                shareBtn.setText("➤");
                shareBtn.setTextColor(COLOR_GOLD);
                shareBtn.setBackgroundColor(Color.parseColor("#880B0B0E"));
                actions.addView(shareBtn, LayoutHelper.createLinear(56, 44));

                container.addView(actions, LayoutHelper.createFrame(LayoutHelper.WRAP_CONTENT, LayoutHelper.WRAP_CONTENT, Gravity.BOTTOM | Gravity.RIGHT));
            }

            @SuppressLint("ClickableViewAccessibility")
            void bind(MessageObject msg, boolean isActive) {
                long dialogId = msg.getDialogId();
                TLRPC.Chat chat = DialogObject.isChatDialog(dialogId) ? MessagesController.getInstance(currentAccount).getChat(-dialogId) : null;
                titleView.setText(chat != null ? chat.title : "KiwiGram Channel");
                captionView.setText(msg.caption != null ? msg.caption : "");

                File file = FileLoader.getInstance(currentAccount).getPathToMessage(msg.messageOwner);
                if (file != null && file.exists()) {
                    videoView.setVideoURI(Uri.fromFile(file));
                    videoView.setOnPreparedListener(mp -> {
                        mp.setLooping(true);
                        if (isActive) {
                            videoView.start();
                        }
                    });
                }

                GestureDetector detector = new GestureDetector(videoView.getContext(), new GestureDetector.SimpleOnGestureListener() {
                    @Override
                    public boolean onDoubleTap(MotionEvent e) {
                        heartBurst.setVisibility(View.VISIBLE);
                        heartBurst.setAlpha(1f);
                        heartBurst.animate().alpha(0f).setDuration(600).withEndAction(() -> heartBurst.setVisibility(View.GONE)).start();
                        reactToMessage(msg);
                        return true;
                    }

                    @Override
                    public boolean onSingleTapConfirmed(MotionEvent e) {
                        if (videoView.isPlaying()) {
                            videoView.pause();
                        } else {
                            videoView.start();
                        }
                        return true;
                    }
                });
                videoView.setOnTouchListener((v, event) -> {
                    detector.onTouchEvent(event);
                    return true;
                });

                likeBtn.setOnClickListener(v -> reactToMessage(msg));
                shareBtn.setOnClickListener(v -> {
                    String link = (chat != null && !TextUtils.isEmpty(chat.username))
                            ? ("https://t.me/" + chat.username + "/" + msg.getId())
                            : (msg.caption != null ? msg.caption.toString() : "KiwiGram Reel");
                    openSharePicker(link);
                });
            }
        }
    }
}
