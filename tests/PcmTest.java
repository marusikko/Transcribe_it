package ru.local.transcribeit;

import java.io.*;
import java.nio.*;
import java.util.Arrays;

public class PcmTest {
    public static void main(String[] args) throws Exception {
        for(int sr : new int[]{8000,16000,22050,44100,48000,96000}) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            Pcm pcm = new Pcm(out);
            for (int base=0; base<sr; base+=317) {
                int n = Math.min(sr-base,317);
                ByteBuffer data = ByteBuffer.allocate(n*4).order(ByteOrder.LITTLE_ENDIAN);
                for (int j=0;j<n;j++) data.putShort((short)3000).putShort((short)-1000);
                pcm.append(data.flip(),sr,2,2);
            }
            assert pcm.samples==16000 : sr;
            ByteBuffer result = ByteBuffer.wrap(out.toByteArray()).order(ByteOrder.LITTLE_ENDIAN);
            while(result.hasRemaining()) assert result.getShort()==1000;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Pcm pcm = new Pcm(out);
        ByteBuffer floats = ByteBuffer.allocate(12).order(ByteOrder.LITTLE_ENDIAN);
        floats.putFloat(1).putFloat(-1).putFloat(0);
        pcm.append(floats.flip(),16000,1,4);
        assert Arrays.equals(out.toByteArray(),new byte[]{-1,127,0,-128,0,0});
        System.out.println("PCM OK");
    }
}
