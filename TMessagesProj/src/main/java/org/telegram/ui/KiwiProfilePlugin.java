package org.telegram.ui;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Base64;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;
import org.telegram.messenger.ApplicationLoader;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.zip.InflaterInputStream;

import dalvik.system.InMemoryDexClassLoader;
import de.robv.android.xposed.XposedBridge;

/** Native host for @nufxa's iOS Profile V2 7.15.3. Only reads the bundled APK asset. */
public final class KiwiProfilePlugin {
    private static final String SHA256 = "3e43c1b7ba914c7f71c1b14e47bfbf000cb21482c444a74520a5fa19d587395a";
    private static final String TAG = "KiwiProfile";
    private static boolean attempted;
    private static Method command;
    private static SharedPreferences prefs;
    private static final Map<String, JSONObject> options = new LinkedHashMap<>();

    private static Orbit orbit;
    private static float orbitRate;

    // Only access the state of the bundled, hash-checked Profile V2 7.15.3 renderer.
    private static final class Orbit {
        private final Map<?, ?> states;
        private final Field bubbles, grabbed, angle;

        private static Field field(Class<?> type, String name) throws ReflectiveOperationException {
            Field field = type.getDeclaredField(name);
            field.setAccessible(true);
            return field;
        }

        Orbit(ClassLoader loader) throws ReflectiveOperationException {
            String name = "com.profilev2.ProfileGiftsBubbleRenderer";
            states = (Map<?, ?>) field(loader.loadClass(name), "ORBIT_STATES").get(null);
            Class<?> state = loader.loadClass(name + "$OrbitState");
            bubbles = field(state, "bubblesById");
            grabbed = field(state, "grabbedGiftId");
            angle = field(loader.loadClass(name + "$BubblePhysics"), "angle");
        }

        void advance(android.view.View view, float delta) throws IllegalAccessException {
            Object state = states.get(view);
            if (state == null) return;
            android.util.LongSparseArray<?> items = (android.util.LongSparseArray<?>) bubbles.get(state);
            long held = grabbed.getLong(state);
            boolean orbiting = false;
            for (int i = 0; i < items.size(); i++) {
                if (held != 0 && items.keyAt(i) == held) continue;
                Object bubble = items.valueAt(i);
                if (bubble == null) continue;
                angle.setFloat(bubble, angle.getFloat(bubble) + delta);
                orbiting = true;
            }
            if (orbiting) view.postInvalidateOnAnimation();
        }
    }

    public static void advanceOrbit(android.view.View view, long elapsedMs) {
        if (orbit == null || orbitRate == 0 || !view.isShown()) return;
        if (Build.VERSION.SDK_INT >= 26 && !android.animation.ValueAnimator.areAnimatorsEnabled()) return;
        try {
            orbit.advance(view, Math.min(50L, Math.max(0L, elapsedMs)) * orbitRate);
        } catch (IllegalAccessException | RuntimeException error) {
            orbit = null;
            Log.w(TAG, "Leaving motion to the plugin", error);
        }
    }

    private static byte[] read(InputStream source) throws Exception {
        try (InputStream input = source; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int n;
            while ((n = input.read(buffer)) != -1) out.write(buffer, 0, n);
            return out.toByteArray();
        }
    }

    private static long viewer = -1;
    private static volatile int shine;
    private static volatile boolean cards;

    public static int cardShine() { return cards ? shine : 0; }
    public static int rim(int color) {
        if (shine == 0 || (color >>> 24) == 0) return color;
        return (Math.min(255, (color >>> 24) + shine) << 24) | 0xffffff;
    }

