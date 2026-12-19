package app.omnitext.breakingstorage;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashSet;
import java.util.Set;

/**
 * A test app, never shipped: storage whose writes break off after 32 KB, as a provider losing its disk or
 * connection would. "breaks-once.txt" fails its first write only, "breaks-always.txt" every one.
 * OpenInOmnitext hands one to the app with read and write access.
 */
public class BreakingProvider extends ContentProvider {
    private static final long KEEP = 32 * 1024;
    private static final Set<String> failedOnce = new HashSet<>();

    @Override
    public boolean onCreate() {
        return true;
    }

    private File dir() {
        File d = new File(getContext().getFilesDir(), "breaking");
        if (!d.isDirectory() && d.mkdirs()) {
            // Big enough that a write fills the pipe and meets the break.
            StringBuilder sb = new StringBuilder();
            for (int i = 1; i <= 4000; i++) sb.append("Line ").append(i).append(" of a file whose provider breaks off writes.\n");
            for (String name : new String[] {"breaks-once.txt", "breaks-always.txt"}) {
                try (FileOutputStream os = new FileOutputStream(new File(d, name))) {
                    os.write(sb.toString().getBytes());
                } catch (IOException ignored) {
                    // The file is simply missing then.
                }
            }
        }
        return d;
    }

    /** Only the files directly in the test folder: a path never reaches the rest of the app's data. */
    private File file(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (name == null || uri.getPathSegments().size() != 1 || name.contains("/") || name.contains("..")) throw new FileNotFoundException(String.valueOf(uri));
        File f = new File(dir(), name);
        if (!f.isFile()) throw new FileNotFoundException(name);
        return f;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        File f;
        try {
            f = file(uri);
        } catch (FileNotFoundException e) {
            return null;
        }
        // Only the columns it knows, as FileProvider does: a document's flags are not among them.
        java.util.List<String> cols = new java.util.ArrayList<>();
        java.util.List<Object> row = new java.util.ArrayList<>();
        for (String col : projection != null ? projection : new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}) {
            if (OpenableColumns.DISPLAY_NAME.equals(col)) row.add(f.getName());
            else if (OpenableColumns.SIZE.equals(col)) row.add(f.length());
            else continue;
            cols.add(col);
        }
        MatrixCursor c = new MatrixCursor(cols.toArray(new String[0]));
        c.addRow(row);
        return c;
    }

    @Override
    public String getType(Uri uri) {
        return "text/plain";
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = file(uri);
        String name = f.getName();
        if (!mode.contains("w")) return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
        boolean breaks = name.equals("breaks-always.txt") || (name.equals("breaks-once.txt") && failedOnce.add(name));
        if (!breaks) return ParcelFileDescriptor.open(f, ParcelFileDescriptor.parseMode(mode));
        try {
            ParcelFileDescriptor[] pipe = ParcelFileDescriptor.createReliablePipe();
            ParcelFileDescriptor readEnd = pipe[0];
            new Thread(() -> {
                // Truncate as "wt" would, take the first 32 KB, then drop the connection.
                try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(readEnd);
                     FileOutputStream os = new FileOutputStream(f, false)) {
                    byte[] buf = new byte[8192];
                    long kept = 0;
                    int r;
                    while (kept < KEEP && (r = in.read(buf)) != -1) {
                        os.write(buf, 0, r);
                        kept += r;
                    }
                } catch (IOException ignored) {
                    // Breaking off is the point.
                }
            }).start();
            return pipe[1];
        } catch (IOException e) {
            throw new FileNotFoundException(e.getMessage());
        }
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
