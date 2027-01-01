package org.telegram.ui;

import android.app.Activity;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.text.InputFilter;
import android.view.*;
import android.widget.*;
import org.telegram.messenger.AndroidUtilities;
import org.telegram.messenger.R;
import org.telegram.messenger.Utilities;
import org.telegram.messenger.UserConfig;
import org.telegram.messenger.MessagesController;
import org.telegram.tgnet.ConnectionsManager;
import org.telegram.tgnet.TLRPC;
import org.telegram.tgnet.TLObject;
import org.telegram.ui.ActionBar.BaseFragment;
import org.telegram.ui.ActionBar.Theme;
import java.io.*;
import java.util.UUID;
import static org.telegram.messenger.AndroidUtilities.dp;

public class ReelUploadActivity extends BaseFragment {
    private static final String BOT = "REELS_Rbot";
    private static final int VIDEO = 5911, IMAGE = 5912;
    private Context context;
    private ImageView preview;
    private TextView info, share, select;
    private EditText caption, tags;
    private SeekBar scrub;
    private LinearLayout strip;
    private TextView play, chooseCover;
    private final ImageView[] frames = new ImageView[8];
    private volatile int filmGeneration;

    private void buttons(TextView left, TextView right) {
        LinearLayout row = new LinearLayout(context);
        LinearLayout.LayoutParams first = new LinearLayout.LayoutParams(0, -1, 1);
        first.rightMargin = dp(8);
        row.addView(left, first);
        row.addView(right, new LinearLayout.LayoutParams(0, -1, 1));
        add(row);
    }

    private void buildStrip(Uri uri, int length) {
        int version = ++filmGeneration;
        strip.setVisibility(View.GONE);
        // Avoid full-resolution decoding of eight frames on older devices.
        if (android.os.Build.VERSION.SDK_INT < 27) return;
        for (ImageView frame : frames) frame.setImageDrawable(null);
        Utilities.globalQueue.postRunnable(() -> {
            MediaMetadataRetriever retriever = new MediaMetadataRetriever();
            try {
                retriever.setDataSource(context, uri);
                for (int i = 0; i < frames.length && version == filmGeneration; i++) {
                    int index = i;
                    int progress = i * 1000 / frames.length;
                    Bitmap image = retriever.getScaledFrameAtTime((long) length * progress,
                        MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 160, 192);
                    if (image == null) continue;
                    AndroidUtilities.runOnUIThread(() -> {
                        if (version != filmGeneration || !uri.equals(video)) return;
                        frames[index].setImageBitmap(image);
                        strip.setVisibility(View.VISIBLE);
                    });
                }
            } catch (Exception ignored) {
                // The seek bar also works without thumbnails.
            } finally {
                try { retriever.release(); } catch (Exception ignored) {}
            }
        });
    }
    private Uri video;
    private Bitmap cover;
    private int duration;
    private volatile int generation;
    private boolean busy, sending;
    private int ink, muted, panel;
    private LinearLayout body;

