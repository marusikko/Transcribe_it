package ru.local.transcribeit;

import android.app.*;
import android.content.Intent;
import android.os.*;
import android.widget.Toast;

public final class QuickService extends Service {
    static volatile AudioJob active,pending;
    static MainActivity.Session screen;
    private final Handler main=new Handler(Looper.getMainLooper());
    public IBinder onBind(Intent intent){return null;}

    public int onStartCommand(Intent intent,int flags,int id) {
        if(active!=null)return START_NOT_STICKY;
        try {
            NotificationManager nm=getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel("mic","Запись",NotificationManager.IMPORTANCE_LOW));
            Notification n=new Notification.Builder(this,"mic")
                .setSmallIcon(android.R.drawable.ic_btn_speak_now).setOngoing(true)
                .setContentTitle("Идёт запись").setContentText("Нажмите, чтобы завершить и получить текст")
                .setContentIntent(QuickWidget.button(this)).setUsesChronometer(true).build();
            startForeground(23,n);
            AudioJob j=new AudioJob(this,true);
            active=j;
            if(screen!=null)screen.acceptQuick();
            RecordTile.sync();
            QuickWidget.update(this,new float[10]);
            new Thread(()->capture(j),"Widget recording").start();
        } catch(Exception e) {error();stopSelf();}
        return START_NOT_STICKY;
    }
    private void capture(AudioJob j) {
        try {
            j.run(this,null,new AudioJob.Listener(){
                final float[] levels=new float[10];
                long last;
                public void progress(int value){}
                public void level(double rms,long samples) {
                    main.post(()->{if(screen!=null&&screen.visible&&active==j)screen.send("level",rms+","+samples);});
                    if(samples-last<3200)return;
                    last=samples;
                    System.arraycopy(levels,0,levels,1,9);
                    levels[0]=(float)Math.min(1,Math.sqrt(Math.max(0,rms-.002)*8));
                    QuickWidget.update(QuickService.this,levels);
                }
            });
            j.stopped=true;
        } catch(Exception ignored) {}
        main.post(()->{
            if(j.stopped&&!j.cancelled&&j.output.length()>=3200)pending=j;
            if(pending!=j){j.output.delete();if(!j.cancelled)error();}
            if(active==j)active=null;
            QuickWidget.update(this,null);
            RecordTile.sync();
            if(screen!=null&&!j.cancelled){
                if(pending==j&&screen.visible)screen.acceptQuick();
                else if(pending!=j)screen.send("error","Запись не получена");
            }
            stopSelf();
        });
    }
    private void error(){Toast.makeText(this,"Не удалось получить запись с микрофона",Toast.LENGTH_LONG).show();}
    @Override public void onDestroy(){
        if(active!=null){active.cancelled=true;active=null;}
        QuickWidget.update(this,null);
        super.onDestroy();
    }
}