    static synchronized void init() {
        if (ApplicationLoader.applicationContext == null || Build.VERSION.SDK_INT < 26) return;
        long id = org.telegram.messenger.UserConfig.getInstance(org.telegram.messenger.UserConfig.selectedAccount).getClientUserId();
        if (attempted && viewer == id) return;
        viewer = id;
        prefs = ApplicationLoader.applicationContext.getSharedPreferences("kiwi_profile_v2_" + id, Context.MODE_PRIVATE);
        if (attempted) {
            if (XposedBridge.active) {
                try { configure(); } catch (Exception e) { Log.e(TAG, "Profile switch failed", e); }
            }
            return;
        }
        attempted = true;
        try {
            Context app = ApplicationLoader.applicationContext;
            JSONArray settings = new JSONArray(new String(read(app.getAssets().open("kiwi/profile-settings.json")), "UTF-8"));
            for (int i = 0; i < settings.length(); i++) {
                JSONObject item = settings.getJSONObject(i);
                options.put(item.getString("key"), item);
            }
            byte[] source = read(app.getAssets().open("kiwi/ios_profile_v2.plugin"));
            StringBuilder digest = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(source)) {
                digest.append(Integer.toHexString(256 + (b & 255)).substring(1));
            }
            if (!SHA256.contentEquals(digest)) throw new SecurityException("Profile asset mismatch");
            String plugin = new String(source, "UTF-8");
            String marker = "_DEX_DATA = \"\"\"";
            int start = plugin.indexOf(marker) + marker.length();
            byte[] packed = Base64.decode(plugin.substring(start, plugin.indexOf("\"\"\"", start)), Base64.DEFAULT);
            byte[] engine = read(new InflaterInputStream(new ByteArrayInputStream(packed)));
            ClassLoader loader = new InMemoryDexClassLoader(ByteBuffer.wrap(engine), app.getClassLoader());
            Class<?> bridge = loader.loadClass("com.profilev2.Bridge");
            bridge.getMethod("init", Context.class, String.class).invoke(null, app, "");
            command = bridge.getMethod("cmd", String.class);
            if (!"7.15.3".equals(command.invoke(null, "version"))) throw new IllegalStateException("Unexpected version");
            configure();
            int listeners = Integer.parseInt(String.valueOf(command.invoke(null, "engine:start")));
            if (listeners <= 0) throw new IllegalStateException("No profile callbacks");
            try {
                orbit = new Orbit(loader);
            } catch (ReflectiveOperationException | RuntimeException error) {
                Log.w(TAG, "Orbit state unavailable", error);
            }
            XposedBridge.active = true;
            Log.i(TAG, "Profile V2 ready, callbacks: " + listeners);
        } catch (Throwable error) {
            XposedBridge.active = false;
            Log.e(TAG, "Using normal profile", error);
        }
    }

    private static int value(String key) {
        return prefs.getInt(key, options.get(key).optInt("default"));
    }

    private static void configure() throws Exception {
        orbitRate = (float) (2 * Math.PI / 32000) * value("enabled") * value("gift_bubbles")
                * new float[]{0.5f, 1f, 1.6f, 2.2f}[value("orb_spd")];
        cards = value("glass_cards") != 0;
        shine = value("enabled") * value("liquid_glass") * (value("rim_style") == 2 ? 0 :
                (value("rim_style") == 1 ? 24 : 0) + new int[]{36, 18, 56}[value("glass_str")]);
        StringBuilder config = new StringBuilder("cfg:media_tabs=").append(value("classic_style"));
        for (String key : options.keySet()) {
            int v = key.equals("av_pulse") ? 0 : value(key);
            if (key.equals("bubble_drag") || key.equals("gift_patterns")) v *= value("gift_bubbles");
            if (key.equals("nav_pills") || key.equals("gpu_glass")) v *= value("liquid_glass");
            if (key.equals("sys_music")) v *= value("music_dance");
            config.append(';').append(key).append('=').append(v);
        }
        command.invoke(null, config.toString());
    }

    static void settings(Activity activity) {
        if (activity == null || activity.isFinishing()) return;
        init();
        AlertDialog.Builder dialog = new AlertDialog.Builder(activity).setTitle("iOS Profile V2  -  @nufxa");
        if (!XposedBridge.active) {
            dialog.setMessage(Build.VERSION.SDK_INT < 26 ? "Requires Android 8 or later." : "Profile engine unavailable.")
                    .setPositiveButton(android.R.string.ok, null).show();
            return;
        }
        java.util.List<String> keys = new java.util.ArrayList<>(options.keySet());
        keys.remove("av_pulse");
        java.util.Collections.rotate(keys, keys.size() - keys.indexOf("enabled"));
        String[] labels = new String[keys.size()];
        for (int i = 0; i < keys.size(); i++) {
            String key = keys.get(i);
            JSONObject item = options.get(key);
            JSONArray values = item.optJSONArray("choices");
            labels[i] = item.optString("title") + "  -  " + (values.length() == 0
                    ? (value(key) == 1 ? "On" : "Off") : values.optString(value(key)));
        }
        dialog.setItems(labels, (d, index) -> {
            String key = keys.get(index);
            JSONObject item = options.get(key);
            JSONArray values = item.optJSONArray("choices");
            if (values.length() == 0) {
                change(activity, key, 1 - value(key), index);
                return;
            }
            String[] items = new String[values.length()];
            for (int i = 0; i < items.length; i++) items[i] = values.optString(i);
            new AlertDialog.Builder(activity).setTitle(item.optString("title"))
                    .setSingleChoiceItems(items, value(key), (picker, position) -> {
                        picker.dismiss();
                        change(activity, key, position, index);
                    }).show();
        }).setPositiveButton(android.R.string.ok, null).show().getListView().setSelection(selection);
    }

    private static int selection;
    private static void change(Activity activity, String key, int value, int index) {
        prefs.edit().putInt(key, value).apply();
        try {
            configure();
        } catch (Exception error) {
            Log.e(TAG, "Settings update failed", error);
        }
        selection = index;
        settings(activity);
    }
}
