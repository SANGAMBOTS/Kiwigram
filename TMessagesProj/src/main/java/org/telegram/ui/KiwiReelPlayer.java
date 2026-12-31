package org.telegram.ui;

import android.app.Activity;
import org.telegram.messenger.MessagesController;
import org.telegram.messenger.MessageObject;
import org.telegram.messenger.SendMessagesHelper;
import org.telegram.tgnet.ConnectionsManager;
import org.telegram.tgnet.TLRPC;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.lang.ref.WeakReference;
import org.telegram.messenger.AndroidUtilities;
import static org.telegram.messenger.AndroidUtilities.dp;

/** One playback surface for profile covers, shared links and the main Reels tab. */
public final class KiwiReelPlayer extends Dialog {
    private static final String PLAYER = "https://reels.kiwiapi.net/player";
    private static WeakReference<KiwiReelPlayer> current = new WeakReference<>(null);
    private final WebView browser;
    private final TextView resize;
    private boolean mini;
    private final LinearLayout page;
    private float startX, startY;
    private int x, y;

    private static boolean valid(String key) {
        return key != null && key.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}");
    }

    public static boolean handle(Context context, Uri uri) {
        if (!"https".equals(uri.getScheme()) || !"reels.kiwiapi.net".equals(uri.getAuthority())
                || !"/player".equals(uri.getPath())) return false;
        Activity activity = AndroidUtilities.findActivity(context);
        String key = uri.getQueryParameter("reel");
        if (activity == null || activity.isFinishing() || (key != null && !valid(key))) return false;
        activity.runOnUiThread(() -> open(activity, key));
        return true;
    }

    public static void open(Activity activity, String key) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed() || (key != null && !valid(key))) return;
        KiwiReelPlayer old = current.get();
        if (old != null && old.isShowing()) {
            if (key == null && old.getOwnerActivity() == activity) {
                old.size(false);
                return;
            }
            old.dismiss();
        }
        KiwiReelPlayer player = new KiwiReelPlayer(activity);
        current = new WeakReference<>(player);
        player.show();
        player.size(false);
        player.browser.loadUrl(PLAYER + (key == null ? "" : "?reel=" + key));
    }

    private KiwiReelPlayer(Activity activity) {
        super(activity, android.R.style.Theme_Material_NoActionBar);
        setOwnerActivity(activity);
        setCanceledOnTouchOutside(false);
        Window window = getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        window.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
        page = new LinearLayout(activity);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(Color.BLACK);
        LinearLayout bar = new LinearLayout(activity);
        page.addView(bar, -1, dp(44));
        TextView title = control("Reels", "Drag floating player");
        bar.addView(title, new LinearLayout.LayoutParams(0, -1, 1));
        title.setOnTouchListener((view,event) -> {
            if (!mini) return false;
            WindowManager.LayoutParams lp = window.getAttributes();
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                startX = event.getRawX(); startY = event.getRawY(); x = lp.x; y = lp.y;
            } else if (event.getActionMasked() == MotionEvent.ACTION_MOVE) {
                View root = activity.getWindow().getDecorView();
                lp.x = Math.max(0, Math.min(root.getWidth()-lp.width, x+(int)(event.getRawX()-startX)));
                lp.y = Math.max(0, Math.min(root.getHeight()-lp.height, y+(int)(event.getRawY()-startY)));
                window.setAttributes(lp);
            }
            return true;
        });
        resize = control("\u2212", "Minimize");
        resize.setOnClickListener(v -> size(!mini));
        bar.addView(resize, dp(44), -1);
        TextView close = control("\u00d7","Close reels");
        close.setOnClickListener(v -> dismiss());
        bar.addView(close, dp(44), -1);
        browser = new WebView(activity);
        browser.setBackgroundColor(Color.BLACK);
        WebSettings settings = browser.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        browser.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                Uri uri = Uri.parse(url);
                if ("https".equals(uri.getScheme()) && "t.me".equals(uri.getAuthority()) && "/share/url".equals(uri.getPath())) {
                    String link = uri.getQueryParameter("url");
                    if (link != null && link.startsWith(PLAYER+"?reel=") && valid(link.substring(PLAYER.length()+6))) {
                        size(true);
                        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,link);
                        activity.startActivity(Intent.createChooser(send,"Share reel"));
                    }
                }
                return true;
            }
            @Override public void onPageFinished(WebView view,String url) {
                view.evaluateJavascript("document.head.insertAdjacentHTML('beforeend','<style>@media(max-width:250px){footer{padding:4px}aside{gap:2px;flex-wrap:wrap}button{font-size:11px;padding:5px}#caption{max-height:30px;overflow:hidden}}</style>')",null);
            }
        });
        page.addView(browser,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout tools = new LinearLayout(activity);
        page.addView(tools,-1,dp(44));
        TextView like = control("\u2661","Toggle heart reaction");
        TextView comments = control("\u270E","Comments");
        TextView save = control("\u2606","Save to Saved Messages");
        TextView auto = control("Auto","Auto advance");
        auto.setTextSize(13);
        for (TextView item : new TextView[]{like,comments,save,auto}) tools.addView(item,new LinearLayout.LayoutParams(0,-1,1));
        like.setOnClickListener(v -> social(true));
        comments.setOnClickListener(v -> social(false));
        auto.setOnClickListener(v -> {
            auto.setSelected(!auto.isSelected());
            auto.setTextColor(auto.isSelected()?0xfff2cc92:Color.WHITE);
            browser.evaluateJavascript("v.loop="+(!auto.isSelected())+";v.onended=()=>{if(!v.loop)go(1)}",null);
        });
        save.setOnClickListener(v -> browser.evaluateJavascript("index>=0?list[index].id:null",value -> {
            if (value == null || value.length()!=38) return;
            String key = value.substring(1,37);
            if (!valid(key) || !active()) return;
            long self = org.telegram.messenger.UserConfig.getInstance(account).getClientUserId();
            SendMessagesHelper.getInstance(account).sendMessage(SendMessagesHelper.SendMessageParams.of(PLAYER+"?reel="+key,self));
            notice("Queued for Saved Messages");
            signal(key,"save");
        }));
        setContentView(page);
        setOnDismissListener(d -> {
            if (current.get() == this) current.clear();
            page.removeView(browser);
            browser.destroy();
        });
    }

    private final int account = org.telegram.messenger.UserConfig.selectedAccount;
    private boolean pending;

    private void notice(String text) {
        Toast.makeText(getContext(), text, Toast.LENGTH_SHORT).show();
    }

    private boolean active() {
        return isShowing() && account == org.telegram.messenger.UserConfig.selectedAccount;
    }

    private void social(boolean heart) {
        if (pending || !active()) return;
        browser.evaluateJavascript("index>=0?list[index]:null", value -> {
            if (!active() || pending) return;
            try {
                org.json.JSONObject item = new org.json.JSONObject(value);
                String channel = item.optString("channel");
                long peer = item.optLong("peer");
                int post = item.optInt("post");
                String key = item.optString("id");
                if (!channel.equalsIgnoreCase("Kiwi_Reels") || post <= 0 || peer >= -1000000000000L || !valid(key)) {
                    notice("This reel has no linked post");
                    return;
                }
                pending = true;
                MessagesController mc = MessagesController.getInstance(account);
                mc.getUserNameResolver().resolve(channel, id -> {
                    pending = false;
                    if (!active()) return;
                    if (id == null || id != peer + 1000000000000L || mc.getChat(-id) == null) {
                        notice("Could not verify the reel channel");
                        return;
                    }
                    TLRPC.Chat chat = mc.getChat(-id);
                    if (heart) react(chat,post,key);
                    else new android.app.AlertDialog.Builder(getContext())
                            .setItems(new String[]{"Write comment","See comments"},(d,which) -> discussion(chat,post,key,which==0))
                            .show();
                });
            } catch (Exception e) { pending=false; notice("Wait for the reel to load"); }
        });
    }

    private void signal(String key, String action) {
        if (active() && valid(key)) browser.evaluateJavascript(
            "if(index>=0 && list[index].id==='"+key+"')signal('"+action+"')",null);
    }

    private void react(TLRPC.Chat chat,int post,String key) {
        pending = true;
        TLRPC.TL_channels_getMessages get = new TLRPC.TL_channels_getMessages();
        get.channel = MessagesController.getInputChannel(chat);
        get.id.add(post);
        ConnectionsManager network = ConnectionsManager.getInstance(account);
        network.sendRequest(get,(response,error) -> AndroidUtilities.runOnUIThread(() -> {
            pending = false;
            if (!active()) return;
            if (!(response instanceof TLRPC.messages_Messages) || ((TLRPC.messages_Messages)response).messages.isEmpty()) {
                notice("Post unavailable"); return;
            }
            TLRPC.Message message = ((TLRPC.messages_Messages)response).messages.get(0);
            if (message.id != post) return;
            TLRPC.TL_messages_sendReaction send = new TLRPC.TL_messages_sendReaction();
            send.peer = MessagesController.getInputPeer(chat);
            send.msg_id = post;
            boolean liked = false;
            if (message.reactions != null) {
                for (TLRPC.ReactionCount r : message.reactions.results) {
                    if (!r.chosen || r.reaction instanceof TLRPC.TL_reactionPaid) continue;
                    if (r.reaction instanceof TLRPC.TL_reactionEmoji && "\u2764".equals(((TLRPC.TL_reactionEmoji)r.reaction).emoticon.replace("\uFE0F",""))) liked=true;
                    else send.reaction.add(r.reaction);
                }
            }
            if (!liked) {
                TLRPC.TL_reactionEmoji emoji = new TLRPC.TL_reactionEmoji();
                emoji.emoticon = "\u2764";
                send.reaction.add(emoji);
            }
            if (!send.reaction.isEmpty()) send.flags |= 1;
            final boolean added = !liked;
            pending = true;
            network.sendRequest(send,(result,err) -> {
                if (result instanceof TLRPC.Updates) MessagesController.getInstance(account).processUpdates((TLRPC.Updates)result,false);
                AndroidUtilities.runOnUIThread(() -> {
                    pending=false;
                    if (!active()) return;
                    if (err!=null) {notice("Reaction unavailable");return;}
                    if (added) signal(key,"like");
                    notice(added ? "Liked" : "Like removed");
                });
            });
        }));
    }

    private void discussion(TLRPC.Chat chat,int post,String key,boolean write) {
        if (!active()) return;
        pending=true;
        TLRPC.TL_messages_getDiscussionMessage req = new TLRPC.TL_messages_getDiscussionMessage();
        req.peer = MessagesController.getInputPeer(chat);
        req.msg_id = post;
        ConnectionsManager.getInstance(account).sendRequest(req,(response,error) -> AndroidUtilities.runOnUIThread(() -> {
            pending=false;
            if (!active()) return;
            if (!(response instanceof TLRPC.TL_messages_discussionMessage)) {notice("Comments unavailable");return;}
            TLRPC.TL_messages_discussionMessage res=(TLRPC.TL_messages_discussionMessage)response;
            MessagesController mc=MessagesController.getInstance(account);
            mc.putUsers(res.users,false);
            mc.putChats(res.chats,false);
            java.util.ArrayList<MessageObject> thread=new java.util.ArrayList<>();
            for (TLRPC.Message m:res.messages) thread.add(new MessageObject(account,m,true,true));
            if (thread.isEmpty()) {notice("Comments unavailable");return;}
            MessageObject root=thread.get(0);
            if (write) {
                EditText field=new EditText(getContext());
                field.setHint("Write a public comment");
                field.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(1000)});
                new android.app.AlertDialog.Builder(getContext()).setTitle("Your Telegram profile will be visible")
                    .setView(field).setNegativeButton("Cancel",null).setPositiveButton("Send",(dialog,which)->{
                        String text=field.getText().toString().trim();
                        if (!active() || text.isEmpty()) return;
                        SendMessagesHelper.SendMessageParams p=SendMessagesHelper.SendMessageParams.of(text,root.getDialogId());
                        p.replyToMsg=root;
                        p.replyToTopMsg=root;
                        SendMessagesHelper.getInstance(account).sendMessage(p);
                        notice("Comment queued");
                        signal(key,"comment");
                    }).show();
            } else if (getOwnerActivity() instanceof LaunchActivity) {
                android.os.Bundle args=new android.os.Bundle();
                args.putLong("chat_id",-root.getDialogId());
                ChatActivity comments = new ChatActivity(args);
                comments.setThreadMessages(thread,chat,post,res.read_inbox_max_id,res.read_outbox_max_id,null);
                size(true);
                ((LaunchActivity)getOwnerActivity()).presentFragment(comments);
            }
        }));
    }

    static void pauseFor(Activity owner,boolean destroy) {
        KiwiReelPlayer p=current.get();
        if (p==null || p.getOwnerActivity()!=owner || !p.isShowing()) return;
        if (destroy) p.dismiss();
        else p.browser.evaluateJavascript("document.querySelector('video')?.pause()",null);
    }
    private TextView control(String text,String label) {
        TextView view = new TextView(getContext());
        view.setText(text);
        view.setContentDescription(label);
        view.setGravity(Gravity.CENTER);
        view.setTextSize(18);
        view.setTextColor(Color.WHITE);
        return view;
    }

    private void size(boolean small) {
        mini = small;
        android.graphics.drawable.GradientDrawable surface = new android.graphics.drawable.GradientDrawable();
        surface.setColor(Color.BLACK);
        surface.setCornerRadius(small ? dp(16) : 0);
        page.setBackground(surface);
        page.setClipToOutline(small);
        Window window = getWindow();
        View root = getOwnerActivity().getWindow().getDecorView();
        WindowManager.LayoutParams lp = window.getAttributes();
        lp.gravity = Gravity.TOP | Gravity.LEFT;
        lp.width = small ? Math.min(dp(204),root.getWidth()) : -1;
        lp.height = small ? Math.min(dp(406),root.getHeight()) : -1;
        lp.x = small ? Math.max(0,root.getWidth()-lp.width-dp(10)) : 0;
        lp.y = small ? dp(32) : 0;
        int flags = WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        lp.flags = small ? lp.flags | flags : lp.flags & ~flags;
        window.setAttributes(lp);
        resize.setText(small ? "\u2197" : "\u2212");
        resize.setContentDescription(small ? "Expand" : "Minimize");
    }
}
