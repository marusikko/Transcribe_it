package ru.local.transcribeit;

import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.graphics.*;
import android.widget.RemoteViews;

public class QuickWidget extends AppWidgetProvider {
    static PendingIntent button(Context c) {
        return button(c,false);
    }
    static PendingIntent button(Context c,boolean mixed){
        return PendingIntent.getActivity(c,mixed?1:0,new Intent(c,QuickActivity.class).putExtra("mixed",mixed).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    public void onUpdate(Context c,AppWidgetManager m,int[] ids) {
        update(c,QuickService.active==null ? null : new float[10]);
    }
    static void update(Context c,float[] levels) {
        draw(c,levels,false);
        draw(c,levels,true);
    }
    static void draw(Context c,float[] levels,boolean mixed){
        AppWidgetManager manager=AppWidgetManager.getInstance(c);
        ComponentName name=new ComponentName(c,mixed?PhoneWidget.class:QuickWidget.class);
        if(manager.getAppWidgetIds(name).length==0)return;
        RemoteViews v=new RemoteViews(c.getPackageName(),R.layout.widget);
        v.setOnClickPendingIntent(R.id.record,button(c,mixed));
        if(levels!=null) {
            Bitmap b=Bitmap.createBitmap(256,256,Bitmap.Config.ARGB_8888);
            Canvas canvas=new Canvas(b);
            Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
            p.setColor(0xff111111);
            canvas.drawCircle(128,128,123,p);
            p.setColor(Color.WHITE);
            p.setStrokeWidth(6);p.setStrokeCap(Paint.Cap.ROUND);
            for(int i=-9;i<=9;i++) {
                float h=6+levels[Math.abs(i)]*65*(1-Math.abs(i)/10f);
                canvas.drawLine(128+12*i,128-h,128+12*i,128+h,p);
            }
            canvas.drawRoundRect(116,203,140,227,5,5,p);
            v.setImageViewBitmap(R.id.record,b);
            v.setContentDescription(R.id.record,"Завершить и расшифровать");
        } else v.setImageViewResource(R.id.record,mixed?R.drawable.phone_button:R.drawable.quick);
        if(mixed&&levels==null)v.setContentDescription(R.id.record,"Микрофон и звук телефона");
        manager.updateAppWidget(name,v);
    }
}
