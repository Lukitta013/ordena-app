package com.interactive.app.geofence;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingEvent;
import com.interactive.app.MainActivity;

import org.json.JSONObject;

import java.util.List;

/** Chega quando o celular entra numa região: mostra a notificação que abre a tarefa. */
public class GeofenceReceiver extends BroadcastReceiver {

    static final String CHANNEL = "ordena-local";
    static final String EXTRA_TASK = "ordenaTaskId";

    @Override
    public void onReceive(Context context, Intent intent) {
        GeofencingEvent event = GeofencingEvent.fromIntent(intent);
        if (event == null || event.hasError()) return;
        if (event.getGeofenceTransition() != Geofence.GEOFENCE_TRANSITION_ENTER) return;
        List<Geofence> fences = event.getTriggeringGeofences();
        if (fences == null) return;
        for (Geofence g : fences) {
            JSONObject r = GeofenceStore.find(context, g.getRequestId());
            if (r != null) show(context, r);
        }
    }

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Lembretes por local", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Aviso ao chegar perto do lugar de uma tarefa");
        nm.createNotificationChannel(ch);
    }

    @SuppressWarnings("MissingPermission")
    static void show(Context ctx, JSONObject r) {
        ensureChannel(ctx);
        String id = r.optString("id");
        String label = r.optString("label", "um lugar marcado");
        String title = r.optString("title", "Tarefa");

        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra(EXTRA_TASK, id);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent content = PendingIntent.getActivity(ctx, id.hashCode(), open, flags);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(ctx.getApplicationInfo().icon)
            .setContentTitle("Você está perto de " + label)
            .setContentText(title)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(title))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(content);
        try {
            NotificationManagerCompat.from(ctx).notify(id.hashCode(), b.build());
        } catch (SecurityException ignored) {
            // sem permissão de notificação: nada a fazer
        }
    }
}
