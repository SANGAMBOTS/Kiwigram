package de.robv.android.xposed;

import android.util.Log;

/** API shape required by the bundled Profile V2 view callbacks. */
public abstract class XC_MethodHook {
    public static final class MethodHookParam {
        public Object thisObject;
        public Object[] args;
        private final XC_MethodHook[] listeners;
        private Object result;
        private boolean handled;
        private int entered;

        MethodHookParam(XC_MethodHook[] listeners, Object view, Object[] args) {
            this.listeners = listeners;
            this.thisObject = view;
            this.args = args;
            while (!handled && entered < listeners.length) {
                try {
                    listeners[entered++].beforeHookedMethod(this);
                } catch (Throwable e) {
                    handled = false;
                    Log.w("KiwiProfile", "Skipping incompatible view callback", e);
                }
            }
        }

        public boolean handled() { return handled; }
        public Object getResult() { return result; }
        public void setResult(Object value) {
            result = value;
            handled = true;
        }

        public Object finish(Object original) {
            if (!handled) result = original;
            while (entered > 0) {
                try {
                    listeners[--entered].afterHookedMethod(this);
                } catch (Throwable e) {
                    Log.w("KiwiProfile", "Skipping incompatible view callback", e);
                }
            }
            return result;
        }
    }

    public final class Unhook {
        private final String id;
        Unhook(String id) { this.id = id; }
        public void unhook() { XposedBridge.remove(id, XC_MethodHook.this); }
    }

    protected void beforeHookedMethod(MethodHookParam p) throws Throwable {}
    protected void afterHookedMethod(MethodHookParam p) throws Throwable {}
}
