package in.mritunjaylive.sanchay;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/**
 * Native Android home-screen widget providing one-tap shortcuts to
 * log an Expense, Income, or Transfer via custom deep-link intents.
 */
public class QuickAddWidgetProvider extends AppWidgetProvider {

    private static PendingIntent buildActionIntent(
        Context context,
        int requestCode,
        String uriString
    ) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uriString), context, MainActivity.class);
        intent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    @Override
    public void onUpdate(
        Context context,
        AppWidgetManager appWidgetManager,
        int[] appWidgetIds
    ) {
        for (int appWidgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.quick_add_widget);

            Intent launchIntent = new Intent(context, MainActivity.class);
            launchIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
            );
            PendingIntent launchPendingIntent = PendingIntent.getActivity(
                context,
                100,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widget_title, launchPendingIntent);

            views.setOnClickPendingIntent(
                R.id.btn_widget_expense,
                buildActionIntent(context, 101, "sanchay://transactions/new?type=expense")
            );
            views.setOnClickPendingIntent(
                R.id.btn_widget_income,
                buildActionIntent(context, 102, "sanchay://transactions/new?type=income")
            );
            views.setOnClickPendingIntent(
                R.id.btn_widget_transfer,
                buildActionIntent(context, 103, "sanchay://transactions/new?type=transfer")
            );

            appWidgetManager.updateAppWidget(appWidgetId, views);
        }
    }
}