    private TextView label(String s,int size,int color) {
        TextView v=new TextView(context);
        v.setText(s); v.setTextSize(size); v.setTextColor(color);
        v.setPadding(dp(8),dp(10),dp(8),dp(10));
        return v;
    }
    private GradientDrawable card(int color){
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(15));return d;
    }
    private TextView button(String s,View.OnClickListener action){
        TextView v=label(s,15,ink);v.setGravity(Gravity.CENTER);v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setBackground(card(panel));v.setOnClickListener(action);v.setMinHeight(dp(48));return v;
    }
    private EditText input(String hint,int max,int lines){
        EditText e=new EditText(context);
        e.setHint(hint);e.setHintTextColor(muted);e.setTextColor(ink);e.setTextSize(16);
        e.setBackground(card(panel));e.setMinLines(lines);e.setGravity(Gravity.TOP);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});
        e.setPadding(dp(14),dp(14),dp(14),dp(14));return e;
    }
    private void add(View v){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);
        lp.topMargin=dp(10);body.addView(v,lp);
    }
    private void pick(int request){
        if(sending)return;
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(request==VIDEO?"video/mp4":"image/*");
        try{startActivityForResult(i,request);}catch(ActivityNotFoundException ex){info.setText("No file picker available.");}
    }
    @Override public View createView(Context c){
        context=c;
        drafts=c.getSharedPreferences("reel_draft_"+getUserConfig().getClientUserId(),Context.MODE_PRIVATE);
        actionBar.setBackButtonImage(R.drawable.ic_ab_back);
        actionBar.setTitle("New reel");
        actionBar.setActionBarMenuOnItemClick(new org.telegram.ui.ActionBar.ActionBar.ActionBarMenuOnItemClick(){@Override public void onItemClick(int id){if(id==-1)finishFragment();}});
        ink=Theme.getColor(Theme.key_windowBackgroundWhiteBlackText);
        muted=Theme.getColor(Theme.key_windowBackgroundWhiteGrayText);
        panel=Theme.getColor(Theme.key_windowBackgroundGray);
        ScrollView scroll=new ScrollView(c);
        scroll.setBackgroundColor(Theme.getColor(Theme.key_windowBackgroundWhite));
        body=new LinearLayout(c);body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(16),0,dp(16),dp(70));scroll.addView(body);
        preview=new ImageView(c);preview.setScaleType(ImageView.ScaleType.CENTER_CROP);
        preview.setBackground(card(0xff201e1a));preview.setClipToOutline(true);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(dp(144),dp(256));
        lp.gravity=Gravity.CENTER_HORIZONTAL;lp.topMargin=dp(14);body.addView(preview,lp);
        preview.setImageResource(R.drawable.msg_video);
        preview.setContentDescription("Choose video or cover");
        preview.setOnClickListener(v->pick(video==null?VIDEO:IMAGE));
        select=button("Choose MP4",v->pick(VIDEO));
        play=button("Preview",v->previewVideo());
        buttons(select,play);
        info=label("Select a video up to 2 GB.",14,muted);add(info);
        strip = new LinearLayout(c);
        strip.setVisibility(View.GONE);
        strip.setBackground(card(panel));
        strip.setClipToOutline(true);
        add(strip);
        for(int i=0; i<frames.length; i++){
            int progress=i*1000/frames.length;
            ImageView frame = frames[i] = new ImageView(c);
            frame.setScaleType(ImageView.ScaleType.CENTER_CROP);
            frame.setContentDescription("Choose cover at "+progress/10+" percent");
            frame.setOnClickListener(v->{
                if(!sending&&!busy&&video!=null)load(video,false,(long)duration*progress);
            });
            strip.addView(frame,new LinearLayout.LayoutParams(0,dp(56),1));
        }
        scrub=new SeekBar(c);scrub.setMax(1000);scrub.setEnabled(false);add(scrub);
        scrub.setContentDescription("Cover frame");
        scrub.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onStartTrackingTouch(SeekBar s){}
            public void onProgressChanged(SeekBar s,int p,boolean from){
                if(from)info.setText("Cover frame at "+((long)duration*p/100000L)/10f+" s");
            }
            public void onStopTrackingTouch(SeekBar s){if(video!=null&&!sending)load(video,false,(long)duration*s.getProgress());}
        });
        chooseCover=button("Choose cover from gallery",v->pick(IMAGE));add(chooseCover);
        caption=input("Write a caption…",650,3);add(caption);
        tags=input("#hashtags",220,1);add(tags);
        add(label("Reels publish publicly. Moderators can see your account ID. You can close this screen while uploading. Keep KiwiGram running.",13,muted));
        anonymous=new android.widget.Switch(c);
        anonymous.setText("Anonymous OFF - Show my name");
        anonymous.setMinHeight(dp(48));
        anonymous.setSwitchMinWidth(dp(48));
        anonymous.setSwitchPadding(dp(8));
        anonymous.setOnCheckedChangeListener((view,checked)->view.setText(
                checked?"Anonymous ON - Hide my name":"Anonymous OFF - Show my name"));
        anonymous.setTextColor(Theme.getColor(Theme.key_windowBackgroundWhiteBlackText));
        add(anonymous);
        share=button("Publish reel",v->upload());share.setBackground(card(Theme.getColor(Theme.key_featuredStickers_addButton)));share.setTextColor(Theme.getColor(Theme.key_featuredStickers_buttonText));
        buttons(button("Save draft",v->saveDraft()),share);
        ready();

        if(drafts.contains("uri")){
            add(button("Discard saved draft",v->{drafts.edit().clear().apply();v.setVisibility(View.GONE);}));
            restoreDraft();
        }
        fragmentView=scroll;return scroll;
    }
    private void ready(){
        anonymous.setEnabled(!sending);
        caption.setEnabled(!sending);
        tags.setEnabled(!sending);
        select.setEnabled(!sending);
        share.setEnabled(!busy&&!sending&&video!=null&&cover!=null);
        share.setAlpha(share.isEnabled()?1f:.5f);
        boolean selected = video!=null;
        for(View v:new View[]{play,chooseCover,scrub}){
            v.setVisibility(selected?View.VISIBLE:View.GONE);
            v.setEnabled(!busy&&!sending&&selected);
        }
        if(!selected)strip.setVisibility(View.GONE);
    }
    @Override public void onActivityResultFragment(int request,int result,Intent data){
        if(result!=Activity.RESULT_OK||data==null||data.getData()==null||sending)return;
        if(request==VIDEO||request==IMAGE){pendingPhoto=null;load(data.getData(),request==IMAGE,0);}
    }
    private void load(Uri uri,boolean photo,long us){
        if(!"content".equals(uri.getScheme())||AndroidUtilities.isInternalUri(uri)){info.setText("Choose a gallery file.");return;}
        int task=++generation;busy=true;ready();info.setText("Preparing cover…");
        ContentResolver cr=context.getContentResolver();
        Utilities.globalQueue.postRunnable(()->{
            Bitmap bmp=null;int ms=0;
            try{
                if(photo){
                    BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;
                    try(InputStream in=cr.openInputStream(uri)){BitmapFactory.decodeStream(in,null,o);}
                    o.inJustDecodeBounds=false;o.inSampleSize=1;
                    while(Math.max(o.outWidth,o.outHeight)/o.inSampleSize>2048)o.inSampleSize*=2;
                    try(InputStream in=cr.openInputStream(uri)){bmp=BitmapFactory.decodeStream(in,null,o);}
                }else{
                    if(!"video/mp4".equals(cr.getType(uri)))throw new IOException();
                    try(android.content.res.AssetFileDescriptor fd=cr.openAssetFileDescriptor(uri,"r")){
                        if(fd==null||fd.getLength()>2147483648L)throw new IOException();
                    }
                    MediaMetadataRetriever r=new MediaMetadataRetriever();
                    try{
                        r.setDataSource(context,uri);
                        ms=Integer.parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
                        if(ms<=0)throw new IOException();
                        {
                            long at=Math.min(us,Math.max(0L,ms*1000L-40000));
                            try {
                                bmp=r.getFrameAtTime(at,MediaMetadataRetriever.OPTION_CLOSEST);
                            } catch (RuntimeException ignored) {}
                            if (bmp == null && us == 0 && android.os.Build.VERSION.SDK_INT >= 29) {
                                bmp = cr.loadThumbnail(uri, new android.util.Size(720, 1280), null);
                            }
                        }
                    }finally{r.release();}
                }
                if(bmp!=null)bmp=android.media.ThumbnailUtils.extractThumbnail(bmp,720,1280);
            }catch(Exception ex){bmp=null;}
            Bitmap result=bmp;int length=ms;
            AndroidUtilities.runOnUIThread(()->{
                if(task!=generation)return;
                busy=false;
                if (result == null && !photo && length > 0) {
                    Uri restoredCover = pendingPhoto;
                    pendingPhoto = null;
                    if (!uri.equals(video)) {
                        video = uri;
                        duration = length;
                        frameUs = 0;
                        galleryCover = null;
                        cover = null;
                        strip.setVisibility(View.GONE);
                        preview.setImageResource(R.drawable.msg_video);
                        select.setText("Change video");
                        play.setText("Preview");
                    }
                    if (restoredCover != null) { load(restoredCover, true, 0); return; }
                    info.setText("Frame unavailable. Choose a gallery cover or use H.264 MP4.");
                    ready();
                    return;
                }
                if(result==null){pendingPhoto=null;if(!photo&&!uri.equals(video)){video=null;cover=null;preview.setImageResource(R.drawable.msg_video);select.setText("Choose video  ·  MP4");}info.setText("Could not load this file. Choose another.");ready();return;}
                if(!photo){
                    boolean changed=!uri.equals(video);
                    video=uri;duration=length;frameUs=us;galleryCover=null;
                    if(changed)buildStrip(uri,length);
                    scrub.setProgress((int)(us/length));
                }else galleryCover=uri;
                cover=result;preview.setImageBitmap(result);select.setText("Change video");play.setText("Preview · "+(duration/100)/10f+"s");
                if(!photo&&pendingPhoto!=null){
                    Uri toLoad=pendingPhoto;pendingPhoto=null;load(toLoad,true,0);return;
                }
                info.setText(photo?"Custom cover selected":"Drag to select a cover frame");ready();
            });
        });
    }

    private Uri galleryCover;
    private long frameUs;
    private SharedPreferences drafts;

    private void previewVideo(){
        if(video==null||busy||sending){return;}
        android.app.Dialog popup=new android.app.Dialog(getParentActivity(),android.R.style.Theme_Black_NoTitleBar_Fullscreen);
        FrameLayout wrap=new FrameLayout(context);
        VideoView player=new VideoView(context);
        wrap.addView(player,new FrameLayout.LayoutParams(-1,-1,Gravity.CENTER));
        TextView done=button("Done",v->popup.dismiss());
        FrameLayout.LayoutParams p=new FrameLayout.LayoutParams(dp(88),dp(48),Gravity.TOP|Gravity.END);
        p.setMargins(dp(14),dp(18),dp(14),dp(14));wrap.addView(done,p);
        popup.setContentView(wrap);

        player.setOnPreparedListener(mp->{mp.setLooping(true);player.start();});
        player.setOnErrorListener((mp,what,extra)->{popup.dismiss();info.setText("Cannot preview video");return true;});
        player.setOnClickListener(v->{if(player.isPlaying())player.pause();else player.start();});
        player.setVideoURI(video);
        showDialog(popup,dialog->player.stopPlayback());
    }
    private void saveDraft(){
        if(video==null||busy||sending)return;
        try{
            for(Uri uri:new Uri[]{video,galleryCover})if(uri!=null){
                context.getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
        }catch(SecurityException ex){Toast.makeText(context,"Choose files from local storage to save a draft.",Toast.LENGTH_LONG).show();return;}
        drafts.edit().putString("uri",video.toString()).putString("photo",galleryCover==null?"":galleryCover.toString())
            .putString("caption",caption.getText().toString()).putString("tags",tags.getText().toString())
            .putBoolean("anonymous",anonymous.isChecked()).putLong("frame",frameUs).apply();
        Toast.makeText(context,"Draft saved on this device",Toast.LENGTH_SHORT).show();
    }
    private void restoreDraft(){
        anonymous.setChecked(drafts.getBoolean("anonymous",false));
        caption.setText(drafts.getString("caption",""));tags.setText(drafts.getString("tags",""));
        String uri=drafts.getString("uri","");
        if(uri.isEmpty())return;
        String photo=drafts.getString("photo","");
        pendingPhoto=photo.isEmpty()?null:Uri.parse(photo);
        load(Uri.parse(uri),false,drafts.getLong("frame",0));
    }
    private Uri pendingPhoto;
    private android.widget.Switch anonymous;
    private void upload(){
        if(!share.isEnabled())return;
        StringBuilder text=new StringBuilder(caption.getText().toString().trim());
        for(String tag:tags.getText().toString().split("[,\\s]+")){
            if(tag.isEmpty())continue;
            if(!tag.matches("#?[\\p{L}\\p{M}\\p{N}_]+")){tags.setError("Use letters, numbers or underscores");return;}
            if(text.length()>0)text.append(' ');
            if(!tag.startsWith("#"))text.append('#');
            text.append(tag);
        }
        if(text.length()>900){tags.setError("Shorten caption or hashtags");return;}
        final String visibility=anonymous.isChecked()?"anonymous":"public";
        if (running.contains(getUserConfig().getClientUserId())) {
            Toast.makeText(context,"A reel is already uploading",Toast.LENGTH_SHORT).show();
            return;
        }
        sending=true;
        ready();
        AndroidUtilities.hideKeyboard(caption);
        share.setText("Preparing upload...");
        uploadJob = new UploadJob(this, visibility, text.toString());
        uploadJob.start();
    }

    private static final java.util.Set<Long> running = new java.util.HashSet<>();
    private UploadJob uploadJob;

    // A job owns only the selected media and application context after the sheet closes.
    private static final class UploadJob {
        final java.lang.ref.WeakReference<ReelUploadActivity> screen;
        final java.lang.ref.WeakReference<Activity> activity;
        final Context context;
        final int account;
        final long userId;
        final Uri clip;
        final Bitmap poster;
        final String visibility, description, captionText, tagText;
        final SharedPreferences drafts;

        UploadJob(ReelUploadActivity owner, String visibility, String description) {
            screen = new java.lang.ref.WeakReference<>(owner);
            activity = new java.lang.ref.WeakReference<>(owner.getParentActivity());
            context = owner.context.getApplicationContext();
            account = owner.getCurrentAccount();
            userId = owner.getUserConfig().getClientUserId();
            clip = owner.video;
            poster = owner.cover;
            captionText = owner.caption.getText().toString();
            tagText = owner.tags.getText().toString();
            drafts = owner.drafts;
            this.visibility = visibility;
            this.description = description;
        }

        boolean sameUser() {
            return userId != 0 && UserConfig.getInstance(account).getClientUserId() == userId;
        }

        void progress(String label) {
            ReelUploadActivity owner = screen.get();
            if (owner != null && owner.uploadJob == this) owner.share.setText(label);
        }

        void complete(int code) {
            running.remove(userId);
            ReelUploadActivity owner = screen.get();
            if (owner != null && owner.uploadJob == this) owner.uploadJob = null;
            if (!sameUser()) return;
            if (code == 201) {
                if (clip.toString().equals(drafts.getString("uri","")) && captionText.equals(drafts.getString("caption",""))
                        && tagText.equals(drafts.getString("tags",""))) drafts.edit().clear().apply();
                if (owner != null) owner.finishFragment();
                if (UserConfig.selectedAccount == account) showPublished(activity.get());
                return;
            }
            String message = code == 403 ? "Uploads are restricted for this account."
                    : code == 4003 ? "Upload request rejected. Check your connection and app version."
                    : code == 429 ? "Upload limit reached or service busy. Try later."
                    : code == 400 || code == 413 ? "Check the MP4 file, cover and size."
                    : code == 401 ? "Could not verify your account. Try again."
                    : "Could not confirm publication. Check your reels before retrying.";
            if (owner != null) {
                owner.sending=false;
                owner.ready();
                owner.share.setText("Publish reel");
            }
            if (UserConfig.selectedAccount == account) Toast.makeText(context,message,Toast.LENGTH_LONG).show();
        }

        void start() {
            running.add(userId);
            MessagesController mc = MessagesController.getInstance(account);
            mc.getUserNameResolver().resolve(BOT,null,true,id -> {
                if (!sameUser() || id == null || id <= 0 || mc.getUser(id) == null || !mc.getUser(id).bot) {
                    complete(401);
                    return;
                }
                if (mc.getUser(id).bot_has_main_app) {
                    TLRPC.TL_messages_requestMainWebView req = new TLRPC.TL_messages_requestMainWebView();
                    req.bot=mc.getInputUser(id);
                    req.peer=mc.getInputPeer(id);
                    req.platform="android";
                    verify(req);
                } else {
                    TLRPC.TL_messages_requestWebView req = new TLRPC.TL_messages_requestWebView();
                    req.bot=mc.getInputUser(id);
                    req.peer=mc.getInputPeer(id);
                    req.platform="android";
                    req.url="https://kiwigramm.vercel.app/";
                    req.flags|=2;
                    req.from_bot_menu=true;
                    verify(req);
                }
            });
        }

        void verify(TLObject request) {
            ConnectionsManager.getInstance(account).sendRequest(request,(result,error) -> AndroidUtilities.runOnUIThread(() -> {
                String proof = null;
                if (result instanceof TLRPC.TL_webViewResultUrl) {
                    String url=((TLRPC.TL_webViewResultUrl)result).url;
                    if (url!=null) proof=Uri.parse("https://localhost/?"+Uri.parse(url).getEncodedFragment()).getQueryParameter("tgWebAppData");
                }
                if (!sameUser() || proof==null || proof.isEmpty()) { complete(401); return; }
                progress("Uploading...");
                String auth=proof;
                new Thread(() -> {
                    int code=0;
                    try { code=streamUpload(auth); }
                    catch (IOException|RuntimeException ignored) {}
                    int status=code;
                    AndroidUtilities.runOnUIThread(() -> complete(status));
                },"KiwiReelUpload").start();
            }));
        }

        private static void field(OutputStream out,String boundary,String name,String extra)throws IOException{
            out.write(("--"+boundary+"\r\nContent-Disposition: form-data; name=\""+name+"\""+extra+"\r\n\r\n").getBytes("UTF-8"));
        }

        private int streamUpload(String proof)throws IOException{
            String boundary="kiwi-"+UUID.randomUUID();
            java.net.URL endpoint=new java.net.URL("https://kiwigram-bot.onrender.com/v1/reels?identity="+visibility);
            java.net.HttpURLConnection conn=(java.net.HttpURLConnection)endpoint.openConnection();
            try(InputStream in=context.getContentResolver().openInputStream(clip)){
                if(in==null||!sameUser())return 0;
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(30000);
                conn.setReadTimeout(1800000);
                conn.setDoOutput(true);
                conn.setRequestMethod("POST");
                conn.setChunkedStreamingMode(65536);
                conn.setRequestProperty("X-Kiwi-Client","android");
                conn.setRequestProperty("Content-Type","multipart/form-data; boundary="+boundary);
                try(OutputStream out=new BufferedOutputStream(conn.getOutputStream(),65536)){
                    field(out,boundary,"auth","");
                    out.write((proof+"\r\n").getBytes("UTF-8"));
                    field(out,boundary,"caption","");
                    out.write((description+"\r\n").getBytes("UTF-8"));
                    field(out,boundary,"cover","; filename=\"cover.jpg\"\r\nContent-Type: image/jpeg");
                    if(!poster.compress(Bitmap.CompressFormat.JPEG,90,out))throw new IOException();
                    out.write(13);out.write(10);
                    field(out,boundary,"video","; filename=\"reel.mp4\"\r\nContent-Type: video/mp4");
                    byte[] buf=new byte[65536];
                    long total=0, previous=0;
                    int n;
                    while((n=in.read(buf))!=-1){
                        if(!sameUser())throw new IOException();
                        total+=n;
                        if(total>(2L<<30))return 413;
                        out.write(buf,0,n);
                        if(total-previous>=1048576){
                            previous=total;
                            String label="Uploading "+(total>>20)+" MB";
                            AndroidUtilities.runOnUIThread(()->progress(label));
                        }
                    }
                    out.write(("\r\n--"+boundary+"--\r\n").getBytes("UTF-8"));
                }
                int code = conn.getResponseCode();
                if (code == 403 && !"account-restricted".equals(conn.getHeaderField("X-Kiwi-Upload-Error"))) return 4003;
                return code;
            }finally{conn.disconnect();}
        }

    }

    private static void showPublished(Activity activity) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        FrameLayout root = activity.findViewById(android.R.id.content);
        if (root == null) return;
        View previous = root.findViewWithTag("kiwi-reel-published");
        if (previous != null) root.removeView(previous);

        LinearLayout banner = new LinearLayout(activity);
        banner.setTag("kiwi-reel-published");
        banner.setGravity(Gravity.CENTER_VERTICAL);
        banner.setPadding(dp(16), dp(5), dp(4), dp(5));
        GradientDrawable background = new GradientDrawable();
        background.setColor(0xff29251f);
        background.setCornerRadius(dp(30));
        background.setStroke(dp(1), 0xff695438);
        banner.setBackground(background);
        banner.setElevation(dp(14));
        banner.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        LinearLayout lines = new LinearLayout(activity);
        lines.setOrientation(LinearLayout.VERTICAL);
        TextView title = new TextView(activity);
        title.setText("Reel uploaded successfully");
        title.setTextSize(14);
        title.setTypeface(AndroidUtilities.bold());
        title.setTextColor(Color.WHITE);
        lines.addView(title);
        TextView detail = new TextView(activity);
        detail.setText("Your reel is now live.");
        detail.setTextSize(12);
        detail.setTextColor(0xffdfc8a4);
        lines.addView(detail);
        banner.addView(lines, new LinearLayout.LayoutParams(0, -2, 1));
        TextView close = new TextView(activity);
        close.setText("\u00D7");
        close.setTextSize(24);
        close.setTextColor(0xffdfc8a4);
        close.setContentDescription("Dismiss");
        close.setGravity(Gravity.CENTER);
        banner.addView(close, dp(44), dp(44));
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                Math.min(dp(420), Math.max(dp(120), root.getWidth()-dp(20))), -2, Gravity.TOP|Gravity.CENTER_HORIZONTAL);
        lp.topMargin = AndroidUtilities.statusBarHeight + dp(12);
        Runnable dismiss = () -> root.removeView(banner);
        close.setOnClickListener(v -> { banner.removeCallbacks(dismiss); dismiss.run(); });
        root.addView(banner, lp);
        banner.postDelayed(dismiss, 2000);
    }

    @Override public void onFragmentDestroy() {
        filmGeneration++;
        generation++;
        if (uploadJob != null) uploadJob.screen.clear();
        super.onFragmentDestroy();
    }
}
