package app.omnitext;

import android.net.Uri;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.File;
import java.io.FileOutputStream;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Raw bytes from the page into a file in the app cache. The plugin bridge carries text only, so
 * bytes cross it as base64 at about 9 MB/s; an ArrayBuffer posted here arrives as bytes.
 * Protocol, one reply per message: "begin:<name>", then ArrayBuffers, then "end".
 */
final class BinaryChannel implements WebViewCompat.WebMessageListener {
    static final String NAME = "omnitextBinary";

    private final File cacheDir;
    // One writer thread keeps the pieces in order and the UI thread free.
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private FileOutputStream out;
    private boolean failed;

    private BinaryChannel(File cacheDir) {
        this.cacheDir = cacheDir;
    }

    /** Offer the channel to the app's own pages, when this WebView can post ArrayBuffers. */
    static void install(WebView webView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)) return;
        WebViewCompat.addWebMessageListener(webView, NAME, Collections.singleton("https://localhost"),
                new BinaryChannel(webView.getContext().getCacheDir()));
    }

    @Override
    public void onPostMessage(@NonNull WebView view, @NonNull WebMessageCompat message, @NonNull Uri sourceOrigin,
                              boolean isMainFrame, @NonNull JavaScriptReplyProxy reply) {
        if (!isMainFrame) return;
        if (message.getType() == WebMessageCompat.TYPE_ARRAY_BUFFER) {
            byte[] bytes = message.getArrayBuffer();
            writer.execute(() -> answer(view, reply, write(bytes)));
            return;
        }
        String text = message.getData();
        if (text == null) return;
        writer.execute(() -> answer(view, reply, command(text)));
    }

    private String command(String text) {
        if (text.startsWith("begin:")) {
            close();
            String name = text.substring(6);
            // A plain file name in the cache, nothing that climbs out of it.
            if (name.isEmpty() || name.contains("/") || name.startsWith(".")) return "error:bad name";
            try {
                out = new FileOutputStream(new File(cacheDir, name));
                failed = false;
                return "ok";
            } catch (Exception e) {
                return "error:" + e.getMessage();
            }
        }
        if (text.equals("end")) {
            boolean ok = out != null && !failed;
            String closed = close();
            return ok && closed == null ? "ok" : "error:" + (closed != null ? closed : "write failed");
        }
        return "error:unknown";
    }

    private String write(byte[] bytes) {
        if (out == null || failed) return "error:not open";
        try {
            out.write(bytes);
            return "ok";
        } catch (Exception e) {
            failed = true;
            return "error:" + e.getMessage();
        }
    }

    private String close() {
        if (out == null) return null;
        try {
            out.close();
            return null;
        } catch (Exception e) {
            return e.getMessage();
        } finally {
            out = null;
        }
    }

    private static void answer(WebView view, JavaScriptReplyProxy reply, String text) {
        view.post(() -> reply.postMessage(text)); // replies go out from the UI thread
    }
}
