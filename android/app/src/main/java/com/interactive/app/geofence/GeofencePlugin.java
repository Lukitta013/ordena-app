package com.interactive.app.geofence;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.ActivityCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Ponte com o JavaScript (src/nativo/lembretesLocal.ts):
 *  - sync({ regions }) salva as tarefas com local e registra as cercas
 *  - status() diz se o aviso com o app fechado está ativo
 *  - requestBackground() pede "Permitir o tempo todo"; openSettings() abre as permissões do app
 *  - evento "openTask" quando o usuário toca na notificação de local
 */
@CapacitorPlugin(name = "Geofences")
public class GeofencePlugin extends Plugin {

    private static GeofencePlugin instance;
    private static String pendingTask;

    @Override
    public void load() {
        instance = this;
        GeofenceReceiver.ensureChannel(getContext());
        flushPending();
    }

    /** Chamado pela MainActivity com o intent que abriu o app (toque na notificação). */
    public static void handleIntent(Intent intent) {
        if (intent == null) return;
        String id = intent.getStringExtra(GeofenceReceiver.EXTRA_TASK);
        if (id == null) return;
        intent.removeExtra(GeofenceReceiver.EXTRA_TASK);
        pendingTask = id;
        if (instance != null) instance.flushPending();
    }

    private void flushPending() {
        if (pendingTask == null) return;
        JSObject data = new JSObject();
        data.put("taskId", pendingTask);
        pendingTask = null;
        // retainUntilConsumed: se o JS ainda não registrou o listener, o evento espera
        notifyListeners("openTask", data, true);
    }

    @PluginMethod
    public void sync(PluginCall call) {
        JSArray regions = call.getArray("regions", new JSArray());
        try {
            JSONArray clean = new JSONArray();
            for (int i = 0; i < regions.length(); i++) {
                JSONObject r = regions.optJSONObject(i);
                if (r != null) clean.put(r);
            }
            GeofenceStore.save(getContext(), clean);
            int n = GeofenceStore.register(getContext());
            JSObject ret = status();
            ret.put("registered", n);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Não foi possível registrar os lembretes por local", e);
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(status());
    }

    private JSObject status() {
        JSObject ret = new JSObject();
        ret.put("fine", GeofenceStore.hasFine(getContext()));
        ret.put("background", GeofenceStore.hasBackground(getContext()));
        return ret;
    }

    @PluginMethod
    public void requestBackground(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && getActivity() != null) {
            // No Android 11+ isso leva para a tela de permissão, onde se escolhe "Permitir o tempo todo"
            ActivityCompat.requestPermissions(getActivity(), new String[] { Manifest.permission.ACCESS_BACKGROUND_LOCATION }, 6061);
        }
        call.resolve(status());
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }
}
