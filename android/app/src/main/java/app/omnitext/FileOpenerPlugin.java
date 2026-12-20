package app.omnitext;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.os.Process;
import android.os.ParcelFileDescriptor;
import android.system.Os;
import android.system.StructStat;
import android.content.ClipData;

import java.util.ArrayList;
import com.getcapacitor.JSArray;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

// Delivers files to the web app. The OS hands us content:// URIs the WebView cannot read on its
// own, so the bytes are COPIED TO A CACHE FILE and the web app is handed a URL it can fetch.
//
// Two ways in. "Open with" / share: the intent arrives with a temporary grant, stashed and
// pulled via getPendingFile() on startup and on resume (a pull model avoids the timing trap
// where an onNewIntent fires before JS has a listener). The in-app Open button: the system
// document picker, whose grant can be made permanent, so the same document can be written back
// on Save and reopened later from the recent files list. Either way, a URI that came with a
// write grant is reported as such, so Save writes back to the file instead of sharing a copy.
//
// The copy is streamed, and what crosses the bridge is a URL rather than the content: sending
// bytes as base64 cannot carry the files people open with a player.
@CapacitorPlugin(name = "FileOpener")
public class FileOpenerPlugin extends Plugin {
    /** Where an opened file is staged, under the app cache. */
    private static final String STAGE_DIR = "opened";

    // Set from the launch / new intent (which can fire before JS is ready), consumed on pull.
    private static JSObject pending;

    @Override
    public void load() {
        // Runs before the bridge loads the page, so the page starts with the channel in place.
        BinaryChannel.install(getBridge().getWebView());
    }

    @PluginMethod
    public void getPendingFile(PluginCall call) {
        JSObject ret = pending != null ? pending : new JSObject();
        pending = null;
        call.resolve(withUrl(ret));
    }

    /**
     * Starts a system sheet, rejecting instead of crashing when the phone has no app for it
     * ("unavailable", seen on a Galaxy A20s) or the activity is being torn down ("busy").
     */
    private void launch(PluginCall call, Intent intent, String callback) {
        try {
            startActivityForResult(call, intent, callback);
        } catch (ActivityNotFoundException e) {
            call.reject("no app can handle this", "unavailable", e);
        } catch (IllegalStateException e) {
            call.reject("the app is not ready", "busy", e);
        }
    }

    /** Open the system document picker; resolves with the staged file, or {} when cancelled. */
    @PluginMethod
    public void pickDocument(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        launch(call, intent, "pickResult");
    }

    /**
     * The system picker with several documents allowed. Resolves with the documents DESCRIBED, not
     * copied: staging a fifty-video queue up front would fill the cache, so each file is staged by
     * stageDocument() when it is about to play. {} when cancelled.
     */
    @PluginMethod
    public void pickDocuments(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        launch(call, intent, "pickManyResult");
    }

