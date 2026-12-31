package ru.local.transcribeit;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.*;
import android.webkit.*;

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
    private static MainActivity.Session owner;
    private PowerManager.WakeLock lock;
    private WebView engine;
    static void prepare(MainActivity.Session s,int initial){owner=s;background=!s.visible;percent=initial;}
    static void detach(MainActivity.Session s){if(owner==s)owner=null;}

    // This WebView is only a local WASM host. The Activity never schedules audio blocks.
    private void runModel(MainActivity.Session s,String config){
        lock=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,
                getPackageName()+":TinyASR");
        lock.acquire(6L*60*60*1000);
        Checkpoint checkpoint=s.checkpoint;
        WebView view=engine=new WebView(this);
        view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT,false);
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);
        view.setWebViewClient(s);
        view.addJavascriptInterface(new Object(){
            @JavascriptInterface public String params(){return config;}
            @JavascriptInterface public boolean piece(String data,int value){
                try{if(checkpoint!=null)checkpoint.commit(data);}
                catch(Exception e){return false;}
                handler.post(()->{
                    if(engine!=view||owner!=s)return;
                    progress(value);
                    s.send("piece",data);
                });
                return true;
            }
            @JavascriptInterface public void done(boolean ok){
                handler.post(()->{
                    if(engine!=view||owner!=s)return;
                    releaseEngine();
                    if(ok)s.send("complete","");
                    else s.send("error","Не удалось обработать аудио. Проверьте свободную память и Android System WebView.");
                    s.endProcessing();
                });
            }
        },"Engine");
        view.loadUrl(MainActivity.ORIGIN+"service.html");
    }
    private void releaseEngine(){
        if(lock!=null&&lock.isHeld())lock.release();
        if(engine!=null){engine.destroy();engine=null;}
    }
    @Override public void onTimeout(int id,int type){
        if(owner!=null){
            owner.send("error","Android остановил обработку. При включённой истории продолжите из черновика.");
            owner.endProcessing();
        }
        stopSelf();
    }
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
        releaseEngine();
        if(owner==null)stopSelf();
        else try{runModel(owner,intent.getStringExtra("params"));}
        catch(RuntimeException e){
            owner.send("error","Не удалось запустить TinyASR.");
            owner.endProcessing();
        }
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
        releaseEngine();
        if(current==this)current=null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
