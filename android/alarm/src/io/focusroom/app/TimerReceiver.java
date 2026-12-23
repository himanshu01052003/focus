package io.focusroom.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONException;

public final class TimerReceiver extends BroadcastReceiver {
    private static final int END = 201;
    private static final int REMINDER = 202;
    private static final String PREFS = "focus_timer";
    private static final String COMPLETION_CHANNEL = "focus_timer_completion";
    private static final int ALARM_LOOP_MS = 1200;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized void configure(Context context, JSONArray update) throws JSONException {
        String id = update.getString(0);
        String mode = update.getString(1);
        long deadline = update.getLong(2);
        long total = update.getLong(3);
        String timing = update.getString(4);
        int minutes = update.getInt(5);
        boolean notifications = update.getBoolean(6);
        Sound sound = new Sound(update.optString(7, "bell"), update.optInt(8, 65), update.optInt(9, 2));
        SharedPreferences values = prefs(context);
        cancel(context, END);
        cancel(context, REMINDER);
        values.edit().putString("id", id).putString("mode", mode).putLong("deadline", deadline)
            .putLong("total", total).putString("timing", timing).putInt("minutes", minutes)
            .putBoolean("enabled", notifications).putString("sound_name", sound.name)
            .putInt("sound_volume", sound.volume).putInt("sound_repeats", sound.repeats).commit();
        if (deadline <= System.currentTimeMillis()) return;
        if (sound.enabled() || notifications) schedule(context, END, deadline, id, deadline, 0);
        if (notifications) scheduleReminder(context, id, deadline, total, timing, minutes);
    }

