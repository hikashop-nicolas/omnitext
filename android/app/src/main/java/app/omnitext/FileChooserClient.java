package app.omnitext;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebView;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

import java.util.ArrayList;

// Capacitor's file chooser calls getType() on the WebView's intent unchecked, and recent
// WebViews (Android 17) leave it null: that crashed the app. Such a pick is handled here.
class FileChooserClient extends BridgeWebChromeClient {
    private final ActivityResultLauncher<Intent> launcher;
    private ValueCallback<Uri[]> pending;

    FileChooserClient(Bridge bridge) {
        super(bridge);
        launcher = bridge.registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), (result) -> {
            ValueCallback<Uri[]> callback = pending;
            pending = null;
            if (callback != null) callback.onReceiveValue(uris(result.getResultCode(), result.getData()));
        });
    }

    @Override
    public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
        Intent intent;
        try {
            intent = params.createIntent();
        } catch (RuntimeException e) {
            intent = null;
        }
        if (params.isCaptureEnabled() || (intent != null && intent.getType() != null)) {
            return super.onShowFileChooser(webView, callback, params);
        }
        if (intent == null) {
            intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
        }
        String[] types = mimeTypes(params.getAcceptTypes());
        intent.setType(types.length == 1 ? types[0] : "*/*");
        if (types.length > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
        if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        if (pending != null) pending.onReceiveValue(null);
        pending = callback;
        try {
            launcher.launch(intent);
        } catch (ActivityNotFoundException | IllegalStateException e) {
            pending = null;
            callback.onReceiveValue(null);
        }
        return true;
    }

    /** Accept entries as MIME types: ".ttf" becomes its type, blanks and unknowns drop out. */
    static String[] mimeTypes(String[] accept) {
        ArrayList<String> out = new ArrayList<>();
        MimeTypeMap map = MimeTypeMap.getSingleton();
        if (accept != null) for (String raw : accept) {
            if (raw == null) continue;
            for (String part : raw.split(",")) {
                String a = part.trim().toLowerCase();
                String mime = a.startsWith(".") ? map.getMimeTypeFromExtension(a.substring(1)) : (a.contains("/") ? a : null);
                if (mime != null && !out.contains(mime)) out.add(mime);
            }
        }
        if (out.isEmpty()) out.add("*/*");
        return out.toArray(new String[0]);
    }

    private static Uri[] uris(int code, Intent data) {
        if (code != Activity.RESULT_OK || data == null) return null;
        ClipData clip = data.getClipData();
        if (clip != null && clip.getItemCount() > 0) {
            Uri[] out = new Uri[clip.getItemCount()];
            for (int i = 0; i < out.length; i++) out[i] = clip.getItemAt(i).getUri();
            return out;
        }
        return data.getData() != null ? new Uri[] { data.getData() } : null;
    }
}
