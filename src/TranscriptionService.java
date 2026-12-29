package ru.local.transcribeit;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.*;

// All state changes run on the main looper. Only Android draws the status chip.
public final class TranscriptionService extends Service {
    private static final String CHANNEL="transcription";
    private static final int ID=49;
    private static TranscriptionService current;
    private static boolean background;
    private static int percent;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private boolean scheduled;
    private final Runnable publish=()->{
        scheduled=false;
        if(current==this) getSystemService(NotificationManager.class).notify(ID,notification());
    };
    static void prepare(boolean hidden){background=hidden;percent=0;}
    static void visibility(boolean hidden){
        background=hidden;
        if(current!=null)current.refresh(0);
    }
    static void progress(int value){
        value=Math.max(0,Math.min(100,value));
        if(percent==value)return;
        percent=value;
        if(current!=null&&!current.scheduled)current.refresh(600);
    }
    private void refresh(long delay){
        handler.removeCallbacks(publish);
        scheduled=true;
        handler.postDelayed(publish,delay);
    }
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        current=this;
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL,"Расшифровка",NotificationManager.IMPORTANCE_LOW));
        if(Build.VERSION.SDK_INT>=29){
            int type=Build.VERSION.SDK_INT>=35?ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING:
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC;
            startForeground(ID,notification(),type);
        }else startForeground(ID,notification());
        return START_NOT_STICKY;
    }
    private Notification notification(){
        PendingIntent open=PendingIntent.getActivity(this,ID,new Intent(this,MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        int color=0xff85858c;
        String value=percent+"%";
        Notification.Builder b=new Notification.Builder(this,CHANNEL)
            .setSmallIcon(R.drawable.wave).setContentTitle("Расшифровка аудио")
            .setContentText(percent==0?"Подготовка модели":value)
            .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_PROGRESS).setColor(color).setShowWhen(false);
        if(Build.VERSION.SDK_INT>=31)b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        if(Build.VERSION.SDK_INT>=36){
            b.setStyle(new Notification.ProgressStyle()
                .addProgressSegment(new Notification.ProgressStyle.Segment(100).setColor(color))
                .setProgress(percent).setStyledByProgress(true));
            b.setShortCriticalText(value);
            if(Build.VERSION.SDK_INT_FULL>=Build.VERSION_CODES_FULL.BAKLAVA_1)
                b.setRequestPromotedOngoing(background);
        }else b.setProgress(100,percent,percent==0);
        return b.build();
    }
    @Override public void onDestroy(){
        handler.removeCallbacks(publish);
        if(current==this)current=null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