    private static PendingIntent pending(Context context, int kind, Intent intent, int flags) {
        intent.setClass(context, TimerReceiver.class).setAction(context.getPackageName() + ".TIMER_" + kind);
        return PendingIntent.getBroadcast(context, kind, intent, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void cancel(Context context, int kind) {
        PendingIntent intent = pending(context, kind, new Intent(), PendingIntent.FLAG_NO_CREATE);
        if (intent != null) {
            context.getSystemService(AlarmManager.class).cancel(intent);
            intent.cancel();
        }
    }

    private static PendingIntent openFocus(Context context) {
        Intent open = new Intent().setClassName(context, "io.focusroom.app.FocusActivity")
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void schedule(Context context, int kind, long when, String id, long deadline, int slot) {
        Intent alarm = new Intent().putExtra("kind", kind).putExtra("id", id).putExtra("deadline", deadline).putExtra("slot", slot);
        PendingIntent intent = pending(context, kind, alarm, PendingIntent.FLAG_UPDATE_CURRENT);
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        try {
            if (Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms()) {
                if (kind == END) manager.setAlarmClock(new AlarmManager.AlarmClockInfo(when, openFocus(context)), intent);
                else manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, intent);
                return;
            }
        } catch (SecurityException unavailable) {
            // Exact-alarm access can be revoked between checking and scheduling.
        }
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, intent);
    }

    private static void scheduleReminder(Context context, String id, long deadline, long total, String timing, int minutes) {
        if (timing.equals("off") || minutes < 1) return;
        long spacing = minutes * 60_000L;
        long now = System.currentTimeMillis();
        boolean last = timing.equals("last");
        int slot = last ? 1 : 1 + (int) (Math.max(0L, total - (deadline - now)) / spacing);
        long when = last ? deadline - spacing : deadline - total + slot * spacing;
        if (when > now && when < deadline) schedule(context, REMINDER, when, id, deadline, slot);
    }

    @Override public void onReceive(Context context, Intent intent) {
        synchronized (TimerReceiver.class) {
            SharedPreferences values = prefs(context);
            String id = intent.getStringExtra("id");
            long deadline = intent.getLongExtra("deadline", 0L);
            if (id == null || deadline <= 0 || !id.equals(values.getString("id", "")) ||
                    deadline != values.getLong("deadline", 0L)) return;
            boolean focus = values.getString("mode", "focus").equals("focus");
            boolean notifications = values.getBoolean("enabled", false);
            long now = System.currentTimeMillis();
            if (intent.getIntExtra("kind", 0) == END) {
                if (now < deadline) {
                    schedule(context, END, deadline, id, deadline, 0);
                    return;
                }
                Sound sound = new Sound(values.getString("sound_name", "bell"),
                    values.getInt("sound_volume", 65), values.getInt("sound_repeats", 2));
                String key = id + ":finish";
                if (claim(values, "last_finish_alarm", key) && sound.enabled()) {
                    PendingResult delivery = goAsync();
                    play(context, sound, delivery);
                }
                if (notifications) show(context, focus ? "Focus round complete" : "Break complete",
                    focus ? "Your break is ready." : "Your next focus round is ready.", key, false);
                return;
            }
            if (!notifications || now >= deadline) return;
            int slot = intent.getIntExtra("slot", 1);
            long left = Math.max(1, (deadline - now + 59999) / 60000);
            show(context, focus ? "Focus reminder" : "Break reminder",
                left + (left == 1 ? " minute remaining" : " minutes remaining"), id + ":reminder:" + slot, false);
            if (values.getString("timing", "off").equals("every")) scheduleReminder(context, id, deadline,
                values.getLong("total", 0), "every", values.getInt("minutes", 5));
        }
    }

    static synchronized boolean notifyFromRenderer(Context context, JSONArray args, boolean foreground) {
        String key = args.optString(2);
        if (key.endsWith(":finish")) {
            Sound sound = new Sound(args.optString(3, "bell"), args.optInt(4, 65), args.optInt(5, 2));
            if (claim(prefs(context), "last_finish_alarm", key) && sound.enabled()) play(context, sound, null);
            if (!args.optBoolean(6, true)) return true;
        }
        return show(context, args.optString(0), args.optString(1), key, foreground);
    }

    private static boolean claim(SharedPreferences values, String slot, String key) {
        if (key.isEmpty()) return true;
        if (key.equals(values.getString(slot, ""))) return false;
        values.edit().putString(slot, key).commit();
        return true;
    }

    private static boolean show(Context context, String title, String body, String key, boolean foreground) {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return false;
        boolean reminder = key.contains(":reminder:");
        if (!claim(prefs(context), reminder ? "last_reminder" : "last_finish", key)) return true;
        String channelId = reminder ? (foreground ? "focus_in_app" : "focus_timer_alerts") : COMPLETION_CHANNEL;
        int importance = reminder && !foreground ? NotificationManager.IMPORTANCE_DEFAULT : NotificationManager.IMPORTANCE_LOW;
        String channelName = reminder ? (foreground ? "In-app timer" : "Timer alerts") : "Timer completion";
        NotificationChannel channel = new NotificationChannel(channelId, channelName, importance);
        if (!reminder) channel.setSound(null, null);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(channel);
        manager.notify(reminder ? REMINDER : END, new Notification.Builder(context, channelId)
            .setSmallIcon(0x7f010001).setContentTitle(title).setContentText(body).setAutoCancel(true)
            .setColor(0xff59349b).setContentIntent(openFocus(context)).build());
        return true;
    }

    private static void play(Context context, Sound sound, PendingResult delivery) {
        // Keep the broadcast alive for the short ringtone while the screen is off.
        MediaPlayer player = new MediaPlayer();
        boolean[] released = {false};
        Runnable finish = () -> {
            if (released[0]) return;
            released[0] = true;
            try { player.release(); }
            finally { if (delivery != null) delivery.finish(); }
        };
        MAIN.postDelayed(finish, 8_000);
        try (AssetFileDescriptor asset = context.getAssets().openFd("alarm/" + sound.name + ".wav")) {
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            player.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK);
            player.setDataSource(asset.getFileDescriptor(), asset.getStartOffset(), asset.getLength());
            player.setVolume(sound.volume / 100f, sound.volume / 100f);
            player.setLooping(sound.repeats > 1);
            player.setOnCompletionListener(ignored -> finish.run());
            player.setOnErrorListener((ignored, what, extra) -> { finish.run(); return true; });
            player.setOnPreparedListener(prepared -> {
                if (released[0]) return;
                try {
                    prepared.start();
                    if (sound.repeats > 1) MAIN.postDelayed(finish, sound.repeats * ALARM_LOOP_MS);
                } catch (IllegalStateException failure) { finish.run(); }
            });
            player.prepareAsync();
        } catch (IOException | RuntimeException failure) {
            Log.w("FocusAlarm", "Could not play timer completion sound", failure);
            finish.run();
        }
    }

    private static final class Sound {
        final String name;
        final int volume;
        final int repeats;

        Sound(String name, int volume, int repeats) {
            switch (name) {
                case "bell": case "bird": case "digital": case "kitchen": case "wood": this.name = name; break;
                default: this.name = "none";
            }
            this.volume = Math.max(0, Math.min(100, volume));
            this.repeats = Math.max(1, Math.min(5, repeats));
        }

        boolean enabled() { return !name.equals("none") && volume > 0; }
    }
}
