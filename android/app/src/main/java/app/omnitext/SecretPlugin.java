package app.omnitext;

import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.view.WindowManager;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Care for secrets on screen and on the clipboard.
@CapacitorPlugin(name = "Secret")
public class SecretPlugin extends Plugin {
    private static final String LABEL = "omnitext-secret";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean clearOnResume = false;

    /** No screenshots, and no picture of the app in the list of recent apps. */
    @PluginMethod
    public void setSecure(PluginCall call) {
        boolean on = call.getBoolean("value", false);
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            call.resolve();
        });
    }

    /** Copies without a preview of the content, and clears it later if it is still there. */
    @PluginMethod
    public void copy(PluginCall call) {
        ClipData clip = ClipData.newPlainText(LABEL, call.getString("text", ""));
        PersistableBundle extras = new PersistableBundle();
        extras.putBoolean(Build.VERSION.SDK_INT >= 33 ? ClipDescription.EXTRA_IS_SENSITIVE : "android.content.extra.IS_SENSITIVE", true);
        clip.getDescription().setExtras(extras);
        clipboard().setPrimaryClip(clip);
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(this::clear, call.getInt("seconds", 30) * 1000L);
        call.resolve();
    }

    private ClipboardManager clipboard() {
        return (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
    }

    /** Only the app in front may look at the clipboard: from behind, it waits until it is back. */
    private void clear() {
        ClipDescription d = clipboard().getPrimaryClipDescription();
        if (d == null) {
            clearOnResume = true;
            return;
        }
        clearOnResume = false;
        if (LABEL.contentEquals(d.getLabel() == null ? "" : d.getLabel())) {
            if (Build.VERSION.SDK_INT >= 28) clipboard().clearPrimaryClip();
            else clipboard().setPrimaryClip(ClipData.newPlainText("", ""));
        }
    }

    @Override
    protected void handleOnResume() {
        // The clipboard opens to an app a moment after it comes to the front.
        if (clearOnResume) handler.postDelayed(this::clear, 500);
    }
}
