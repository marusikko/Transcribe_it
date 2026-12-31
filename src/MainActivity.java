package ru.local.transcribeit;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import org.json.JSONObject;
import java.io.*;
import java.util.concurrent.*;
import java.util.zip.GZIPInputStream;

public final class MainActivity extends Activity {
    static final String ORIGIN = "https://appassets.androidplatform.net/";
    private static final int PICK = 10, MIC = 11, SAVE = 12;
    private Session session;
    static volatile boolean busy;
    @Override protected void onResume(){
        super.onResume();
        session.visibility(true);
        session.acceptQuick();
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        session = (Session)getLastNonConfigurationInstance();
        if(session==null && QuickService.screen!=null && QuickService.screen.host==null)
            session=QuickService.screen;
        if (session == null) session = new Session(this);
        session.host = this;
        QuickService.screen=session;
        session.wrapper.setBaseContext(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(247,247,246));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        root.addView(session.web);
        setContentView(root);
        session.theme(session.dark);
        if (state != null) session.send("theme","");
        session.keepAwake(session.job != null);
    }

    @Override public Object onRetainNonConfigurationInstance() { return session; }
    @Override protected void onStop() {
        super.onStop();
        if(!isChangingConfigurations())session.visibility(false);
        session.player.stop();
        session.send("ended","");

    }
    @Override protected void onDestroy() {
        ((ViewGroup)session.web.getParent()).removeView(session.web);
        if (session.host == this) {
            session.host = null;
            session.wrapper.setBaseContext(getApplicationContext());
        }
        if (!isChangingConfigurations() && !(session.processing && !isFinishing())) {
            if(QuickService.screen==session)QuickService.screen=null;
            session.closed = true;
            session.cancelJob();
            session.worker.shutdownNow();
            session.web.destroy();
        }
        super.onDestroy();
    }
    @Override public void onBackPressed() {
        session.web.evaluateJavascript("typeof goBack==='function' && goBack()", r -> {
            if (!"true".equals(r)) finish();
        });
    }
    @Override public void onRequestPermissionsResult(int code,String[] p,int[] result) {
        super.onRequestPermissionsResult(code,p,result);
        if(code==14)return;
        if (code == MIC && result.length > 0 && result[0] == PackageManager.PERMISSION_GRANTED)
            session.begin(null);
        else session.send("error","Разрешите доступ к микрофону в настройках Android.");
    }
    @Override protected void onActivityResult(int code,int result,Intent data) {
        super.onActivityResult(code,result,data);
        Uri uri = data == null ? null : data.getData();
        if (result != RESULT_OK || uri == null) {
            session.export = null;
            return;
        }
        if (code == PICK) session.begin(uri);
        if (code == SAVE && session.export != null) {
            String text = session.export;
            session.export = null;
            Session s = session;
            s.worker.execute(() -> {
                try (OutputStream out = s.context.getContentResolver().openOutputStream(uri,"wt")) {
                    out.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    s.send("toast","Текст сохранён");
                } catch (Exception ex) { s.send("toast","Не удалось сохранить файл"); }
            });
        }
    }