    @ActivityCallback
    private void pickManyResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            call.resolve(new JSObject());
            return;
        }
        ArrayList<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        ContentResolver cr = getContext().getContentResolver();
        JSArray files = new JSArray();
        for (Uri uri : uris) {
            // Kept for later where the provider allows it, so a queue survives the app being
            // backgrounded; a provider that refuses still plays this run.
            try {
                cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (SecurityException e) {
                try {
                    cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (SecurityException ignored) {
                }
            }
            files.put(describe(getContext(), uri));
        }
        JSObject ret = new JSObject();
        ret.put("files", files);
        call.resolve(ret);
    }

    /**
     * The system folder picker. Resolves with the folder's own files described (subfolders are not
     * entered), or {} when cancelled. Read access is taken for keeps.
     */
    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        launch(call, intent, "pickFolderResult");
    }

    @ActivityCallback
    private void pickFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri tree = data.getData();
        ContentResolver cr = getContext().getContentResolver();
        try {
            cr.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException ignored) {
            // Readable for this run, which is what playing it needs.
        }
        String treeId = DocumentsContract.getTreeDocumentId(tree);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, treeId);
        String[] cols = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
        };
        JSArray files = new JSArray();
        try (Cursor c = cr.query(children, cols, null, null, null)) {
            while (c != null && c.moveToNext()) {
                String mime = c.getString(2);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) continue;
                JSObject o = new JSObject();
                o.put("uri", DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0)).toString());
                o.put("name", c.getString(1));
                o.put("mime", mime == null ? "" : mime);
                o.put("size", c.isNull(3) ? 0 : c.getLong(3));
                files.put(o);
            }
        } catch (Exception e) {
            call.reject("could not list the folder", e);
            return;
        }
        int slash = treeId.lastIndexOf('/');
        int colon = treeId.lastIndexOf(':');
        JSObject ret = new JSObject();
        ret.put("name", treeId.substring(Math.max(slash, colon) + 1));
        ret.put("files", files);
        call.resolve(ret);
    }

    /** Copy one document to the cache and describe it, for the file about to play. */
    @PluginMethod
    public void stageDocument(PluginCall call) {
        String s = call.getString("uri");
        if (s == null) {
            call.reject("missing uri");
            return;
        }
        Uri uri = Uri.parse(s);
        resolveStaged(call, uri, writable(getContext(), uri));
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject()); // cancelled
            return;
        }
        Uri uri = data.getData();
        ContentResolver cr = getContext().getContentResolver();
        // Keep the grant past this session. Some providers only allow reading: then the file is
        // still remembered, and Save falls back to the share sheet.
        boolean writable = true;
        try {
            cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException e) {
            writable = false;
            try {
                cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException ignored) {
                // Readable for now only; reopening later will report it gone.
            }
        }
        resolveStaged(call, uri, writable && supportsWrite(getContext(), uri));
    }

    /** Open the system "create document" sheet, for Save As; resolves with it, or {} when cancelled. */
    @PluginMethod
    public void createDocument(PluginCall call) {
        String name = call.getString("name");
        String mime = call.getString("mime");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime == null || mime.isEmpty() ? "*/*" : mime);
        if (name != null) intent.putExtra(Intent.EXTRA_TITLE, name);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        launch(call, intent, "pickResult");
    }

    /** Reopen a document picked earlier; rejects with "gone" when its permission was lost. */
    @PluginMethod
    public void reopenDocument(PluginCall call) {
        String s = call.getString("uri");
        if (s == null) {
            call.reject("missing uri");
            return;
        }
        Uri uri = Uri.parse(s);
        UriPermission perm = persisted(uri);
        // Opened with "Open with" this run: the grant is temporary, not persisted, but still holds.
        boolean read = perm != null ? perm.isReadPermission() : granted(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        boolean write = perm != null ? perm.isWritePermission() : granted(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        if (!read) {
            call.reject("gone", "gone");
            return;
        }
        resolveStaged(call, uri, write && supportsWrite(getContext(), uri));
    }

    private boolean granted(Uri uri, int mode) {
        return getContext().checkUriPermission(uri, Process.myPid(), Process.myUid(), mode) == PackageManager.PERMISSION_GRANTED;
    }

    /** Overwrite a picked document with a file already written to the app cache. */
    @PluginMethod
    public void writeDocument(PluginCall call) {
        String s = call.getString("uri");
        String path = call.getString("path");
        if (s == null || path == null) {
            call.reject("missing uri or path");
            return;
        }
        Uri uri = Uri.parse(s);
        long expected = new File(path).length();
        // "wt" truncates, so a write that breaks off has already lost the old file: keep a copy to put back.
        File backup = backupOf(uri);
        boolean opened = false;
        try (InputStream in = new FileInputStream(path);
             OutputStream os = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (os == null) {
                call.reject("not writable");
                return;
            }
            opened = true;
            copy(in, os);
        } catch (Exception e) {
            if (opened) broken(call, uri, backup, e);
            else call.reject("write failed", e);
            return;
        } finally {
            new File(path).delete();
        }
        try {
            // Some providers accept the stream and drop the bytes: only call it saved if it landed.
            long actual = storedSize(uri, expected);
            if (actual >= 0 && actual != expected) broken(call, uri, backup, new Exception("write not stored (" + actual + " of " + expected + " bytes)"));
            else call.resolve();
        } finally {
            if (backup != null) backup.delete();
        }
    }

    /** A copy of the document before it is overwritten, or null when it is too big or there is no room. */
    private File backupOf(Uri uri) {
        long size = sizeOf(uri);
        if (size < 0 || size > 64L * 1024 * 1024) return null;
        File dir = getContext().getCacheDir();
        if (dir.getUsableSpace() < size * 2 + 8L * 1024 * 1024) return null;
        File f = new File(dir, "writeback-backup-" + System.nanoTime());
        try (InputStream in = getContext().getContentResolver().openInputStream(uri);
             OutputStream os = new FileOutputStream(f)) {
            if (in == null) throw new IOException("unreadable");
            copy(in, os);
            return f;
        } catch (Exception e) {
            f.delete();
            return null;
        }
    }

    /** A write broke off after the document was truncated: put the old one back if there is a copy. */
    private void broken(PluginCall call, Uri uri, File backup, Exception e) {
        boolean restored = false;
        if (backup != null) {
            try (InputStream in = new FileInputStream(backup);
                 OutputStream os = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (os != null) {
                    copy(in, os);
                    restored = true;
                }
            } catch (Exception ignored) {
                // The provider fails this too: the document stays as the broken write left it.
            }
            if (restored) {
                long back = storedSize(uri, backup.length());
                restored = back < 0 || back == backup.length();
            }
            backup.delete();
        }
        if (restored) call.reject("write failed, old file put back", "restored", e);
        else call.reject("write failed partway", "partial", e);
    }

    private static void copy(InputStream in, OutputStream os) throws IOException {
        byte[] buf = new byte[64 * 1024];
        int r;
        while ((r = in.read(buf)) != -1) os.write(buf, 0, r);
        os.flush();
    }

    /** Size the provider reports once written (it may lag a moment), or -1 when it does not say. */
    private long storedSize(Uri uri, long expected) {
        long last = -1;
        for (int attempt = 0; attempt < 3; attempt++) {
            last = sizeOf(uri);
            if (last == expected || last < 0) break;
            try {
                Thread.sleep(150);
            } catch (InterruptedException e) {
                break;
            }
        }
        return last;
    }

    /** The size the provider reports, or -1 when it does not say. */
    private long sizeOf(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] {OpenableColumns.SIZE}, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getLong(0);
        } catch (Exception ignored) {
            // A provider that cannot be queried cannot be checked.
        }
        return -1;
    }

    /** Size and last change of a document as its provider reports them, for noticing edits by other apps. */
        /** Providers backed by this device's storage, where opening the file costs nothing. */
    private static final java.util.Set<String> LOCAL_AUTHORITIES = new java.util.HashSet<>(java.util.Arrays.asList(
        "media", "com.android.externalstorage.documents", "com.android.providers.downloads.documents", "com.android.providers.media.documents"));

    @PluginMethod
    public void statDocument(PluginCall call) {
        String s = call.getString("uri");
        JSObject ret = new JSObject();
        if (s != null && LOCAL_AUTHORITIES.contains(Uri.parse(s).getAuthority())) {
            // On this device: the file itself, as the media store's record lags behind other apps' writes.
            try (ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(Uri.parse(s), "r")) {
                if (pfd != null) {
                    StructStat st = Os.fstat(pfd.getFileDescriptor());
                    ret.put("size", st.st_size);
                    ret.put("modified", st.st_mtime * 1000L);
                    call.resolve(ret);
                    return;
                }
            } catch (Exception ignored) {
                // Fall back to the provider's own columns.
            }
        }
        if (s != null) {
            // No projection: a provider without a last-modified column would refuse to name it.
            try (Cursor c = getContext().getContentResolver().query(Uri.parse(s), null, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int z = c.getColumnIndex(OpenableColumns.SIZE);
                    if (z >= 0 && !c.isNull(z)) ret.put("size", c.getLong(z));
                    int m = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                    if (m >= 0 && !c.isNull(m)) ret.put("modified", c.getLong(m));
                }
            } catch (Exception ignored) {
                // Gone or refused: the save itself reports it.
            }
        }
        call.resolve(ret);
    }

    /** Remove a document, used to clear away one just created that could not be written. */
    @PluginMethod
    public void deleteDocument(PluginCall call) {
        String s = call.getString("uri");
        if (s != null) {
            try {
                DocumentsContract.deleteDocument(getContext().getContentResolver(), Uri.parse(s));
            } catch (Exception ignored) {
                // Not a document URI, or already gone: nothing to clear away.
            }
        }
        call.resolve();
    }

    /** Give back the lasting permission of a document removed from the recent list. */
    @PluginMethod
    public void forgetDocument(PluginCall call) {
        String s = call.getString("uri");
        if (s != null) {
            Uri uri = Uri.parse(s);
            UriPermission perm = persisted(uri);
            if (perm != null) {
                int flags = (perm.isReadPermission() ? Intent.FLAG_GRANT_READ_URI_PERMISSION : 0)
                    | (perm.isWritePermission() ? Intent.FLAG_GRANT_WRITE_URI_PERMISSION : 0);
                try {
                    getContext().getContentResolver().releasePersistableUriPermission(uri, flags);
                } catch (SecurityException ignored) {
                }
            }
        }
        call.resolve();
    }

    /**
     * Whether this document can really be written: the grant we were given, and the provider
     * agreeing. The two are separate questions, and a document picked read-write can still be
     * one its provider refuses to write.
     */
    private static boolean writable(Context ctx, Uri uri) {
        return ctx.checkUriPermission(uri, Process.myPid(), Process.myUid(),
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED
            && supportsWrite(ctx, uri);
    }

    /**
     * A DocumentsProvider states it in the document's flags (DocumentFile.canWrite() does not
     * read them, and says yes for documents that cannot be written). Anything else, a MediaStore
     * item or a plain file, has no such column and is taken at its word.
     */
    private static boolean supportsWrite(Context ctx, Uri uri) {
        String[] cols = { DocumentsContract.Document.COLUMN_FLAGS };
        try (Cursor c = ctx.getContentResolver().query(uri, cols, null, null, null)) {
            if (c == null || !c.moveToFirst()) return true;
            int i = c.getColumnIndex(DocumentsContract.Document.COLUMN_FLAGS);
            if (i < 0 || c.isNull(i)) return true; // flags not stated: take the write grant at its word
            return (c.getInt(i) & DocumentsContract.Document.FLAG_SUPPORTS_WRITE) != 0;
        } catch (Exception e) {
            return true;
        }
    }

    private UriPermission persisted(Uri uri) {
        for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (p.getUri().equals(uri)) return p;
        }
        return null;
    }

    private void resolveStaged(PluginCall call, Uri uri, boolean writable) {
        JSObject o = stage(getContext(), uri);
        if (o == null) {
            call.reject("unreadable");
            return;
        }
        o.put("uri", uri.toString());
        o.put("key", stableKey(getContext(), uri, o.getString("name")));
        o.put("writable", writable);
        o.put("persisted", true); // the picker grants are taken for keeps, so the file can be listed as recent
        call.resolve(withUrl(o));
    }

    /**
     * One identity per file, whichever URI the picker handed out for it. The Downloads provider gives
     * the same file as "raw:/storage/emulated/0/Download/x" one time and as a MediaStore id
     * ("msf:1000010722") another, depending on whether it has been indexed yet, so the recent list
     * listed it twice. Both resolve to the file's place on the storage; other providers keep their URI.
     */
    private static String stableKey(Context ctx, Uri uri, String name) {
        String docId = null;
        try {
            docId = DocumentsContract.getDocumentId(uri);
        } catch (Exception ignored) {
        }
        if (docId != null && docId.startsWith("raw:")) {
            String path = docId.substring(4);
            int at = path.indexOf("/storage/emulated/0/");
            return "path:" + (at >= 0 ? path.substring(at + "/storage/emulated/0/".length()) : path);
        }
        try (Cursor c = ctx.getContentResolver().query(uri, new String[] { MediaStore.MediaColumns.RELATIVE_PATH }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int i = c.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH);
                String rel = i >= 0 ? c.getString(i) : null;
                if (rel != null && name != null) return "path:" + (rel.endsWith("/") ? rel : rel + "/") + name;
            }
        } catch (Exception ignored) {
            // A provider without that column (Drive, a USB stick): its URI is the identity.
        }
        return uri.toString();
    }

    /** A document's name, type and size, without reading it. */
    private static JSObject describe(Context ctx, Uri uri) {
        String name = "file";
        long size = 0;
        try (Cursor c = ctx.getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (n >= 0 && c.getString(n) != null) name = c.getString(n);
                int z = c.getColumnIndex(OpenableColumns.SIZE);
                if (z >= 0 && !c.isNull(z)) size = c.getLong(z);
            }
        } catch (Exception ignored) {
        }
        String mime = ctx.getContentResolver().getType(uri);
        JSObject o = new JSObject();
        o.put("uri", uri.toString());
        o.put("name", name);
        o.put("mime", mime == null ? "" : mime);
        o.put("size", size);
        return o;
    }

    /** Add the http URL the bridge serves a staged file from: a filesystem path means nothing to the WebView. */
    private JSObject withUrl(JSObject o) {
        String path = o.getString("path");
        if (path != null) {
            o.put("url", getBridge().getLocalUrl() != null
                ? com.getcapacitor.FileUtils.getPortablePath(getContext(), getBridge().getLocalUrl(), Uri.fromFile(new File(path)))
                : Uri.fromFile(new File(path)).toString());
        }
        return o;
    }

    // Called by MainActivity for the launch intent and for every onNewIntent.
    static void handleIntent(Context ctx, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Uri uri = null;
        if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            // Several files shared at once: described, not copied, so each is staged as it plays.
            ArrayList<Uri> uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (uris == null || uris.isEmpty()) return;
            JSArray files = new JSArray();
            for (Uri u : uris) files.put(describe(ctx, u));
            JSObject many = new JSObject();
            many.put("files", files);
            pending = many;
            return;
        }
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        if (uri == null) return;
        JSObject payload = stage(ctx, uri);
        if (payload == null) return;
        // A file manager that grants write access means Save writes back to the file, the way
        // it does for a document picked in the app. Without the grant there is nothing to
        // write to, and Save asks for a destination instead.
        boolean writable = Intent.ACTION_VIEW.equals(action) && writable(ctx, uri);
        boolean persisted = false;
        if (writable && (intent.getFlags() & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0) {
            try {
                ctx.getContentResolver().takePersistableUriPermission(uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                persisted = true;
            } catch (SecurityException ignored) {
                // Writable for this run only, which is all Save needs.
            }
        }
        // The URI goes even read-only: opening the same file again then finds the copy already open.
        payload.put("uri", uri.toString());
        payload.put("key", stableKey(ctx, uri, payload.getString("name")));
        payload.put("writable", writable);
        payload.put("persisted", persisted);
        pending = payload;
    }

    /**
     * Copy what the URI points at into the app cache and describe it. Returns null when the
     * stream cannot be read; a copy that fails part-way deletes what it wrote rather than
     * leaving a truncated file behind, since half a video is worse than a stated failure.
     */
    private static JSObject stage(Context ctx, Uri uri) {
        ContentResolver cr = ctx.getContentResolver();
        String name = "file";
        String mime = cr.getType(uri);
        try (Cursor c = cr.query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (i >= 0) {
                    String n = c.getString(i);
                    if (n != null) name = n;
                }
            }
        } catch (Exception ignored) {
        }

        File dir = new File(ctx.getCacheDir(), STAGE_DIR);
        clear(dir); // only the newest opened file is ever wanted
        if (!dir.exists() && !dir.mkdirs()) return null;
        // Keep the display name, since its extension is how the app picks an editor, but do
        // not let it climb out of the staging directory.
        File out = new File(dir, name.replaceAll("[/\\\\]", "_"));
        long copied = 0;
        try (InputStream in = cr.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
            if (in == null) return null;
            byte[] buf = new byte[64 * 1024];
            int r;
            while ((r = in.read(buf)) != -1) {
                os.write(buf, 0, r);
                copied += r;
            }
            os.flush();
        } catch (Exception e) {
            out.delete();
            return null;
        }
        JSObject o = new JSObject();
        o.put("name", name);
        o.put("mime", mime == null ? "" : mime);
        o.put("path", out.getAbsolutePath());
        o.put("size", copied);
        return o;
    }

    private static void clear(File dir) {
        File[] old = dir.listFiles();
        if (old == null) return;
        for (File f : old) f.delete();
    }
}
