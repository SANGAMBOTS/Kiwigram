package org.telegram.ui;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.LinearInterpolator;

import org.telegram.ui.Cells.ChatMessageCell;

import java.util.ArrayList;

final class HistoryCollapseView extends View {
    private final ArrayList<Bitmap> images = new ArrayList<>();
    private final ArrayList<android.graphics.RectF> frames = new ArrayList<>();
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final float r;
    private final RadialGradient glow;
    private float time;

    private HistoryCollapseView(ViewGroup list) {
        super(list.getContext());
        layout(0, 0, list.getWidth(), list.getHeight());
        r = Math.min(46 * getResources().getDisplayMetrics().density, getHeight() / 9f);
        glow = new RadialGradient(0, 0, r * 2.5f,
                new int[]{0xfffffada, 0xffffdda2, 0x99ff7526, 0x44692dbc, 0x00692dbc},
                new float[]{0, .4f, .44f, .7f, 1}, Shader.TileMode.CLAMP);
        int budget = 1500000;
        for (int i = 0; i < list.getChildCount() && budget > 0; i++) {
            View child = list.getChildAt(i);
            if (!(child instanceof ChatMessageCell) || !child.isShown()) continue;
            ChatMessageCell cell = (ChatMessageCell) child;
            if (cell.getMessageObject() == null || cell.getMessageObject().messageOwner == null
                    || cell.getMessageObject().messageOwner.noforwards || cell.getMessageObject().isSecretMedia()) continue;
            int left = Math.max(0, cell.getBoundsLeft());
            int right = Math.min(child.getWidth(), cell.getBoundsRight());
            int top = Math.max(0, -(int) child.getY());
            int bottom = Math.min(child.getHeight(), getHeight() - (int) child.getY());
            if (bottom <= top || right <= left) continue;
            int w = Math.max(1, (int) ((right - left) * .6f));
            int h = Math.max(1, (int) ((bottom - top) * .6f));
            if (w * h > budget) continue;
            budget -= w * h;
            Bitmap image = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas snapshot = new Canvas(image);
            snapshot.scale(w / (float) (right - left), h / (float) (bottom - top));
            snapshot.translate(-left, -top);
            try {
                child.draw(snapshot);
            } catch (RuntimeException unsupportedMedia) {
                continue;
            }
            images.add(image);
            frames.add(new android.graphics.RectF(child.getX() + left, child.getY() + top,
                    child.getX() + right, child.getY() + bottom));
        }
    }

    static void play(ViewGroup list) {
        if (list == null || !list.isShown() || list.getHeight() <= 0 || list.getWidth() <= 0
                || (Build.VERSION.SDK_INT >= 26 && !ValueAnimator.areAnimatorsEnabled())) return;
        HistoryCollapseView effect;
        try {
            effect = new HistoryCollapseView(list);
        } catch (RuntimeException | OutOfMemoryError unavailable) {
            return;
        }
        if (effect.images.isEmpty()) return;
        ValueAnimator clock = ValueAnimator.ofFloat(0, 1);
        clock.setDuration(1350);
        clock.setInterpolator(new LinearInterpolator());
        clock.addUpdateListener(a -> {
            effect.time = a.getAnimatedFraction();
            if (!list.isShown()) a.cancel();
            else effect.invalidate();
        });
        clock.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) {
                list.getOverlay().remove(effect);
                effect.images.clear();
            }
        });
        list.getOverlay().add(effect);
        clock.start();
    }

    private static float clamp(float value) {
        return Math.max(0, Math.min(1, value));
    }

    @Override protected void onDraw(Canvas canvas) {
        float cx = getWidth() / 2f;
        float cy = r * 1.85f;
        float fade = clamp((1 - time) * 7);
        canvas.drawColor(Color.argb((int) (195 * fade * clamp(time * 8)), 9, 6, 17));
        for (int i = 0; i < images.size(); i++) {
            Bitmap image = images.get(i);
            android.graphics.RectF frame = frames.get(i);
            float x = frame.centerX(), y = frame.centerY();
            float t = clamp((time * 1350 - 130 - 300 * y / getHeight()) / 690);
            if (t >= 1) continue;
            float f = t * t;
            float bend = (x > cx ? -1 : 1) * r * 2;
            canvas.save();
            canvas.translate(x + (cx - x) * f + bend * 4 * f * (1 - f), y + (cy - y) * f);
            canvas.rotate(Math.signum(bend) * 38 * f);
            canvas.scale((1 - f) * frame.width() / image.getWidth(),
                    (1 - f * f * f) * frame.height() / image.getHeight());
            canvas.drawBitmap(image, -image.getWidth() / 2f, -image.getHeight() / 2f, paint);
            canvas.restore();
        }
        float open = clamp(time * 5) * fade;
        canvas.save();
        canvas.translate(cx, cy * open);
        canvas.scale(.65f + open * .35f, .1f + open * .9f);
        paint.setShader(glow);
        canvas.drawCircle(0, 0, r * 2.5f, paint);
        paint.setShader(null);
        paint.setColor(Color.BLACK);
        canvas.drawCircle(0, 0, r * .97f, paint);
        canvas.rotate(-24 + 39 * time);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(r * .055f);
        paint.setColor(0xffffd99b);
        canvas.drawArc(-r * 2.2f, -r * .34f, r * 2.2f, r * .34f, 0, 180, false, paint);
        paint.setStyle(Paint.Style.FILL);
        canvas.restore();
    }
}
