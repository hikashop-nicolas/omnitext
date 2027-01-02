package app.omnitext;

import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PdfWriter;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintJob;
import android.print.PrintJobInfo;
import android.print.PrintManager;
import android.webkit.WebView;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Printing for the Android app. window.print() does nothing in a WebView: it is implemented by
// Chrome the browser, not by the WebView, so the app's Ctrl+P and its palette entry were inert
// while the same code printed fine on the web.
//
// This hands the WebView's own rendering to Android's PrintManager. That matters more than it
// sounds: the adapter prints what the WebView lays out, so the app's @media print stylesheet
// applies unchanged and there is one description of what a printed page looks like rather than
// two that drift apart.
@CapacitorPlugin(name = "Printer")
public class PrinterPlugin extends Plugin {
    private PrintJob lastPagePrint;

    // Print a file that is already a printable document, streamed to the printer as it is.
    // A PDF goes this way rather than through the WebView: on screen its pages are canvases
    // about 96 dpi wide, and printing those prints pictures of pages the file describes
    // exactly. The bytes are staged in the app cache first, because sending a document of
    // any size across the bridge as base64 is what this avoids.
    @PluginMethod
    public void printFile(PluginCall call) {
        final String path = call.getString("path");
        final String name = call.getString("name", "document");
        if (path == null) {
            call.reject("no path");
            return;
        }
        final File file = new File(path);
        if (!file.canRead()) {
            call.reject("cannot read " + path);
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager manager = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                if (manager == null) {
                    call.reject("no print service");
                    return;
                }
                manager.print(name, new FileAdapter(file, name), new PrintAttributes.Builder().build());
                call.resolve();
            } catch (Exception e) {
                call.reject("print failed: " + e.getMessage(), e);
            }
        });
    }

    /** Hands an already-paginated document (a PDF) to the printer unchanged. */
    private static class FileAdapter extends PrintDocumentAdapter {
        private final File file;
        private final String name;

        FileAdapter(File file, String name) {
            this.file = file;
            this.name = name;
        }

        @Override
        public void onLayout(PrintAttributes oldAttrs, PrintAttributes newAttrs,
                             CancellationSignal cancel, LayoutResultCallback callback, Bundle extras) {
            if (cancel != null && cancel.isCanceled()) {
                callback.onLayoutCancelled();
                return;
            }
            PrintDocumentInfo info = new PrintDocumentInfo.Builder(name)
                    .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                    .setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
                    .build();
            // Always changed: the document does not re-flow for paper size, so there is
            // nothing to recompute and saying "unchanged" can leave the preview empty.
            callback.onLayoutFinished(info, true);
        }

        @Override
        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                            CancellationSignal cancel, WriteResultCallback callback) {
            try (InputStream in = new FileInputStream(file);
                 OutputStream out = new FileOutputStream(destination.getFileDescriptor())) {
                byte[] buf = new byte[16 * 1024];
                int read;
                while ((read = in.read(buf)) > 0) {
                    if (cancel != null && cancel.isCanceled()) {
                        callback.onWriteCancelled();
                        return;
                    }
                    out.write(buf, 0, read);
                }
                out.flush();
                callback.onWriteFinished(new PageRange[] { PageRange.ALL_PAGES });
            } catch (Exception e) {
                callback.onWriteFailed(e.getMessage());
            }
        }
    }

    @PluginMethod
    public void print(PluginCall call) {
        final String name = call.getString("name", "document");
        // The adapter must be created on the thread that owns the WebView, and PrintManager
        // wants the UI thread anyway.
        getActivity().runOnUiThread(() -> {
            try {
                WebView web = getBridge().getWebView();
                PrintManager manager = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                if (manager == null) {
                    call.reject("no print service");
                    return;
                }
                // A second WebView print while the first dialog is open crashes in the WebView.
                if (exporting || pagePrintOpen()) {
                    call.resolve();
                    return;
                }
                PrintDocumentAdapter adapter = web.createPrintDocumentAdapter(name);
                lastPagePrint = manager.print(name, adapter, new PrintAttributes.Builder().build());
                call.resolve();
            } catch (Exception e) {
                call.reject("print failed: " + e.getMessage(), e);
            }
        });
    }

    private boolean exporting;

    /** Write what print() would print to a PDF in the app cache, and answer with its path. Paper size in thousandths of an inch. */
    @PluginMethod
    public void exportPdf(PluginCall call) {
        final int width = call.getInt("width", 0);
        final int height = call.getInt("height", 0);
        if (width <= 0 || height <= 0) {
            call.reject("no paper size");
            return;
        }
        getActivity().runOnUiThread(() -> {
            // The WebView crashes on a second print job, its own or one waiting in the print screen.
            if (exporting || pagePrintOpen()) {
                call.reject("already printing");
                return;
            }
            try {
                File dir = new File(getContext().getCacheDir(), "print");
                if (!dir.isDirectory() && !dir.mkdirs()) {
                    call.reject("no cache folder");
                    return;
                }
                File file = File.createTempFile("export", ".pdf", dir);
                PrintAttributes attributes = new PrintAttributes.Builder()
                        .setMediaSize(new PrintAttributes.MediaSize("export", "export", width, height))
                        .setResolution(new PrintAttributes.Resolution("pdf", "pdf", 300, 300))
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                        .build();
                exporting = true;
                PdfWriter.write(getBridge().getWebView().createPrintDocumentAdapter("export"), attributes, file, error -> {
                    exporting = false;
                    if (error != null) {
                        file.delete();
                        call.reject(error);
                        return;
                    }
                    JSObject result = new JSObject();
                    result.put("path", file.getAbsolutePath());
                    call.resolve(result);
                });
            } catch (Exception | LinkageError e) {
                exporting = false;
                call.reject("export failed: " + e.getMessage());
            }
        });
    }

    private boolean pagePrintOpen() {
        return lastPagePrint != null && lastPagePrint.getInfo() != null
                && lastPagePrint.getInfo().getState() == PrintJobInfo.STATE_CREATED;
    }
}
