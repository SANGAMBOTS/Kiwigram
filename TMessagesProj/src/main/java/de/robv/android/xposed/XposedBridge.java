package de.robv.android.xposed;

import java.lang.reflect.Member;
import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Local listener registry for KiwiGram profile views. No runtime method modification.
 * Only explicit call sites compiled into the app can dispatch a callback.
 */
public final class XposedBridge {
    private static final ConcurrentHashMap<String, XC_MethodHook[]> callbacks = new ConcurrentHashMap<>();
    public static volatile boolean active;

    public static synchronized XC_MethodHook.Unhook hookMethod(Member member, XC_MethodHook callback) {
        Method m = (Method) member;
        if (!m.getDeclaringClass().getName().startsWith("org.telegram.ui.")) {
            throw new IllegalArgumentException("Not a KiwiGram UI component");
        }
        StringBuilder key = new StringBuilder(m.getDeclaringClass().getName().substring(16))
                .append('.').append(m.getName());
        for (Class<?> type : m.getParameterTypes()) key.append(':').append(type.getSimpleName());
        String id = key.toString();
        XC_MethodHook[] old = callbacks.get(id);
        XC_MethodHook[] next = old == null ? new XC_MethodHook[1] : Arrays.copyOf(old, old.length + 1);
        next[next.length - 1] = callback;
        callbacks.put(id, next);
        return callback.new Unhook(id);
    }

    static synchronized void remove(String id, XC_MethodHook listener) {
        XC_MethodHook[] old = callbacks.get(id);
        if (old == null) return;
        if (old.length == 1 && old[0] == listener) {
            callbacks.remove(id);
        } else {
            java.util.ArrayList<XC_MethodHook> remaining = new java.util.ArrayList<>(Arrays.asList(old));
            remaining.remove(listener);
            callbacks.put(id, remaining.toArray(new XC_MethodHook[0]));
        }
    }

    public static boolean listens(String key) { return active && callbacks.containsKey(key); }

    public static XC_MethodHook.MethodHookParam before(String key, Object view, Object... args) {
        XC_MethodHook[] listeners = callbacks.get(key);
        return new XC_MethodHook.MethodHookParam(listeners == null ? new XC_MethodHook[0] : listeners, view, args);
    }
}
