package app.omnitext;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

// Keeps music playing with the screen off. The WebView plays the sound; without a foreground
// service Android freezes the app soon after it leaves the screen. Also the lock screen and
// headset controls, which are handed back to the page as events.
public class MediaPlaybackService extends Service {

    interface Listener {
        void onAction(String action, long positionMs);
    }

    /** What the page last said is playing. */
    static class State {
        String title = "";
        String artist = "";
        boolean playing;
        boolean hasNext;
        boolean hasPrevious;
        long positionMs;
        long durationMs;
        float rate = 1f;
    }

    static volatile State state = new State();
    static volatile Listener listener;
    private static MediaPlaybackService running;

    private static final String CHANNEL = "playback";
    private static final int NOTIFICATION = 1001;
    private static final String ACTION = "app.omnitext.MEDIA_";
    // Paused and forgotten: give the notification and the memory back.
    private static final long IDLE_MS = 10 * 60 * 1000;

    private MediaSession session;
    private PowerManager.WakeLock wakeLock;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable idle = this::finish;
    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            send("pause", -1);
        }
    };

    /** Main thread only. */
    static void update(Context context, State next) {
        state = next;
        if (running != null) {
            running.apply();
            return;
        }
        if (!next.playing) return; // nothing to keep alive yet
        Intent intent = new Intent(context, MediaPlaybackService.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
            else context.startService(intent);
        } catch (RuntimeException e) {
            // Android refuses a start from the background: the sound goes on as long as it lets it.
        }
    }

    static void stop(Context context) {
        state = new State();
        if (running != null) running.finish();
        else context.stopService(new Intent(context, MediaPlaybackService.class));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, getString(R.string.app_name), NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        session = new MediaSession(this, "Omnitext");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { send("play", -1); }
            @Override public void onPause() { send("pause", -1); }
            @Override public void onSkipToNext() { send("next", -1); }
            @Override public void onSkipToPrevious() { send("previous", -1); }
            @Override public void onSeekTo(long pos) { send("seek", pos); }
            @Override public void onStop() { send("pause", -1); }
        });
        session.setActive(true);
        PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "omnitext:playback");
        wakeLock.setReferenceCounted(false);
        // A system broadcast, so it needs no export flag.
        registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        Notification n = apply();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTIFICATION, n);
        if (action != null && action.startsWith(ACTION)) send(action.substring(ACTION.length()), -1);
        return START_NOT_STICKY; // without the page there is nothing to play
    }

    private Notification apply() {
        State s = state;
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP;
        if (s.durationMs > 0) actions |= PlaybackState.ACTION_SEEK_TO;
        if (s.hasNext) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
        if (s.hasPrevious) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(actions)
            .setState(s.playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, s.positionMs, s.playing ? s.rate : 0f)
            .build());
        MediaMetadata.Builder meta = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, s.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, s.artist);
        if (s.durationMs > 0) meta.putLong(MediaMetadata.METADATA_KEY_DURATION, s.durationMs);
        session.setMetadata(meta.build());

        handler.removeCallbacks(idle);
        if (s.playing) {
            if (!wakeLock.isHeld()) wakeLock.acquire(12 * 60 * 60 * 1000L);
        } else {
            if (wakeLock.isHeld()) wakeLock.release();
            handler.postDelayed(idle, IDLE_MS);
        }
        Notification n = notification(s);
        getSystemService(NotificationManager.class).notify(NOTIFICATION, n);
        return n;
    }

    private Notification notification(State s) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        b.setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(s.title)
            .setContentText(s.artist)
            .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(false)
            .setOnlyAlertOnce(true)
            .setOngoing(s.playing);
        int count = 0;
        int main = 0;
        if (s.hasPrevious) {
            b.addAction(action(android.R.drawable.ic_media_previous, "previous"));
            count++;
        }
        main = count++;
        b.addAction(s.playing ? action(android.R.drawable.ic_media_pause, "pause") : action(android.R.drawable.ic_media_play, "play"));
        if (s.hasNext) {
            b.addAction(action(android.R.drawable.ic_media_next, "next"));
            count++;
        }
        Notification.MediaStyle style = new Notification.MediaStyle().setMediaSession(session.getSessionToken());
        if (count == 3) style.setShowActionsInCompactView(0, 1, 2);
        else style.setShowActionsInCompactView(main);
        return b.setStyle(style).build();
    }

    private Notification.Action action(int icon, String name) {
        Intent i = new Intent(this, MediaPlaybackService.class).setAction(ACTION + name);
        PendingIntent p = PendingIntent.getService(this, name.hashCode(), i, PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this, icon), name, p).build();
    }

    private void send(String action, long position) {
        Listener l = listener;
        if (l != null) l.onAction(action, position);
    }

    private void finish() {
        handler.removeCallbacks(idle);
        stopForeground(true);
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        finish(); // swiped away: the page goes with it
    }

    @Override
    public void onDestroy() {
        running = null;
        handler.removeCallbacks(idle);
        unregisterReceiver(unplugged);
        if (wakeLock.isHeld()) wakeLock.release();
        session.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
