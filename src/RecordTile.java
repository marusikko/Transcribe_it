package ru.local.transcribeit;
import android.service.quicksettings.*;
import android.os.Build;
import android.content.Intent;
import java.util.HashSet;

public class RecordTile extends TileService {
    private static final HashSet<RecordTile> listening=new HashSet<>();
    static void sync(){for(RecordTile t:listening)t.refresh();}
    private void refresh(){
        Tile tile=getQsTile();
        if(tile==null)return;
        boolean active=QuickService.active!=null;
        tile.setState(active?Tile.STATE_ACTIVE:Tile.STATE_INACTIVE);
        if(Build.VERSION.SDK_INT>=29)tile.setSubtitle(active?"Завершить":"Transcribe_it");
        tile.updateTile();
    }
    public void onStartListening(){listening.add(this);refresh();}
    public void onStopListening(){listening.remove(this);}
    public void onClick(){
        if(isLocked()){unlockAndRun(this::launch);return;}
        launch();
    }
    private void launch(){
        boolean mixed=this instanceof PhoneTile;
        if(Build.VERSION.SDK_INT>=34)startActivityAndCollapse(QuickWidget.button(this,mixed));
        else startActivityAndCollapse(new Intent(this,QuickActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("mixed",mixed));
    }
}
