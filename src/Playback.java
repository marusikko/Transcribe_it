package ru.local.transcribeit;

import android.media.*;
import java.io.*;
import java.util.Arrays;

final class Playback {
    private final MainActivity.Session session;
    private volatile int generation;
    Playback(MainActivity.Session session){this.session=session;}
    void stop(){generation++;}
    void play(File file,long start,long end,long request) {
        final int token=++generation;
        new Thread(()->{
            AudioTrack track=null;
            try(RandomAccessFile source=new RandomAccessFile(file,"r")){
                long from=start*32, remaining=Math.min(source.length(),end*32)-from;
                source.seek(from);
                int capacity=Math.max(4096,AudioTrack.getMinBufferSize(16000,AudioFormat.CHANNEL_OUT_MONO,AudioFormat.ENCODING_PCM_16BIT));
                track=new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                    .setAudioFormat(new AudioFormat.Builder().setSampleRate(16000).setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build()).setBufferSizeInBytes(capacity).build();
                track.play();
                byte[] data=new byte[1280];
                long written=0;
                while(generation==token && remaining>0){
                    int n=source.read(data,0,(int)Math.min(data.length,remaining));
                    if(n<1)break;
                    int count=track.write(data,0,n);
                    if(count!=n)throw new IOException();
                    written+=count;remaining-=count;
                    if(generation==token)session.send("position",request+","+(start+Integer.toUnsignedLong(track.getPlaybackHeadPosition())/16));
                }
                while(generation==token && Integer.toUnsignedLong(track.getPlaybackHeadPosition())<written/2)Thread.sleep(20);
            } catch(Exception e){if(generation==token)session.send("toast","Не удалось воспроизвести запись");}
            finally{
                if(track!=null){try{track.pause();track.flush();}catch(Exception ignored){}track.release();}
                if(generation==token)session.send("ended",String.valueOf(request));
            }
        },"PCM preview").start();
    }
    static String peaks(AudioJob job) throws IOException {
        return peaks(job.output,job);
    }
    static String peaks(File file,AudioJob job) throws IOException {
        int[] peaks=new int[108], counts=new int[peaks.length];
        double[] energy=new double[peaks.length];
        byte[] buf=new byte[65536];
        long size=file.length(),offset=0;
        try(InputStream in=new FileInputStream(file)){
            for(int n;(job==null||!job.cancelled) && (n=in.read(buf))>0;offset+=n){
                for(int i=0;i+1<n;i+=2){
                    int bin=(int)((offset+i)*peaks.length/size);
                    int value=Math.abs((buf[i]&255)|(buf[i+1]<<8));
                    energy[bin]+=(double)value*value;
                    counts[bin]++;
                }
            }
        }
        for(int i=0;i<peaks.length;i++)
            peaks[i]=(int)Math.sqrt(energy[i]/Math.max(1,counts[i]));
        return Arrays.toString(peaks);
    }
}
