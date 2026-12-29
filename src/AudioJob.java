package ru.local.transcribeit;

import android.content.Context;
import android.media.*;
import android.net.Uri;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.concurrent.TimeUnit;

final class AudioJob {
    final File output;
    volatile boolean cancelled, stopped, paused;
    final boolean mic;
    android.media.projection.MediaProjection projection;
    private AudioRecord playback(){
        AudioPlaybackCaptureConfiguration config=new AudioPlaybackCaptureConfiguration.Builder(projection)
            .addMatchingUsage(AudioAttributes.USAGE_MEDIA).addMatchingUsage(AudioAttributes.USAGE_GAME)
            .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN).build();
        return new AudioRecord.Builder().setAudioPlaybackCaptureConfig(config)
            .setAudioFormat(new AudioFormat.Builder().setSampleRate(16000).setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build()).setBufferSizeInBytes(16384).build();
    }
    static void mix(byte[] mic,byte[] media,int n){
        for(int i=0;i+1<n;i+=2){
            int a=(mic[i]&255)|(mic[i+1]<<8), b=(media[i]&255)|(media[i+1]<<8);
            int sample=Math.max(-32768,Math.min(32767,a+b));
            mic[i]=(byte)sample;mic[i+1]=(byte)(sample>>8);
        }
    }
    interface Listener {
        void level(double rms, long samples);
        void progress(int percent);
    }
    AudioJob(Context context, boolean mic) throws IOException {
        this.mic = mic;
        output = File.createTempFile("take-", ".pcm", context.getCacheDir());
    }

    void run(Context context, Uri uri, Listener listener) throws Exception {
        try (OutputStream out = new BufferedOutputStream(new FileOutputStream(output), 65536)) {
            if (mic) record(out, listener);
            else decode(context, uri, out, listener);
        }
    }

    private void record(OutputStream out, Listener listener) throws Exception {
        int min = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        AudioRecord audio = new AudioRecord(MediaRecorder.AudioSource.MIC, 16000,
                AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, 8192));
        AudioRecord system=null;
        try {
            if(projection!=null)system=playback();
            byte[] media=new byte[1280];
            byte[] data = new byte[1280];
            long samples = 0;
            boolean active = false;
            while (!cancelled && !stopped) {
                if (paused) {
                    if (active) {audio.stop();if(system!=null)system.stop();}
                    active = false;
                    Thread.sleep(25);
                    continue;
                }
                if (!active) {
                    audio.startRecording();
                    if(system!=null)system.startRecording();
                    if (audio.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IOException();
                    active = true;
                }
                int n = audio.read(data, 0, data.length);
                if (n <= 0) throw new IOException("AudioRecord " + n);
                if(system!=null){
                    int nr=system.read(media,0,n,AudioRecord.READ_NON_BLOCKING);
                    if(nr<0)throw new IOException("Playback capture failed");
                    mix(data,media,nr);
                }
                if (paused) continue;
                out.write(data, 0, n);
                samples += n/2;
                double power = 0;
                for (int i=0; i+1<n; i+=2) {
                    int sample = (data[i]&255) | (data[i+1]<<8);
                    power += sample * sample;
                }
                listener.level(Math.sqrt(power / (n/2)) / 32768, samples);
            }
        } finally { audio.release();if(system!=null)system.release(); }
    }

    private void decode(Context context, Uri uri, OutputStream out, Listener listener) throws Exception {
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec decoder = null;
        try {
            extractor.setDataSource(context, uri, null);
            MediaFormat input = null;
            for (int i=0; i<extractor.getTrackCount(); i++) {
                MediaFormat track = extractor.getTrackFormat(i);
                if (track.getString(MediaFormat.KEY_MIME).startsWith("audio/")) {
                    input = track;
                    extractor.selectTrack(i);
                    break;
                }
            }
            if (input == null) throw new NoAudio();
            long duration = input.containsKey(MediaFormat.KEY_DURATION) ? input.getLong(MediaFormat.KEY_DURATION) : -1;
            String mime = input.getString(MediaFormat.KEY_MIME);
            Pcm pcm = new Pcm(out);
            if ("audio/raw".equals(mime)) {
                ByteBuffer raw = ByteBuffer.allocateDirect(1024 * 1024);
                int progress = -1;
                while (!cancelled) {
                    raw.clear();
                    int size = extractor.readSampleData(raw, 0);
                    if (size < 0) break;
                    raw.position(0).limit(size);
                    append(pcm, raw, input);
                    progress = report(duration, pcm.samples, progress, listener);
                    if (!extractor.advance()) break;
                }
                return;
            }
            decoder = MediaCodec.createDecoderByType(mime);
            decoder.configure(input, null, null, 0);
            decoder.start();
            MediaFormat fmt = decoder.getOutputFormat();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean eof = false;
            int progress = -1;
            long last = System.nanoTime();
            while (!cancelled) {
                if (!eof) {
                    int index = decoder.dequeueInputBuffer(5000);
                    if (index >= 0) {
                        ByteBuffer data = decoder.getInputBuffer(index);
                        int count = extractor.readSampleData(data, 0);
                        if (count < 0) {
                            eof = true;
                            decoder.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                        } else {
                            decoder.queueInputBuffer(index, 0, count, extractor.getSampleTime(), 0);
                            extractor.advance();
                        }
                        last = System.nanoTime();
                    }
                }
                int index = decoder.dequeueOutputBuffer(info, 5000);
                if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) fmt = decoder.getOutputFormat();
                if (index >= 0) {
                    if (info.size > 0 && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                        ByteBuffer data = decoder.getOutputBuffer(index);
                        data.position(info.offset).limit(info.offset + info.size);
                        append(pcm, data, fmt);
                        progress = report(duration, pcm.samples, progress, listener);
                    }
                    decoder.releaseOutputBuffer(index, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
                    last = System.nanoTime();
                }
                if (System.nanoTime() - last > TimeUnit.SECONDS.toNanos(20)) throw new IOException("Decoder stalled");
            }
        } finally {
            if (decoder != null) decoder.release();
            extractor.release();
        }
    }
    private static void append(Pcm pcm, ByteBuffer data, MediaFormat format) throws IOException {
        int encoding = format.containsKey(MediaFormat.KEY_PCM_ENCODING)
                ? format.getInteger(MediaFormat.KEY_PCM_ENCODING) : AudioFormat.ENCODING_PCM_16BIT;
        pcm.append(data, format.getInteger(MediaFormat.KEY_SAMPLE_RATE), format.getInteger(MediaFormat.KEY_CHANNEL_COUNT), encoding);
    }
    private static int report(long duration, long samples, int previous, Listener listener) {
        if (duration <= 0) return previous;
        int progress = (int)Math.min(100, samples * 6250L / duration);
        if (progress != previous) listener.progress(progress);
        return progress;
    }
    static final class NoAudio extends IOException {}
}
