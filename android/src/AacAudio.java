package local.bookhere.mobile;

import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

final class AacAudio {
    private static final int[] SAMPLE_RATES = {96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000};

    static byte[] encode(float[] audio, int rate) throws Exception {
        if (audio.length == 0) throw new IllegalStateException("没有生成可播放的音频。");
        int index = 0;
        while (index < SAMPLE_RATES.length && SAMPLE_RATES[index] != rate) index++;
        if (index == SAMPLE_RATES.length) throw new IllegalArgumentException("音频采样率无效。");
        MediaFormat format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1);
        format.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
        format.setInteger(MediaFormat.KEY_BIT_RATE, 40000);
        MediaCodec codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
        try {
            codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            codec.start();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            ByteArrayOutputStream result = new ByteArrayOutputStream();
            int offset = 0, stalled = 0;
            boolean inputDone = false;
            while (stalled < 600) {
                boolean progressed = false;
                if (!inputDone) {
                    int slot = codec.dequeueInputBuffer(5000);
                    if (slot >= 0) {
                        ByteBuffer input = codec.getInputBuffer(slot).order(ByteOrder.LITTLE_ENDIAN);
                        input.clear();
                        int count = Math.min(audio.length - offset, input.remaining() / 2);
                        for (int i = 0; i < count; i++) {
                            input.putShort((short) Math.round(Math.max(-1f, Math.min(1f, audio[offset + i])) * 32767));
                        }
                        inputDone = offset + count == audio.length;
                        codec.queueInputBuffer(slot, 0, count * 2, offset * 1000000L / rate,
                            inputDone ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0);
                        offset += count;
                        progressed = true;
                    }
                }
                int output = codec.dequeueOutputBuffer(info, 5000);
                if (output >= 0) {
                    if (info.size > 0 && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                        writeHeader(result, info.size + 7, index);
                        byte[] frame = new byte[info.size];
                        ByteBuffer payload = codec.getOutputBuffer(output);
                        payload.position(info.offset);
                        payload.get(frame);
                        result.write(frame);
                    }
                    codec.releaseOutputBuffer(output, false);
                    progressed = true;
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0 && result.size() > 0) return result.toByteArray();
                }
                stalled = progressed ? 0 : stalled + 1;
            }
            throw new IllegalStateException("音频压缩失败。");
        } finally { codec.release(); }
    }

    private static void writeHeader(ByteArrayOutputStream output, int length, int sampleRateIndex) {
        output.write(0xff);
        output.write(0xf1);
        output.write(0x40 | sampleRateIndex << 2);
        output.write(0x40 | (length >> 11) & 3);
        output.write((length >> 3) & 255);
        output.write(((length & 7) << 5) | 0x1f);
        output.write(0xfc);
    }
}
