package local.bookhere.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.IBinder;
import android.os.PowerManager;
import java.lang.ref.WeakReference;

public final class NarrationService extends Service {
    private static final String CHANNEL = "narration";
    private static NarrationService active;
    private static WeakReference<MainActivity> reader = new WeakReference<>(null);
    private PowerManager.WakeLock wakeLock;
    private MediaSession session;
    private PendingIntent open;

    static void attach(MainActivity activity) { reader = new WeakReference<>(activity); }

    static void metadata(String title, String chapter) {
        if (active != null) active.setMetadata(title, chapter);
    }

    static void playback(int state, long position) {
        if (active != null) active.publish(state, position);
    }

    @Override public void onCreate() {
        super.onCreate();
        active = this;
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL, "朗读播放", NotificationManager.IMPORTANCE_LOW));
        wakeLock = getSystemService(PowerManager.class)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BookHere:Narration");
        open = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE);
        session = new MediaSession(this, "BookHereNarration");
        session.setSessionActivity(open);
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { dispatch("play"); }
            @Override public void onPause() { dispatch("pause"); }
            @Override public void onStop() { dispatch("stop"); }
        });
        session.setActive(true);
    }

    private void dispatch(String command) {
        MainActivity activity = reader.get();
        if (activity != null) activity.mediaCommand(command);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) { stopSelf(); return START_NOT_STICKY; }
        setMetadata(intent.getStringExtra("title"), intent.getStringExtra("chapter"));
        publish(PlaybackState.STATE_BUFFERING, PlaybackState.PLAYBACK_POSITION_UNKNOWN);
        return START_NOT_STICKY;
    }

    private void setMetadata(String title, String chapter) {
        session.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title == null ? "此书" : title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, chapter == null ? "" : chapter)
            .build());
    }

    private void publish(int state, long position) {
        boolean paused = state == PlaybackState.STATE_PAUSED;
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP)
            .setState(state, position, state == PlaybackState.STATE_PLAYING ? 1f : 0f)
            .build());
        MediaMetadata metadata = session.getController().getMetadata();
        Notification notice = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(metadata == null ? "此书" : metadata.getString(MediaMetadata.METADATA_KEY_TITLE))
            .setContentText(metadata == null ? "" : metadata.getString(MediaMetadata.METADATA_KEY_ARTIST))
            .setContentIntent(open)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(!paused)
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()))
            .build();
        if (paused) {
            if (wakeLock.isHeld()) wakeLock.release();
            getSystemService(NotificationManager.class).notify(1, notice);
        } else {
            startForeground(1, notice);
            if (!wakeLock.isHeld()) wakeLock.acquire();
        }
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onDestroy() {
        if (active == this) active = null;
        if (wakeLock.isHeld()) wakeLock.release();
        session.release();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