    // The WebView serves only bundled assets. Updates use a separate HTTPS client.
    static final class Session extends WebViewClient {
        final Context context;
        final MutableContextWrapper wrapper;
        final WebView web;
        final Handler main = new Handler(Looper.getMainLooper());
        final ExecutorService worker = Executors.newSingleThreadExecutor();
        MainActivity host;
        volatile AudioJob job;
        final Updates updates=new Updates(this);
        final Playback player=new Playback(this);
        boolean loaded, visible, processing;
        void visibility(boolean front){
            visible=front;
            if(loaded)send("background",front?"0":"1");
            if(processing)TranscriptionService.visibility(!front);
        }
        Checkpoint checkpoint;
        @JavascriptInterface public String drafts(){return Checkpoint.list(context.getFilesDir());}
        void startProcessing(String params){
            if(processing)return;
            int initial=0;
            try{
                JSONObject p=new JSONObject(params);
                if(p.optBoolean("resume")){
                    long id=p.getLong("id");
                    checkpoint=Checkpoint.open(context.getFilesDir(),id);
                    params=checkpoint.config();
                    p=new JSONObject(params);
                    initial=(int)(100L*p.getLong("offset")/p.getLong("bytes"));
                    File audio=saved(String.valueOf(id));
                    if(audio.length()<p.getLong("base")+p.getLong("bytes"))throw new IOException();
                    job=new AudioJob(audio,p.getBoolean("mic"));
                    busy=true;
                    keepAwake(true);
                }else if(job!=null&&p.optBoolean("remember")){
                    checkpoint=Checkpoint.create(context.getFilesDir(),p,job);
                    params=checkpoint.config();
                }
            }catch(Exception e){
                send("error","Не удалось открыть или сохранить запись. Проверьте свободное место.");
                return;
            }
            if(processing||job==null)return;
            processing=true;
            TranscriptionService.prepare(this,initial);
            try {
                context.startForegroundService(new Intent(context,TranscriptionService.class).putExtra("params",params));
            }catch(RuntimeException e){endProcessing();send("error","Не удалось запустить службу. Откройте приложение и повторите попытку.");}
        }
        String recorderFolder(){
            String brand = Build.MANUFACTURER.toLowerCase(java.util.Locale.ROOT);
            if(brand.equals("honor")||brand.equals("huawei"))return "primary:Sounds";
            if(brand.equals("xiaomi"))return "primary:MIUI/sound_recorder";
            return "primary:Recordings";
        }
        AudioJob displayed;
        void acceptQuick(){
            if(!loaded||job!=null)return;
            if(QuickService.active!=null){
                AudioJob current=QuickService.active;
                if(displayed!=current){
                    displayed=current;
                    keepAwake(true);
                    send("record","mic");
                    if(current.paused)send("pause","");
                }
                return;
            }
            if(QuickService.pending==null)return;
            displayed=null;
            job=QuickService.pending;
            QuickService.pending=null;
            busy=true;
            keepAwake(true);
            send("quick",String.valueOf(job.output.length()));
        }
        File saved(String id){
            if(!id.matches("[0-9]{1,16}"))throw new IllegalArgumentException();
            return new File(context.getFilesDir(),id+".pcm");
        }
        volatile boolean closed;
        boolean dark;
        String export;

        Session(MainActivity activity) {
            context = activity.getApplicationContext();
            wrapper = new MutableContextWrapper(activity);
            File[] old = context.getCacheDir().listFiles((dir, n) -> n.startsWith("take-") && n.endsWith(".pcm"));
            if (old != null) for (File f : old) {
                AudioJob a=QuickService.active,b=QuickService.pending;
                if((a==null||!f.equals(a.output))&&(b==null||!f.equals(b.output))) f.delete();
            }
            web = new WebView(wrapper);
            dark = context.getSharedPreferences("ui",MODE_PRIVATE).getBoolean("dark",isDark());
            web.setBackgroundColor(dark ? 0xff101010 : 0xfffafafa);
            WebSettings settings = web.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setBlockNetworkLoads(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
            web.setWebViewClient(this);
            web.addJavascriptInterface(this,"Phone");
            web.loadUrl(ORIGIN+"index.html");
        }

        @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r) { return true; }
        @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
            String url = r.getUrl().toString();
            try {
                if (!url.startsWith(ORIGIN)) throw new IOException();
                String file = r.getUrl().getLastPathSegment();
                InputStream stream;
                String type = "application/octet-stream";
                if ("pcm".equals(file)) {
                    AudioJob j = job;
                    if (j == null) throw new IOException();
                    long offset = Long.parseLong(r.getUrl().getQueryParameter("offset"));
                    try (RandomAccessFile src = new RandomAccessFile(j.output,"r")) {
                        if (offset < 0 || offset >= src.length()) throw new IOException();
                        src.seek(offset);
                        byte[] block = new byte[(int)Math.min(160000, src.length()-offset)];
                        src.readFully(block);
                        stream = new ByteArrayInputStream(block);
                    }
                } else {
                    if (file == null || !file.matches("[A-Za-z0-9._-]+")) throw new IOException();
                    stream = context.getAssets().open(file);
                    if (file.endsWith(".gz")) stream = new GZIPInputStream(stream,65536);
                    if (file.endsWith(".js")) type = "application/javascript";
                    if (file.endsWith(".html")) type = "text/html";
                    if (file.endsWith(".css")) type = "text/css";
                    if (file.endsWith(".svg")) type = "image/svg+xml";
                    if (file.endsWith(".woff2")) type = "font/woff2";
                    if (file.endsWith(".ttf")) type = "font/ttf";
                }
                WebResourceResponse response = new WebResourceResponse(type,
                        type.startsWith("text/") || type.endsWith("javascript") ? "UTF-8" : null,stream);
                response.setResponseHeaders(java.util.Collections.singletonMap("Cache-Control","no-store"));
                return response;
            } catch (Exception ex) {
                return new WebResourceResponse("text/plain","UTF-8",404,"Missing",null,null);
            }
        }

