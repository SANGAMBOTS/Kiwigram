package org.telegram.ui;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;
import org.telegram.messenger.AndroidUtilities;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.NumberFormat;
import java.util.Locale;

import static org.telegram.messenger.AndroidUtilities.dp;

final class CreatorStudioDialog extends Dialog {
    private static final int GOLD = 0xffd3b47e, MUTED = 0xffe1d5c4;
    private final LinearLayout panel;
    private final NumberFormat numbers = NumberFormat.getIntegerInstance(Locale.getDefault());

    private static GradientDrawable glass(int start, int end, int radius) {
        GradientDrawable shape = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[]{start,end});
        shape.setCornerRadius(dp(radius));
        shape.setStroke(dp(1),0x51ffffff);
        return shape;
    }

    private static LinearLayout column(Context context) {
        LinearLayout box = new LinearLayout(context);
        box.setOrientation(LinearLayout.VERTICAL);
        return box;
    }

    private static TextView label(LinearLayout parent, String text, int size, int color, boolean bold) {
        TextView v = new TextView(parent.getContext());
        v.setText(text);
        v.setTextSize(size);
        v.setTextColor(color);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setPadding(0,dp(3),0,dp(3));
        parent.addView(v);
        return v;
    }

    static View card(Context context) {
        FrameLayout root = new FrameLayout(context);
        root.setPadding(dp(14),dp(8),dp(14),dp(12));
        LinearLayout content = column(context);
        content.setBackground(glass(0xf355442c,0xf523211e,22));
        content.setPadding(dp(18),dp(12),dp(50),dp(12));
        label(content,"REELS   /   PRIVATE",11,GOLD,true);
        label(content,"Creator Dashboard",19,Color.WHITE,true);
        label(content,"Views, watch time and top reels",13,MUTED,false);
        root.addView(content,new FrameLayout.LayoutParams(-1,-2));
        TextView arrow = new TextView(context);
        arrow.setText("↗");
        arrow.setTextColor(Color.WHITE);
        arrow.setTextSize(21);
        arrow.setGravity(Gravity.CENTER);
        arrow.setBackground(glass(0x44ffffff,0x0affffff,19));
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(dp(38),dp(38),Gravity.RIGHT|Gravity.CENTER_VERTICAL);
        lp.rightMargin=dp(12);
        root.addView(arrow,lp);
        return root;
    }

    CreatorStudioDialog(Activity activity) {
        super(activity);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window window=getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.setDimAmount(.65f);
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        ScrollView scroll=new ScrollView(activity);
        scroll.setBackground(glass(0xf3473927,0xf81b1916,26));
        panel=column(activity);
        panel.setPadding(dp(18),dp(16),dp(18),dp(20));
        scroll.addView(panel);
        setContentView(scroll);
        setOnShowListener(d -> window.setLayout(Math.min(dp(490),activity.getResources().getDisplayMetrics().widthPixels-dp(24)),-2));
        heading();
        TextView hint=label(panel,"Send /studio to @REELS_Rbot in a private chat. Paste the one-time code within 5 minutes.",15,MUTED,false);
        EditText code=new EditText(activity);
        code.setSingleLine(true);
        code.setSaveEnabled(false);
        code.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
        code.setHint("One-time code");
        code.setHintTextColor(MUTED);
        code.setTextColor(Color.WHITE);
        code.setBackground(glass(0x29ffffff,0x0affffff,16));
        code.setPadding(dp(14),dp(14),dp(14),dp(14));
        code.setFilters(new InputFilter[]{new InputFilter.LengthFilter(24)});
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);
        lp.setMargins(0,dp(16),0,dp(12));
        panel.addView(code,lp);
        TextView open=label(panel,"View my insights",16,0xff251b10,true);
        open.setMinHeight(dp(50));
        open.setGravity(Gravity.CENTER);
        open.setBackground(glass(GOLD,0xffedd2a1,18));
        open.setOnClickListener(v -> {
            String value=code.getText().toString().trim();
            if(!value.matches("[a-fA-F0-9]{24}")){code.setError("Paste the 24-character code");return;}
            code.setText("");
            AndroidUtilities.hideKeyboard(code);
            open.setEnabled(false);
            open.setText("Loading…");
            new Thread(() -> load(value.toLowerCase(Locale.ROOT),open,hint),"CreatorStudio").start();
        });
    }

    private void heading() {
        LinearLayout top=new LinearLayout(getContext());
        panel.addView(top);
        TextView title=label(top,"Creator Dashboard",21,Color.WHITE,true);
        title.setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));
        TextView close=label(top,"×",22,Color.WHITE,false);
        close.setLayoutParams(new LinearLayout.LayoutParams(dp(44),dp(44)));
        close.setGravity(Gravity.CENTER);
        close.setContentDescription("Close");
        close.setOnClickListener(v -> dismiss());
    }

    private void load(String value,TextView open,TextView hint) {
        HttpURLConnection connection=null;
        try {
            connection=(HttpURLConnection)new URL("https://reels.kiwiapi.net/studio").openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(15000);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type","application/json");
            connection.setDoOutput(true);
            try(OutputStream out=connection.getOutputStream()){
                out.write(new JSONObject().put("code",value).toString().getBytes(StandardCharsets.UTF_8));
            }
            int status=connection.getResponseCode();
            if(status==200){
                StringBuilder data=new StringBuilder();
                try(BufferedReader in=new BufferedReader(new InputStreamReader(connection.getInputStream(),StandardCharsets.UTF_8))){
                    String line;
                    while((line=in.readLine())!=null)data.append(line);
                }
                JSONArray rows=new JSONArray(data.toString());
                AndroidUtilities.runOnUIThread(() -> {if(isShowing()) render(rows);});
                return;
            }
            fail(open,hint,status==401?"Code expired or already used. Request /studio again.":"Studio unavailable. Try again shortly.");
        } catch(Exception ignored){
            fail(open,hint,"Connection interrupted. Try again with a fresh /studio code.");
        } finally {if(connection!=null)connection.disconnect();}
    }

    private void fail(TextView open,TextView hint,String message){
        AndroidUtilities.runOnUIThread(() -> {
            if(!isShowing())return;
            hint.setText(message);
            open.setEnabled(true);
            open.setText("Try again");
        });
    }

    private String percent(long finished,long total){
        return total==0?"—":Math.round(100.0*finished/total)+"%";
    }

    private void metric(LinearLayout row,String name,String value){
        LinearLayout tile=column(getContext());
        tile.setBackground(glass(0x30ffffff,0x0fffffff,18));
        tile.setPadding(dp(11),dp(9),dp(11),dp(9));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-1,1);
        lp.setMargins(dp(3),dp(4),dp(3),dp(4));
        row.addView(tile,lp);
        label(tile,name,12,MUTED,false);
        label(tile,value,19,GOLD,true);
    }

    private void render(JSONArray rows){
        panel.removeAllViews();
        heading();
        if(rows.length()==0){label(panel,"No published reels yet.",15,MUTED,false);return;}
        long views=0,week=0,month=0,seconds=0,finished=0;
        java.util.ArrayList<JSONObject> items=new java.util.ArrayList<>();
        for(int i=0;i<rows.length();i++){
            JSONObject x=rows.optJSONObject(i);
            if(x==null)continue;
            items.add(x);
            views+=x.optLong("Views");week+=x.optLong("Week");month+=x.optLong("Month");
            seconds+=x.optLong("Seconds");finished+=x.optLong("Finished");
        }
        String[] names={"Published","Lifetime views","7-day views","30-day views","30-day watch","30-day finish"};
        String[] values={numbers.format(items.size()),numbers.format(views),numbers.format(week),numbers.format(month),seconds/60+"m "+seconds%60+"s",percent(finished,month)};
        for(int i=0;i<6;i+=2){
            LinearLayout row=new LinearLayout(getContext());
            panel.addView(row);
            metric(row,names[i],values[i]);metric(row,names[i+1],values[i+1]);
        }
        label(panel,"Top reels",18,Color.WHITE,true);
        label(panel,"Ranked by lifetime views. Finish rate counts views reaching 95%.",13,MUTED,false);
        java.util.Collections.sort(items,(a,b)->Long.compare(b.optLong("Views"),a.optLong("Views")));
        for(JSONObject x:items){
            LinearLayout tile=column(getContext());
            tile.setBackground(glass(0x22ffffff,0x0affffff,18));
            tile.setPadding(dp(12),dp(10),dp(12),dp(10));
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);
            lp.topMargin=dp(9);
            panel.addView(tile,lp);
            label(tile,x.optString("Date")+(x.optBoolean("Anonymous")?"  ·  Anonymous":""),12,MUTED,false);
            String caption=x.optString("Caption").trim();
            label(tile,caption.isEmpty()?"Untitled reel":caption,16,Color.WHITE,true).setMaxLines(3);
            label(tile,numbers.format(x.optLong("Views"))+" views  ·  "+x.optLong("Week")+" in 7 days",14,GOLD,true);
            label(tile,"30 days  ·  "+x.optLong("Month")+" views  ·  "+percent(x.optLong("Finished"),x.optLong("Month"))+" finished  ·  "+x.optLong("Skipped")+" skips",13,MUTED,false);
        }
    }
}
