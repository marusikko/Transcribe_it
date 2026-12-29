package ru.local.transcribeit;

import android.app.Activity;
import android.content.Intent;
import android.os.*;
import android.widget.Toast;
import android.Manifest;
import android.content.pm.PackageManager;

public final class QuickActivity extends Activity {
    private boolean started,permissionGranted;
    private final Handler handler=new Handler(Looper.getMainLooper());
    @Override protected void onResume() {
        super.onResume();
        if(started)return;
        started=true;
        if(QuickService.active!=null) {
            QuickService.active.stopped=true;
            waitForStop();
        } else if(QuickService.pending!=null) {
            waitForStop();
        } else if(MainActivity.busy) {
            startActivity(new Intent(this,MainActivity.class));
            finish();
        } else if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},1);
        } else begin();
    }
    private void begin(){
        if(getIntent().getBooleanExtra("mixed",false)){
            if(Build.VERSION.SDK_INT<29){Toast.makeText(this,"Нужен Android 10 или новее",Toast.LENGTH_LONG).show();finish();return;}
            startActivityForResult(getSystemService(android.media.projection.MediaProjectionManager.class).createScreenCaptureIntent(),5);
        }else launch(null);
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==5&&result==RESULT_OK&&data!=null)launch(data);
        else finish();
    }
    private void launch(Intent consent) {
        try {
            startForegroundService(new Intent(this,QuickService.class).putExtra("consent",consent));
            waitForStart(40);
        } catch(Exception e) { unavailable(); }
    }
    private void waitForStart(int left) {
        if(QuickService.active!=null||left==0)finish();
        else handler.postDelayed(()->waitForStart(left-1),50);
    }
    private void waitForStop() {
        if(QuickService.active!=null) {handler.postDelayed(this::waitForStop,50);return;}
        if(QuickService.pending!=null)startActivity(new Intent(this,MainActivity.class));
        finish();
    }
    @Override public void onRequestPermissionsResult(int code,String[] p,int[] grants) {
        if(grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED) {
            permissionGranted=true;
            if(hasWindowFocus()){permissionGranted=false;begin();}
        } else unavailable();
    }
    @Override public void onWindowFocusChanged(boolean focus){
        super.onWindowFocusChanged(focus);
        if(focus && permissionGranted){permissionGranted=false;begin();}
    }
    private void unavailable() {
        Toast.makeText(this,"Разрешите запись с микрофона в настройках приложения",Toast.LENGTH_LONG).show();
        finish();
    }
    @Override protected void onDestroy(){handler.removeCallbacksAndMessages(null);super.onDestroy();}
}
