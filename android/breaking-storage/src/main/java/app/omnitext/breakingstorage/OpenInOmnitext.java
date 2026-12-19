package app.omnitext.breakingstorage;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/**
 * Hands a test file to Omnitext with read and write access, as a file manager does:
 * adb shell am start -n app.omnitext.breakingstorage/.OpenInOmnitext --es name breaks-always.txt
 */
public class OpenInOmnitext extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String name = getIntent().getStringExtra("name");
        String pkg = getIntent().getStringExtra("package");
        Intent view = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(Uri.parse("content://app.omnitext.breakingstorage/" + (name != null ? name : "breaks-once.txt")), "text/plain")
            .setPackage(pkg != null ? pkg : "app.omnitext.dev")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(view);
        finish();
    }
}
