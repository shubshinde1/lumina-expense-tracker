package com.lumina.tracker;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "LuminaBridge")
public class LuminaBridgePlugin extends Plugin {

    @PluginMethod
    public void saveUserSession(PluginCall call) {
        String token = call.getString("token");
        String refreshToken = call.getString("refreshToken");
        String email = call.getString("email");
        String apiUrl = call.getString("apiUrl");
        Boolean smsParserActive = call.getBoolean("smsParserActive", true);

        if (token == null || email == null || apiUrl == null) {
            Log.e("LuminaBridgePlugin", "saveUserSession failed: Token, email, or API URL is null.");
            call.reject("Token, email, and API URL are required");
            return;
        }

        // Persist secrets ONLY in EncryptedSharedPreferences (SecurePrefs also clears legacy plaintext keys)
        SecurePrefs.saveSession(getContext(), token, email, apiUrl, Boolean.TRUE.equals(smsParserActive), refreshToken);
        call.resolve();
    }

    @PluginMethod
    public void getRefreshToken(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("refreshToken", SecurePrefs.getRefreshToken(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void setTokens(PluginCall call) {
        String accessToken = call.getString("accessToken");
        String refreshToken = call.getString("refreshToken");
        if (accessToken == null || accessToken.isEmpty()) {
            call.reject("accessToken is required");
            return;
        }
        SecurePrefs.setTokens(getContext(), accessToken, refreshToken);
        call.resolve();
    }

    @PluginMethod
    public void clearUserSession(PluginCall call) {
        Log.d("LuminaBridgePlugin", "clearUserSession: Clearing encrypted and legacy sessions.");
        SecurePrefs.clearSession(getContext());
        call.resolve();
    }

    @PluginMethod
    public void setSmsParserActive(PluginCall call) {
        Boolean active = call.getBoolean("active", true);
        SecurePrefs.setSmsParserActive(getContext(), Boolean.TRUE.equals(active));
        call.resolve();
    }

    @PluginMethod
    public void getPendingSmsList(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("LuminaPrefs", Context.MODE_PRIVATE);
        String pendingSmsJson = prefs.getString("pendingSmsList", "[]");

        JSObject ret = new JSObject();
        ret.put("smsList", pendingSmsJson);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearPendingSmsList(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("LuminaPrefs", Context.MODE_PRIVATE);
        prefs.edit().remove("pendingSmsList").apply();
        call.resolve();
    }

    @PluginMethod
    public void savePendingSmsList(PluginCall call) {
        String smsListJson = call.getString("smsList");
        if (smsListJson == null) {
            call.reject("smsList is required");
            return;
        }
        SharedPreferences prefs = getContext().getSharedPreferences("LuminaPrefs", Context.MODE_PRIVATE);
        prefs.edit().putString("pendingSmsList", smsListJson).apply();
        call.resolve();
    }

    @PluginMethod
    public void getLaunchRoute(PluginCall call) {
        String route = MainActivity.getAndClearLaunchRoute();
        JSObject ret = new JSObject();
        ret.put("route", route);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateWidgetData(PluginCall call) {
        String balance = call.getString("balance");
        String inflow = call.getString("inflow");
        String outflow = call.getString("outflow");

        if (balance == null || inflow == null || outflow == null) {
            call.reject("balance, inflow, and outflow are required");
            return;
        }

        SharedPreferences prefs = getContext().getSharedPreferences("LuminaPrefs", Context.MODE_PRIVATE);
        prefs.edit()
            .putString("widget_balance", balance)
            .putString("widget_inflow", inflow)
            .putString("widget_outflow", outflow)
            .apply();

        LuminaWidgetHelper.refreshAllWidgets(getContext());
        call.resolve();
    }

    @PluginMethod
    public void setWidgetTemplates(PluginCall call) {
        String templatesJson = call.getString("templates");
        if (templatesJson == null) {
            call.reject("templates JSON string is required");
            return;
        }
        LuminaWidgetHelper.saveTemplatesJson(getContext(), templatesJson);
        LuminaWidgetHelper.refreshAllWidgets(getContext());
        call.resolve();
    }

    @PluginMethod
    public void setWidgetPrivacy(PluginCall call) {
        Boolean masked = call.getBoolean("masked", false);
        LuminaWidgetHelper.setPrivacyMasked(getContext(), Boolean.TRUE.equals(masked));
        LuminaWidgetHelper.refreshAllWidgets(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getWidgetPrivacy(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("masked", LuminaWidgetHelper.isPrivacyMasked(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void getDatabasePasscode(PluginCall call) {
        try {
            String passcode = SecurePrefs.getDatabasePasscode(getContext());
            JSObject ret = new JSObject();
            ret.put("passcode", passcode);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to access secure keystore: " + e.getMessage());
        }
    }
}
