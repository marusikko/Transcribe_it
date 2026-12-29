package ru.local.transcribeit;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.provider.Settings;
import java.net.*;
import java.util.Arrays;
import java.io.*;
import java.security.MessageDigest;
import org.json.*;

final class Updates {
    private static final String REPO="https://github.com/marusikko/Transcribe_it";
    private final MainActivity.Session session;
    private volatile boolean busy,verified;
    private String url,version,hash;
    private long size;
    Updates(MainActivity.Session s){session=s;}
    void action(String name){
        if(name.equals("github")){
            session.host.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(REPO)));return;
        }
        if(busy)return;
        if(name.equals("install")&&verified){
            if(!session.host.getPackageManager().canRequestPackageInstalls()){
                session.send("toast","Разрешите установку и нажмите «Установить» ещё раз");
                session.host.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+session.host.getPackageName())));
                return;
            }
            session.host.startActivity(new Intent(Intent.ACTION_VIEW)
              .setDataAndType(Uri.parse("content://"+session.host.getPackageName()+".updates/update.apk"),"application/vnd.android.package-archive")
              .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            return;
        }
        busy=true;
        new Thread(()->{
            try{
                verified=false;
                if(name.equals("check"))check();
                else if(name.equals("download")&&url!=null)download();
            }catch(Exception e){session.send("update",name.equals("check")?"error":"failed");}
            finally{busy=false;}
        },"Release check").start();
    }
    private InputStream request(String link)throws IOException{
        HttpURLConnection c=(HttpURLConnection)new URL(link).openConnection();
        c.setConnectTimeout(15000);c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent","Transcribe_it Android");
        c.setUseCaches(false);
        if(c.getResponseCode()!=200)throw new IOException();
        return c.getInputStream();
    }
    static boolean newer(String a,String b){
        String[] x=a.split("[.]"),y=b.split("[.]");
        for(int i=0;i<Math.max(x.length,y.length);i++){
            int cmp=Integer.compare(i<x.length?Integer.parseInt(x[i]):0,i<y.length?Integer.parseInt(y[i]):0);
            if(cmp!=0)return cmp>0;
        }
        return false;
    }
    private void check()throws Exception{
        url=null;
        StringBuilder json=new StringBuilder();
        try(BufferedReader in=new BufferedReader(new InputStreamReader(request("https://api.github.com/repos/marusikko/Transcribe_it/releases/latest"),"UTF-8"))){
            for(String line;(line=in.readLine())!=null;)json.append(line);
        }
        JSONObject release=new JSONObject(json.toString());
        String tag=release.getString("tag_name");
        if(!tag.matches("v?[0-9]+([.][0-9]+){1,3}"))throw new IOException();
        version=tag.replaceFirst("^v","");
        Context ctx=session.context;
        String now=ctx.getPackageManager().getPackageInfo(ctx.getPackageName(),0).versionName;
        if(!newer(version,now)){session.send("update","latest:"+now);return;}
        JSONArray list=release.getJSONArray("assets");
        for(int i=0;i<list.length();i++){
            JSONObject asset=list.getJSONObject(i);
            String link=asset.getString("browser_download_url");
            if(link.startsWith(REPO+"/releases/download/"+tag+"/")&&link.endsWith(".apk")){
                size=asset.getLong("size");hash=asset.optString("digest","");
                if(size<=0||size>250000000)throw new IOException();
                url=link;session.send("update","available:"+version);return;
            }
        }
        throw new IOException();
    }
    private void download()throws Exception{
        Context ctx=session.context;
        File file=new File(ctx.getCacheDir(),"update.apk");
        MessageDigest sha=MessageDigest.getInstance("SHA-256");
        try{
            try(InputStream in=request(url);OutputStream out=new FileOutputStream(file)){
                byte[] data=new byte[65536];long count=0,last=-1;
                for(int n;(n=in.read(data))!=-1;){
                    count+=n;if(count>size)throw new IOException();
                    out.write(data,0,n);sha.update(data,0,n);
                    long percent=100*count/size;
                    if(percent!=last){last=percent;session.send("update","progress:"+percent);}
                }
                if(count!=size)throw new IOException();
            }
            StringBuilder digest=new StringBuilder("sha256:");
            for(byte b:sha.digest())digest.append(String.format("%02x",b&255));
            if(hash.startsWith("sha256:")&&!hash.equals(digest.toString()))throw new IOException();
            PackageManager pm=ctx.getPackageManager();
            PackageInfo app=pm.getPackageInfo(ctx.getPackageName(),PackageManager.GET_SIGNING_CERTIFICATES);
            PackageInfo next=pm.getPackageArchiveInfo(file.getPath(),PackageManager.GET_SIGNING_CERTIFICATES);
            if(next==null||!next.packageName.equals(app.packageName)||!version.equals(next.versionName)
                    ||next.getLongVersionCode()<=app.getLongVersionCode()||next.signingInfo==null
                    ||!Arrays.equals(next.signingInfo.getApkContentsSigners(),app.signingInfo.getApkContentsSigners()))throw new IOException();
            verified=true;session.send("update","ready:"+version);
        }finally{if(!verified)file.delete();}
    }
}
