package app.omnitext;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// The page tells what is playing; the service keeps it alive and shows it on the lock screen.
// Buttons pressed there come back as "action" events.
@CapacitorPlugin(name = "MediaPlayback")
public class MediaPlaybackPlugin extends Plugin {

    @Override
    public void load() {
        MediaPlaybackService.listener = (action, positionMs) -> {
            JSObject o = new JSObject();
            o.put("action", action);
            if (positionMs >= 0) o.put("position", positionMs / 1000.0);
            notifyListeners("action", o);
        };
    }

    @PluginMethod
    public void update(PluginCall call) {
        MediaPlaybackService.State s = new MediaPlaybackService.State();
        s.title = call.getString("title", "");
        s.artist = call.getString("artist", "");
        s.playing = call.getBoolean("playing", false);
        s.hasNext = call.getBoolean("hasNext", false);
        s.hasPrevious = call.getBoolean("hasPrevious", false);
        s.positionMs = Math.round(call.getDouble("position", 0.0) * 1000);
        s.durationMs = Math.round(call.getDouble("duration", 0.0) * 1000);
        s.rate = call.getDouble("rate", 1.0).floatValue();
        getActivity().runOnUiThread(() -> MediaPlaybackService.update(getContext().getApplicationContext(), s));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> MediaPlaybackService.stop(getContext().getApplicationContext()));
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        MediaPlaybackService.listener = null;
        MediaPlaybackService.stop(getContext().getApplicationContext());
    }
}