        void send(String event,String data) {
            main.post(() -> {
                if (!closed) web.evaluateJavascript("receive("+JSONObject.quote(event)+","+JSONObject.quote(data)+")",null);
            });
        }
        void keepAwake(boolean on) { web.setKeepScreenOn(on); }
        void endProcessing(){
            if(checkpoint!=null){checkpoint.close();checkpoint=null;}
            if(processing){
                processing=false;
                TranscriptionService.detach(this);
                context.stopService(new Intent(context,TranscriptionService.class));
            }
        }
        void cancelJob(){
            endProcessing();
            AudioJob old = job;
            job = null;
            busy=false;
            player.stop();
            if (old != null) {
                old.cancelled = true;
                if(!old.persistent)old.output.delete();
            }
            keepAwake(false);
        }
        void begin(Uri uri) {
            if (closed || job != null) return;
            if(QuickService.active!=null){acceptQuick();return;}
            if(uri==null){host.startForegroundService(new Intent(host,QuickService.class));return;}
            final AudioJob j;
            try { j = new AudioJob(context,false); }
            catch (IOException e) { send("error","Не хватает места для записи."); return; }
            job = j;
            busy=true;
            keepAwake(true);
            send(j.mic ? "record" : "decode","");
            worker.execute(() -> {
                try {
                    j.run(context,uri,new AudioJob.Listener() {
                        public void level(double rms,long samples) {
                            if (!j.cancelled) send("level",rms+","+samples);
                        }
                        public void progress(int value) {
                            if (!j.cancelled) send("progress",String.valueOf(value));
                        }
                    });
                    long size = j.output.length();
                    if (size < 3200) throw new EOFException();
                    String payload=j.mic ? String.valueOf(size) : "["+size+","+Playback.peaks(j)+"]";
                    main.post(() -> { if (job == j) send(j.mic?"ready":"trim",payload); });
                } catch (Exception ex) {
                    String error = ex instanceof AudioJob.NoAudio ? "В файле нет звуковой дорожки." :
                        ex instanceof EOFException ? "Слишком короткая запись." :
                        j.mic ? "Не удалось записать звук. Проверьте микрофон и свободное место." :
                        "Не удалось прочитать аудио. Проверьте формат файла и свободное место.";
                    main.post(() -> { if (job == j) { cancelJob(); send("error",error); } });
                } finally { if (j.cancelled) j.output.delete(); }
            });
        }
        @JavascriptInterface public boolean isDark() {
            return (context.getResources().getConfiguration().uiMode & 0x30) == 0x20;
        }
        void theme(boolean night) {
            dark = night;
            context.getSharedPreferences("ui",MODE_PRIVATE).edit().putBoolean("dark",night).apply();
            int bg = night ? 0xff101010 : 0xfffafafa;
            web.setBackgroundColor(bg);
            ((View)web.getParent()).setBackgroundColor(bg);
            Window window = host.getWindow();
            window.setStatusBarColor(bg);
            window.setNavigationBarColor(bg);
            if (Build.VERSION.SDK_INT >= 30) {
                int bars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                           WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                WindowInsetsController controller = window.getInsetsController();
                if (controller != null) controller.setSystemBarsAppearance(night ? 0 : bars, bars);
            } else window.getDecorView().setSystemUiVisibility(night ? 0 :
                    View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
        @JavascriptInterface public void action(String name,String value) {
            main.post(() -> {
                if (closed || (host == null && !java.util.Arrays.asList("archive","clear","processed","dropDraft","keepAudio").contains(name))) return;
                try {
                    switch (name) {
                        case "support":
                            String link;
                            if ("cloudtips".equals(value)) link="https://pay.cloudtips.ru/p/c5367490";
                            else if ("boosty".equals(value)) link="https://boosty.to/marusikko";
                            else break;
                            host.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(link)));
                            break;
                        case "theme": theme("dark".equals(value)); break;
                        case "haptic":
                            web.performHapticFeedback("tick".equals(value) ? HapticFeedbackConstants.CLOCK_TICK :
                                    HapticFeedbackConstants.VIRTUAL_KEY); break;
                        case "mic":
                            host.startActivity(new Intent(host,QuickActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                            break;
                        case "pause": if(displayed!=null)displayed.paused="1".equals(value);break;
                        case "stop": if(displayed!=null)displayed.stopped=true;break;
                        case "clear":
                            if(displayed!=null){displayed.cancelled=true;displayed=null;}
                            cancelJob();break;
                        case "github": case "check": case "download": case "install":
                            updates.action(name);break;
                        case "loaded": loaded=true;acceptQuick();break;
                        case "processed":
                            endProcessing();
                            break;
                        case "processing":
                            startProcessing(value);
                            if(Build.VERSION.SDK_INT>=33 && visible &&
                                host.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED
                                && !context.getSharedPreferences("ui",MODE_PRIVATE).getBoolean("asked",false)){
                                context.getSharedPreferences("ui",MODE_PRIVATE).edit().putBoolean("asked",true).apply();
                                host.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},14);
                            }
                            break;
                        case "peaks": {
                            File audio=saved(value);
                            worker.execute(()->{
                                try {send("peaks","["+value+","+Playback.peaks(audio,null)+"]");}
                                catch(IOException e){send("toast","Запись недоступна");}
                            });
                            break;
                        }
                        case "listen": {
                            String[] parts=value.split(",");
                            File file=parts[0].equals("0")?job.output:saved(parts[0]);
                            player.play(file,Long.parseLong(parts[1]),Long.parseLong(parts[2]),Long.parseLong(parts[3]));
                            break;
                        }
                        case "quiet":player.stop();break;
                        case "dropDraft": case "keepAudio":
                            new android.util.AtomicFile(Checkpoint.path(context.getFilesDir(),Long.parseLong(value))).delete();
                            if(name.equals("dropDraft"))saved(value).delete();
                            break;
                        case "archive":
                            if(job!=null && job.mic && !job.output.renameTo(saved(value)))send("lost",value);
                            break;
                        case "erase":
                            player.stop();
                            File f=saved(value);
                            if(f.exists()&&!f.delete())send("toast","Не удалось удалить аудио");
                            break;
                        case "recorder":
                            host.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                                .addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
                                .putExtra(Intent.EXTRA_LOCAL_ONLY,true)
                                .putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI,
                                  android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents",recorderFolder())),PICK);
                            break;
                        case "pick":
                            host.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                                .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                                .putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"audio/*","video/*","application/ogg","application/octet-stream"})
                                .putExtra(Intent.EXTRA_LOCAL_ONLY,true),PICK);
                            break;
                        case "copy":
                            context.getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Transcribe_it",value));
                            if (Build.VERSION.SDK_INT < 33) send("toast","Текст скопирован");
                            break;
                        case "save":
                            export = value;
                            host.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                                  .addCategory(Intent.CATEGORY_OPENABLE).setType("text/plain")
                                  .putExtra(Intent.EXTRA_TITLE,"Transcribe_it.txt"),SAVE);
                            break;
                    }
                } catch (Exception e) { send("toast","Действие недоступно на этом устройстве"); }
            });
        }
    }
}
