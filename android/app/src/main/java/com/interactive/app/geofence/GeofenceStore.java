package com.interactive.app.geofence;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingClient;
import com.google.android.gms.location.GeofencingRequest;
import com.google.android.gms.location.LocationServices;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Guarda as regiões (tarefas com local) e registra as cercas no Google Play Services.
 * O Android avisa o GeofenceReceiver ao entrar numa região, mesmo com o app fechado.
 * Depois de reiniciar o celular ou atualizar o app, o GeofenceBootReceiver registra de novo.
 */
public final class GeofenceStore {

    private static final String PREFS = "ordena-geofences";
    private static final String KEY_REGIONS = "regions";
    private static final int REQUEST_CODE = 6060;
    // O Android aceita até 100 cercas por app
    private static final int MAX = 100;

    private GeofenceStore() {}

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void save(Context ctx, JSONArray regions) {
        prefs(ctx).edit().putString(KEY_REGIONS, regions.toString()).apply();
    }

    static JSONArray load(Context ctx) {
        try {
            return new JSONArray(prefs(ctx).getString(KEY_REGIONS, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    /** Título e nome do lugar de uma região, para montar a notificação. */
    static JSONObject find(Context ctx, String id) {
        JSONArray all = load(ctx);
        for (int i = 0; i < all.length(); i++) {
            JSONObject r = all.optJSONObject(i);
            if (r != null && id.equals(r.optString("id"))) return r;
        }
        return null;
    }

    static boolean hasFine(Context ctx) {
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean hasBackground(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return hasFine(ctx);
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static PendingIntent pendingIntent(Context ctx) {
        Intent intent = new Intent(ctx, GeofenceReceiver.class);
        intent.setPackage(ctx.getPackageName());
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        // O Play Services precisa preencher o intent com o evento: tem que ser mutável no Android 12+
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
        return PendingIntent.getBroadcast(ctx, REQUEST_CODE, intent, flags);
    }

    /** Remove as cercas antigas e registra as salvas. Devolve quantas foram pedidas (0 sem permissão). */
    @SuppressWarnings("MissingPermission")
    static int register(Context ctx) {
        GeofencingClient client = LocationServices.getGeofencingClient(ctx);
        PendingIntent pi = pendingIntent(ctx);
        client.removeGeofences(pi);
        if (!hasFine(ctx) || !hasBackground(ctx)) return 0;

        JSONArray all = load(ctx);
        List<Geofence> fences = new ArrayList<>();
        for (int i = 0; i < all.length() && fences.size() < MAX; i++) {
            JSONObject r = all.optJSONObject(i);
            if (r == null) continue;
            String id = r.optString("id", "");
            if (id.isEmpty()) continue;
            float radius = (float) Math.max(100, r.optDouble("radius", 200));
            fences.add(new Geofence.Builder()
                .setRequestId(id)
                .setCircularRegion(r.optDouble("lat"), r.optDouble("lng"), radius)
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER)
                .setNotificationResponsiveness(60000)
                .build());
        }
        if (fences.isEmpty()) return 0;
        // Sem aviso inicial: quem já está dentro do lugar ao salvar não recebe notificação na hora
        GeofencingRequest request = new GeofencingRequest.Builder()
            .setInitialTrigger(0)
            .addGeofences(fences)
            .build();
        client.addGeofences(request, pi);
        return fences.size();
    }
}
