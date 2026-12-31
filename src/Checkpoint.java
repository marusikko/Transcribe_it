package ru.local.transcribeit;

import android.util.AtomicFile;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

// One durable cursor per recording. A crash can only discard the current block.
final class Checkpoint {
    private final AtomicFile file;
    private final JSONObject state;
    private boolean closed;
    private Checkpoint(File path,JSONObject state){
        this.file=new AtomicFile(path);
        this.state=state;
    }
    static File path(File dir,long id){
        if(id<=0)throw new IllegalArgumentException();
        return new File(dir,"draft-"+id+".json");
    }
    static Checkpoint open(File dir,long id)throws Exception{
        File path=path(dir,id);
        return new Checkpoint(path,new JSONObject(new String(new AtomicFile(path).readFully(),StandardCharsets.UTF_8)));
    }
    static Checkpoint create(File dir,JSONObject params,AudioJob job)throws Exception{
        long id=params.getLong("id");
        File audio=new File(dir,id+".pcm");
        if(audio.exists()||path(dir,id).exists())throw new IOException();
        params.put("mic",job.mic).put("offset",0).put("text","");
        Checkpoint cp=new Checkpoint(path(dir,id),params);
        if(!job.output.renameTo(audio))throw new IOException();
        job.output=audio;
        try{cp.write();}catch(Exception e){audio.delete();throw e;}
        job.persistent=true;
        return cp;
    }
    private void write()throws IOException{
        FileOutputStream out=file.startWrite();
        try{
            out.write(state.toString().getBytes(StandardCharsets.UTF_8));
            file.finishWrite(out);
        }catch(IOException e){file.failWrite(out);throw e;}
    }
    synchronized void commit(String piece)throws Exception{
        if(closed)throw new IOException();
        JSONObject part=new JSONObject(piece);
        long offset=part.getLong("offset");
        if(offset!=Math.min(state.getLong("bytes"),state.getLong("offset")+160000))throw new IOException();
        state.put("text",state.getString("text")+part.getString("text")).put("offset",offset);
        write();
    }
    synchronized void close(){closed=true;}
    String config()throws Exception{
        JSONObject copy=new JSONObject(state.toString());
        copy.remove("text"); // Keep long transcripts out of Android binder transactions.
        return copy.toString();
    }
    static String list(File dir){
        JSONArray result=new JSONArray();
        File[] files=dir.listFiles((d,n)->n.matches("draft-[0-9]+[.]json"));
        if(files!=null)for(File f:files)try{
            JSONObject state=new JSONObject(new String(new AtomicFile(f).readFully(),StandardCharsets.UTF_8));
            state.put("missing",new File(dir,state.getLong("id")+".pcm").length()<state.getLong("base")+state.getLong("bytes"));
            result.put(state);
        }catch(Exception ignored){}
        return result.toString();
    }
}
