package org.telegram.ui.Components;

import android.graphics.*;
import android.view.*;
import android.widget.*;
import androidx.recyclerview.widget.RecyclerView;
import org.json.*;
import org.telegram.messenger.AndroidUtilities;
import org.telegram.ui.ActionBar.Theme;
import org.telegram.ui.KiwiReelPlayer;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import static org.telegram.messenger.AndroidUtilities.dp;

final class KiwiReelGrid extends RecyclerListView.SelectionAdapter {
    private static final ExecutorService workers = Executors.newFixedThreadPool(3);
    private final ArrayList<JSONObject> tiles = new ArrayList<>();
    private final long creator;
    private boolean more = true, loading, failed;

    KiwiReelGrid(long creator) {
        this.creator = creator;
        load();
    }

    private static InputStream request(String path) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(path).openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(45000);
        return connection.getInputStream();
    }

    private void load() {
        if (loading || !more) return;
        loading = true;
        failed = false;
        String after = tiles.isEmpty() ? "" : tiles.get(tiles.size()-1).optString("id");
        workers.execute(() -> {
            String url = "https://kiwigram-bot.onrender.com/v1/reels?creator="+creator+"&after="+after;
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(request(url),"UTF-8"))) {
                StringBuilder json = new StringBuilder();
                String line;
                while ((line=reader.readLine())!=null) json.append(line);
                JSONObject page = new JSONObject(json.toString());
                JSONArray entries = page.getJSONArray("items");
                ArrayList<JSONObject> batch = new ArrayList<>();
                for (int i=0;i<entries.length();i++) {
                    JSONObject entry = entries.getJSONObject(i);
                    if (entry.getString("id").matches("[0-9a-f-]{36}")) batch.add(entry);
                }
                AndroidUtilities.runOnUIThread(() -> {
                    tiles.addAll(batch);
                    loading = false;
                    more = !batch.isEmpty() && page.optBoolean("more");
                    notifyDataSetChanged();
                });
            } catch (Exception e) {
                AndroidUtilities.runOnUIThread(() -> {
                    loading = false;
                    failed = true;
                    notifyDataSetChanged();
                });
            }
        });
    }

    @Override public int getItemCount() { return tiles.size() + (tiles.isEmpty() || more ? 1 : 0); }
    @Override public int getItemViewType(int i) { return i < tiles.size() ? 701 : 702; }
    @Override public boolean isEnabled(RecyclerView.ViewHolder holder) { return true; }

    void select(int i, View view) {
        if (i<0) return;
        if (i<tiles.size()) KiwiReelPlayer.open(AndroidUtilities.findActivity(view.getContext()),tiles.get(i).optString("id"));
        else if (failed) { load(); notifyDataSetChanged(); }
    }

    @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup parent,int type) {
        if (type==702) {
            TextView label = new TextView(parent.getContext());
            label.setTextColor(Theme.getColor(Theme.key_windowBackgroundWhiteGrayText));
            label.setGravity(Gravity.CENTER);
            label.setLayoutParams(new RecyclerView.LayoutParams(-1,dp(92)));
            return new RecyclerListView.Holder(label);
        }
        FrameLayout tile = new FrameLayout(parent.getContext()) {
            @Override protected void onMeasure(int w,int h) {
                super.onMeasure(w,MeasureSpec.makeMeasureSpec(MeasureSpec.getSize(w)*4/3,MeasureSpec.EXACTLY));
            }
        };
        tile.setLayoutParams(new RecyclerView.LayoutParams(-1,-2));
        tile.setPadding(1,1,1,1);
        ImageView cover = new ImageView(parent.getContext());
        cover.setBackgroundColor(0xff20232a);
        cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        tile.addView(cover,-1,-1);
        TextView count = new TextView(parent.getContext());
        count.setTextColor(Color.WHITE);
        count.setTextSize(12);
        count.setGravity(Gravity.CENTER_VERTICAL);
        count.setPadding(dp(8),0,0,0);
        count.setBackground(new android.graphics.drawable.GradientDrawable(
            android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,new int[]{0,0xbb000000}));
        tile.addView(count,new FrameLayout.LayoutParams(-1,dp(38),Gravity.BOTTOM));
        return new RecyclerListView.Holder(tile);
    }

    @Override public void onBindViewHolder(RecyclerView.ViewHolder holder,int i) {
        if (i>=tiles.size()) {
            ((TextView)holder.itemView).setText(failed ? "Tap to retry" : more ? "Loading reels..." : "No public reels yet");
            if (!failed && more) load();
            return;
        }
        JSONObject tile = tiles.get(i);
        String key = tile.optString("id");
        FrameLayout frame = (FrameLayout)holder.itemView;
        ImageView image = (ImageView)frame.getChildAt(0);
        ((TextView)frame.getChildAt(1)).setText("\u25b6  "+tile.optLong("views"));
        image.setImageDrawable(null);
        image.setTag(key);
        image.setContentDescription(tile.optString("caption"));
        workers.execute(() -> {
            try (InputStream input = request("https://reels.kiwiapi.net/media?cover=1&video="+key)) {
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = 2;
                Bitmap cover = BitmapFactory.decodeStream(input,null,opts);
                image.post(() -> { if (key.equals(image.getTag())) image.setImageBitmap(cover); });
            } catch (IOException ignored) {}
        });
    }
}