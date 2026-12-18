package app.omnitext;

import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;

import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

// WebView whole-page zoom stays off (the default): pinch-to-zoom is handled in the
// editor so only the document zooms, driving its zoom control.
public class MainActivity extends BridgeActivity {
    // Survives recreate(), so a renderer that dies again at once does not loop.
    private static long lastRendererLoss;
    private WebView deadWebView;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FileOpenerPlugin.class); // must precede super.onCreate
        registerPlugin(PrinterPlugin.class);
        registerPlugin(SystemBarsPlugin.class);
        registerPlugin(MediaPlaybackPlugin.class);
        registerPlugin(HandoffPlugin.class);
        registerPlugin(SecretPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (getBridge() != null) getBridge().getWebView().setWebChromeClient(new FileChooserClient(getBridge()));
        // Android kills the WebView's renderer on low memory; unhandled, that ends the whole app.
        // Restart the activity with a new WebView instead: autosave brings back unsaved work.
        if (getBridge() != null) getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                recoverFromRendererLoss(view);
                return true;
            }
        });
        FileOpenerPlugin.handleIntent(this, getIntent());
        // Back steps out inside the app first (fullscreen, a popup, the document); only the start screen exits.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null) {
                    exitBack(this);
                    return;
                }
                getBridge().getWebView().evaluateJavascript(
                    "window.omnitextBack ? window.omnitextBack() : false",
                    value -> { if (!"true".equals(value)) exitBack(this); });
            }
        });
    }

    private void recoverFromRendererLoss(WebView view) {
        if (deadWebView != null) return;
        deadWebView = view;
        if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
        long now = SystemClock.elapsedRealtime();
        boolean again = now - lastRendererLoss < 10_000;
        lastRendererLoss = now;
        if (again) finish();
        else recreate();
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        if (deadWebView != null) deadWebView.destroy();
    }

    private void exitBack(OnBackPressedCallback cb) {
        cb.setEnabled(false);
        getOnBackPressedDispatcher().onBackPressed();
        cb.setEnabled(true);
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // App brought to front for a new file: stash it; the WebView pulls on resume,
        // or now when it stays visible (split screen): the open document is kept, not replaced.
        FileOpenerPlugin.handleIntent(this, intent);
        if (getBridge() != null) getBridge().triggerWindowJSEvent("omnitextNewIntent");
    }
}
