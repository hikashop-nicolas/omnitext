package app.omnitext;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.provider.CalendarContract;
import android.provider.ContactsContract;

import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.util.List;

// Opens the phone's calendar or contacts app on a filled-in form. The person saves it there, so no
// calendar or contacts permission is needed.
@CapacitorPlugin(name = "Handoff")
public class HandoffPlugin extends Plugin {
    @PluginMethod
    public void addEvent(PluginCall call) {
        Long start = call.getLong("start");
        Long end = call.getLong("end");
        if (start == null || end == null) {
            call.reject("missing start or end");
            return;
        }
        Intent i = new Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start.longValue())
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end.longValue())
            .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, call.getBoolean("allDay", false).booleanValue());
        put(i, CalendarContract.Events.TITLE, call.getString("title"));
        put(i, CalendarContract.Events.EVENT_LOCATION, call.getString("place"));
        put(i, CalendarContract.Events.DESCRIPTION, call.getString("notes"));
        put(i, CalendarContract.Events.RRULE, call.getString("rule"));
        put(i, CalendarContract.Events.EVENT_TIMEZONE, call.getString("zone"));
        open(call, i);
    }

    @PluginMethod
    public void addContact(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_INSERT, ContactsContract.Contacts.CONTENT_URI);
        put(i, ContactsContract.Intents.Insert.NAME, call.getString("name"));
        put(i, ContactsContract.Intents.Insert.COMPANY, call.getString("company"));
        put(i, ContactsContract.Intents.Insert.JOB_TITLE, call.getString("job"));
        put(i, ContactsContract.Intents.Insert.POSTAL, call.getString("address"));
        put(i, ContactsContract.Intents.Insert.NOTES, call.getString("notes"));
        putAll(i, call.getArray("phones"), ContactsContract.Intents.Insert.PHONE,
            ContactsContract.Intents.Insert.SECONDARY_PHONE, ContactsContract.Intents.Insert.TERTIARY_PHONE);
        putAll(i, call.getArray("emails"), ContactsContract.Intents.Insert.EMAIL,
            ContactsContract.Intents.Insert.SECONDARY_EMAIL, ContactsContract.Intents.Insert.TERTIARY_EMAIL);
        open(call, i);
    }

    private void put(Intent i, String key, String value) {
        if (value != null && !value.isEmpty()) i.putExtra(key, value);
    }

    private void putAll(Intent i, JSArray values, String... keys) {
        if (values == null) return;
        try {
            List<String> list = values.toList();
            for (int n = 0; n < keys.length && n < list.size(); n++) put(i, keys[n], list.get(n));
        } catch (JSONException e) {
            // Nothing to fill in.
        }
    }

    private void open(PluginCall call, Intent i) {
        Activity a = getActivity();
        try {
            a.startActivity(i);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("no app");
        }
    }
}
