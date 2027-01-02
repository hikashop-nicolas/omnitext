package android.print;

import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.IOException;

/**
 * Writes what a print adapter would print to a PDF file, without Android's print screen.
 * It sits in android.print because the two callback constructors are package-private.
 */
public final class PdfWriter {
    public interface Done {
        /** Null when the file was written, else what went wrong. */
        void done(String error);
    }

    private PdfWriter() {}

    /** Call on the UI thread; the answer comes back there too. */
    public static void write(PrintDocumentAdapter adapter, PrintAttributes attributes, File file, Done done) {
        adapter.onStart();
        adapter.onLayout(null, attributes, new CancellationSignal(), new PrintDocumentAdapter.LayoutResultCallback() {
            @Override
            public void onLayoutFinished(PrintDocumentInfo info, boolean changed) {
                writePages(adapter, file, done);
            }

            @Override
            public void onLayoutFailed(CharSequence error) {
                finish(adapter, done, error == null ? "layout failed" : error.toString());
            }

            @Override
            public void onLayoutCancelled() {
                finish(adapter, done, "layout cancelled");
            }
        }, new Bundle());
    }

    private static void writePages(PrintDocumentAdapter adapter, File file, Done done) {
        final ParcelFileDescriptor out;
        try {
            out = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_CREATE
                    | ParcelFileDescriptor.MODE_TRUNCATE | ParcelFileDescriptor.MODE_READ_WRITE);
        } catch (IOException e) {
            finish(adapter, done, e.getMessage());
            return;
        }
        adapter.onWrite(new PageRange[] { PageRange.ALL_PAGES }, out, new CancellationSignal(),
                new PrintDocumentAdapter.WriteResultCallback() {
            @Override
            public void onWriteFinished(PageRange[] pages) {
                end(pages == null || pages.length == 0 ? "no pages written" : null);
            }

            @Override
            public void onWriteFailed(CharSequence error) {
                end(error == null ? "write failed" : error.toString());
            }

            @Override
            public void onWriteCancelled() {
                end("write cancelled");
            }

            private void end(String error) {
                try {
                    out.close();
                } catch (IOException ignored) {
                    // the adapter may have closed it already
                }
                finish(adapter, done, error);
            }
        });
    }

    private static void finish(PrintDocumentAdapter adapter, Done done, String error) {
        adapter.onFinish();
        done.done(error);
    }
}
