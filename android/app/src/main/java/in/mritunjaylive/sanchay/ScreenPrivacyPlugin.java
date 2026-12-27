package in.mritunjaylive.sanchay;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.view.WindowManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ScreenPrivacy")
public class ScreenPrivacyPlugin extends Plugin {
    private static final String PREFS_NAME = "sanchay_security";
    private static final String KEY_FLAG_SECURE = "flag_secure_enabled";

    static void applyStoredFlag(Activity activity) {
        SharedPreferences prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean(KEY_FLAG_SECURE, false);
        applyPrivacy(activity, enabled);
    }

    private static void applyPrivacy(Activity activity, boolean enabled) {
        // Always clear FLAG_SECURE so user screenshots work normally.
        activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        // On Android 13+ (API 33+), hide the recent-apps switcher snapshot when a
        // PIN lock is configured without blocking user screenshots.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.setRecentsScreenshotEnabled(!enabled);
        }
    }

    @PluginMethod
    public void setEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        SharedPreferences prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_FLAG_SECURE, enabled).apply();
        activity.runOnUiThread(() -> {
            applyPrivacy(activity, enabled);
            call.resolve();
        });
    }
}
