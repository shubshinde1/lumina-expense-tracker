package com.lumina.tracker;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.util.Log;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int SMS_PERMISSION_CODE = 101;
    private static String launchRoute = null;

    public static String getAndClearLaunchRoute() {
        String route = launchRoute;
        launchRoute = null;
        return route;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Register custom Capacitor plugin BEFORE super.onCreate() so JS bridge exposes it reliably
        registerPlugin(LuminaBridgePlugin.class);
        super.onCreate(savedInstanceState);
        SmsReceiver.setMainActivity(this);

        Intent intent = getIntent();
        String resolvedRoute = extractRouteFromIntent(intent);
        if (resolvedRoute != null) {
            launchRoute = resolvedRoute;
        }

        boolean hasSms = ContextCompat.checkSelfPermission(this, Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED;
        boolean hasAudio = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        boolean hasNotifications = true;
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            hasNotifications = ContextCompat.checkSelfPermission(this, "android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
        }

        if (!hasSms || !hasAudio || !hasNotifications) {
            if (android.os.Build.VERSION.SDK_INT >= 33) {
                ActivityCompat.requestPermissions(this, new String[]{
                    Manifest.permission.RECEIVE_SMS,
                    Manifest.permission.RECORD_AUDIO,
                    "android.permission.POST_NOTIFICATIONS"
                }, SMS_PERMISSION_CODE);
            } else {
                ActivityCompat.requestPermissions(this, new String[]{
                    Manifest.permission.RECEIVE_SMS,
                    Manifest.permission.RECORD_AUDIO
                }, SMS_PERMISSION_CODE);
            }
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String route = extractRouteFromIntent(intent);
        if (route != null) {
            launchRoute = route;
            triggerRouteNavigation(route);
        }
    }

    private String extractRouteFromIntent(Intent intent) {
        if (intent == null) return null;
        if (intent.hasExtra("route")) {
            return intent.getStringExtra("route");
        }
        // Share Sheet target: Share receipt text from GPay/PhonePe/Swiggy/Zomato -> Wealthy
        if (Intent.ACTION_SEND.equals(intent.getAction()) && "text/plain".equals(intent.getType())) {
            String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (sharedText != null && !sharedText.trim().isEmpty()) {
                return "/dashboard/add?sms=" + android.net.Uri.encode(sharedText.trim());
            }
        }
        return null;
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        SmsReceiver.setMainActivity(null);
    }

    public void triggerRouteNavigation(final String route) {
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null && route != null) {
                // JSONObject.quote safely escapes quotes, backslashes, newlines, and \u2028/\u2029
                String quotedRoute = JSONObject.quote(route);
                String js = "window.dispatchEvent(new CustomEvent('navigateToRoute', { detail: { route: " + quotedRoute + " } }));";
                getBridge().getWebView().evaluateJavascript(js, null);
                Log.d("LuminaMainActivity", "Dispatched navigateToRoute JS event");
            }
        });
    }

    public void triggerSmsReceived(final String sender, final String body) {
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null && body != null) {
                String quotedSender = JSONObject.quote(sender == null ? "Unknown" : sender);
                String quotedBody = JSONObject.quote(body);
                String js = "window.dispatchEvent(new CustomEvent('bankSmsReceived', { detail: { sender: " + quotedSender + ", body: " + quotedBody + " } }));";
                getBridge().getWebView().evaluateJavascript(js, null);
                Log.d("LuminaMainActivity", "Dispatched bankSmsReceived JS event");
            }
        });
    }
}
