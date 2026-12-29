package ru.local.transcribeit;

import java.io.*;
import java.nio.*;

// PCM16 mono, little-endian. Keep fractional sample phase across codec buffers.
final class Pcm {
    private final OutputStream out;
    private double phase, sum;
    long samples;

    Pcm(OutputStream out) { this.out = out; }

    void append(ByteBuffer buffer, int rate, int channels, int encoding) throws IOException {
        int bytes;
        switch (encoding) {
            case 2: bytes = 2; break; // PCM_16BIT
            case 3: bytes = 1; break;
            case 4: case 22: bytes = 4; break;
            case 21: bytes = 3; break;
            default: throw new IOException("PCM " + encoding);
        }
        if (rate < 4000 || channels < 1 || channels > 64) throw new IOException("Bad audio format");
        buffer.order(ByteOrder.LITTLE_ENDIAN);
        while (buffer.remaining() >= bytes * channels) {
            double frame = 0;
            for (int c = 0; c < channels; ++c) {
                switch (encoding) {
                    case 2: frame += buffer.getShort(); break;
                    case 3: frame += ((buffer.get() & 255) - 128) * 256; break;
                    case 4: frame += buffer.getFloat() * 32768; break;
                    case 21: buffer.get(); frame += buffer.getShort(); break;
                    case 22: frame += buffer.getInt() / 65536.0; break;
                }
            }
            frame /= channels;
            // Each input frame spans 16000 units, one output frame spans 'rate'.
            int remaining = 16000;
            while (remaining > 0) {
                int weight = Math.min(remaining, rate - (int)phase);
                sum += frame * weight;
                remaining -= weight;
                phase += weight;
                if (phase >= rate) {
                    int s = (int)Math.max(-32768, Math.min(32767, Math.round(sum / phase)));
                    out.write(s & 255);
                    out.write(s >> 8);
                    samples++;
                    phase = sum = 0;
                }
            }
        }
    }
}
