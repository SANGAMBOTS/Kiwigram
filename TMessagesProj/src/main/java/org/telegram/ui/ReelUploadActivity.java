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
import org.telegram.messenger.FileLoader;
import org.telegram.messenger.R;
import org.telegram.messenger.NotificationCenter;
import org.telegram.messenger.MessageObject;
import org.telegram.messenger.SendMessageChatArguments;
import org.telegram.messenger.SendMessagesHelper;
import org.telegram.messenger.Utilities;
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
    private int duration, generation;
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
        preview.setBackground(card(0xff191b20));preview.setClipToOutline(true);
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
        add(label("Upload to @"+BOT+" via Telegram. Video and cover appear in your bot chat and private storage channels. Channel admins can view them. Your video and caption publish immediately. Moderators can see your account ID.",13,muted));
        anonymous=new android.widget.Switch(c);
        anonymous.setText("Anonymous OFF - Show my name");
        anonymous.setMinHeight(dp(48));
        anonymous.setSwitchMinWidth(dp(48));
        anonymous.setSwitchPadding(dp(8));
        anonymous.setOnCheckedChangeListener((view,checked)->view.setText(
                checked?"Anonymous ON - Hide my name":"Anonymous OFF - Show my name"));
        anonymous.setTextColor(Theme.getColor(Theme.key_windowBackgroundWhiteBlackText));
        add(anonymous);
        share=button("Upload reel",v->upload());share.setBackground(card(0xff3367e8));share.setTextColor(Color.WHITE);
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
                            bmp=r.getFrameAtTime(at,MediaMetadataRetriever.OPTION_CLOSEST);
                        }
                    }finally{r.release();}
                }
                if(bmp!=null)bmp=android.media.ThumbnailUtils.extractThumbnail(bmp,720,1280);
            }catch(Exception ex){bmp=null;}
            Bitmap result=bmp;int length=ms;
            AndroidUtilities.runOnUIThread(()->{
                if(task!=generation)return;
                busy=false;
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
        sending=true;ready();share.setText("Preparing upload…");
        int task=++generation;
        getMessagesController().getUserNameResolver().resolve(BOT,null,true,id->{
            if(task!=generation)return;
            if(id==null||id<=0||getMessagesController().getUser(id)==null||!getMessagesController().getUser(id).bot){
                fail("Cannot reach @"+BOT+". Try again.");return;
            }
            String key=UUID.randomUUID().toString();
            File cache=context.getExternalCacheDir();
            if(cache==null)cache=FileLoader.getDirectory(FileLoader.MEDIA_DIR_CACHE);
            if(cache==null){fail("Cover storage unavailable");return;}
            File jpg=new File(cache,"reel-"+key+".jpg");
            if(AndroidUtilities.isInternalUri(Uri.fromFile(jpg))){fail("Cover storage unavailable");return;}
            Utilities.globalQueue.postRunnable(()->{
                try(FileOutputStream out=new FileOutputStream(jpg)){
                    if(!cover.compress(Bitmap.CompressFormat.JPEG,90,out))throw new IOException();
                }catch(Exception e){AndroidUtilities.runOnUIThread(()->{if(task==generation)fail("Cannot prepare cover");});return;}
                AndroidUtilities.runOnUIThread(()->{
                    if(task!=generation)return;
                    String header="#kiwireel "+visibility+" "+key+" ";
                    showReceipt(id,key);
                    send(id,jpg.getAbsolutePath(),null,"image/jpeg",header+"cover");
                    send(id,null,video,"video/mp4",header+"video\n"+text);
                });
            });
        });
    }
    private long receiptBot;
    private String receiptKey;
    private TextView receiptText;
    private ProgressBar progress;
    private final NotificationCenter.NotificationCenterDelegate receiptObserver = this::onReceipt;
    private void onReceipt(int event,int account,Object... args) {
        if(account!=currentAccount || args.length<2 || !(args[0] instanceof Long) ||
                ((Long)args[0]).longValue()!=receiptBot || !(args[1] instanceof java.util.List)) return;
        for(Object item:(java.util.List<?>)args[1]){
            if(!(item instanceof MessageObject))continue;
            MessageObject m=(MessageObject)item;
            if(m.isOut()||m.messageOwner==null||m.messageOwner.message==null)continue;
            String text=m.messageOwner.message;
            if(!text.endsWith("[upload "+receiptKey+"]"))continue;
            boolean complete=text.startsWith("Reel received");
            boolean partial=text.startsWith("Saved ");
            receiptText.setText(text.substring(0,text.lastIndexOf("[upload ")).trim());
            if(complete||!partial){
                progress.setVisibility(View.GONE);
                actionBar.setTitle(complete?"Reel received":"Check upload");
                getNotificationCenter().removeObserver(receiptObserver,NotificationCenter.didReceiveNewMessages);
                break;
            }
        }
    }
    private void showReceipt(long peer,String key){
        receiptBot=peer;
        receiptKey=key;
        getNotificationCenter().addObserver(receiptObserver,NotificationCenter.didReceiveNewMessages);
        AndroidUtilities.hideKeyboard(caption);
        body.removeAllViews();
        actionBar.setTitle("Uploading reel");
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(dp(144),dp(256));
        lp.gravity=Gravity.CENTER_HORIZONTAL;lp.topMargin=dp(20);
        body.addView(preview,lp);
        preview.setOnClickListener(null);
        progress=new ProgressBar(context,null,android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);add(progress);
        receiptText=label("Video and cover queued. Waiting for a storage receipt…",16,ink);
        add(receiptText);
        add(label("You can leave this screen. Check @"+BOT+" for delivery or retry if Telegram shows a failed upload.",14,muted));
        add(button("Done",v->finishFragment()));
    }
    private void fail(String message){
        sending=false;ready();share.setText("Upload reel");Toast.makeText(context,message,Toast.LENGTH_LONG).show();
    }
    private void send(long peer,String path,Uri uri,String mime,String text){
        SendMessagesHelper.prepareSendingDocument(getAccountInstance(),path,path,uri,text,mime,peer,null,null,null,null,null,false,0,null,SendMessageChatArguments.EMPTY,false);
    }
    @Override public void onFragmentDestroy(){filmGeneration++;generation++;
        if(receiptKey!=null)getNotificationCenter().removeObserver(receiptObserver,NotificationCenter.didReceiveNewMessages);
        super.onFragmentDestroy();}
}
