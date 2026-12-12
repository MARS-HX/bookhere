#import "BHVoice.h"
#include "c-api.h"
#include <stdint.h>
#include <math.h>
#include <string.h>

static const SherpaOnnxOfflineTts *engine;
static NSString *loadedModel;
static NSString *loadedFolder;

static id fail(NSError **error, NSString *message) {
    if (error) *error = [NSError errorWithDomain:@"BookHereOfflineSpeech" code:1
                                        userInfo:@{NSLocalizedDescriptionKey: message}];
    return nil;
}
static NSString *clean(id value) {
    return [value isKindOfClass:NSString.class]
        ? [value stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet] : @"";
}
static NSDictionary *voice(NSString *key, NSString *label, NSString *group) {
    return @{@"id":key, @"label":label, @"group":group};
}
static NSArray *kokoroVoices(void) {
    return @[voice(@"3",@"音高偏高女声 · zf_001",@"中文女声"), voice(@"4",@"中音区女声 · zf_002",@"中文女声"),
             voice(@"5",@"起伏较大女声 · zf_003",@"中文女声"), voice(@"6",@"起伏较大女声 · zf_004",@"中文女声"),
             voice(@"58",@"中音区男声 · zm_009",@"中文男声"),voice(@"59",@"中音区男声 · zm_010",@"中文男声"),
             voice(@"60",@"低音区男声 · zm_011",@"中文男声"),voice(@"61",@"起伏较大男声 · zm_012",@"中文男声"),
             voice(@"0",@"Maple · 美式女声",@"英文女声"),voice(@"2",@"Vale · 英式女声",@"英文女声")];
}
static NSURL *profilesFolder(void) {
    return [[[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask] firstObject]
            URLByAppendingPathComponent:@"BookHereVoiceProfiles" isDirectory:YES];
}
static NSURL *profileURL(NSString *key) {
    if (key.length != 32 || [key rangeOfCharacterFromSet:[[NSCharacterSet characterSetWithCharactersInString:@"0123456789abcdef"] invertedSet]].location != NSNotFound)
        return nil;
    return [profilesFolder() URLByAppendingPathComponent:[key stringByAppendingString:@".json"]];
}
static NSDictionary *readProfile(NSURL *url) {
    if (!url) return nil;
    NSData *data=[NSData dataWithContentsOfURL:url];
    if (!data || data.length>1100000) return nil;
    id obj=[NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    return [obj isKindOfClass:NSDictionary.class] ? obj : nil;
}
static NSData *decodeReference(NSDictionary *profile) {
    NSString *base64=clean(profile[@"pcm"]);
    if (base64.length>960000 || base64.length<128000) return nil;
    NSData *bytes=[[NSData alloc] initWithBase64EncodedString:base64 options:0];
    if ((bytes.length & 1U) || bytes.length < 96000 || bytes.length > 720000) return nil;
    return bytes;
}
static NSArray *savedVoices(NSError **error) {
    NSURL *folder=profilesFolder();
    if (![NSFileManager.defaultManager fileExistsAtPath:folder.path]) return @[];
    NSArray<NSString *> *names=[NSFileManager.defaultManager contentsOfDirectoryAtPath:folder.path error:error];
    if (!names) return nil;
    NSMutableArray *result=[NSMutableArray array];
    for (NSString *filename in [names sortedArrayUsingSelector:@selector(compare:)]) {
        if (![filename.pathExtension isEqualToString:@"json"]) continue;
        NSString *key=filename.stringByDeletingPathExtension;
        NSDictionary *profile=readProfile(profileURL(key));
        NSString *label=clean(profile[@"name"]);
        if (label.length) [result addObject:voice(key,label,@"手机上的声音")];
    }
    return result;
}
static NSDictionary *editProfile(NSDictionary *body,NSError **error) {
    NSFileManager *fm=NSFileManager.defaultManager;
    if (body[@"remove"]) {
        NSURL *url=profileURL(clean(body[@"remove"]));
        if (!url) return fail(error,@"请选择已保存的音色。");
        if (![fm removeItemAtURL:url error:error]) return nil;
        return @{@"deleted":@YES};
    }
    NSString *name=clean(body[@"name"]), *transcript=clean(body[@"transcript"]);
    if (!name.length || name.length>40 || !transcript.length || transcript.length>200)
        return fail(error,@"请填写音色名称和参考录音的原文。");
    NSData *pcm=decodeReference(body);
    if (!pcm) return fail(error,@"参考录音须为 2–15 秒。");
    BOOL audible=NO;
    const int16_t *samples=(const int16_t *)pcm.bytes;
    for (NSUInteger i=0;i<pcm.length/2;i++) if (abs((int)samples[i])>200) { audible=YES;break; }
    if (!audible) return fail(error,@"参考录音的声音过小。");
    NSString *key=[[NSUUID.UUID.UUIDString lowercaseString] stringByReplacingOccurrencesOfString:@"-" withString:@""];
    NSData *json=[NSJSONSerialization dataWithJSONObject:@{@"name":name,@"transcript":transcript,@"pcm":body[@"pcm"]} options:0 error:error];
    if (!json || ![fm createDirectoryAtURL:profilesFolder() withIntermediateDirectories:YES attributes:nil error:error] ||
        ![json writeToURL:profileURL(key) options:NSDataWritingAtomic error:error]) return nil;
    return voice(key,name,@"手机上的声音");
}
void BHReleaseVoiceEngine(NSString *model) {
    if (engine && (!model || [loadedModel isEqualToString:model])) {
        SherpaOnnxDestroyOfflineTts(engine);
        engine=NULL; loadedModel=nil; loadedFolder=nil;
    }
}
static BOOL loadEngine(NSString *model,NSString *folder,NSError **error) {
    if (!folder.length) { fail(error,@"请先安装所选模型。");return NO; }
    if (engine && [model isEqual:loadedModel] && [folder isEqual:loadedFolder]) return YES;
    BHReleaseVoiceEngine(nil);
    BOOL kokoro=[model isEqual:@"kokoro"];
    NSArray *files=kokoro
        ? @[@"model.int8.onnx",@"voices.bin",@"tokens.txt",@"espeak-ng-data",@"lexicon-us-en.txt",@"lexicon-zh.txt",@"phone-zh.fst",@"date-zh.fst",@"number-zh.fst"]
        : @[@"encoder.int8.onnx",@"decoder.int8.onnx",@"vocos.onnx",@"tokens.txt",@"lexicon.txt",@"espeak-ng-data"];
    __attribute__((objc_precise_lifetime)) NSMutableDictionary<NSString *,NSString *> *paths=[NSMutableDictionary dictionary];
    for (NSString *file in files) {
        NSString *path=[folder stringByAppendingPathComponent:file]; BOOL isDir=NO;
        if (![NSFileManager.defaultManager fileExistsAtPath:path isDirectory:&isDir] || isDir!=[file isEqual:@"espeak-ng-data"]) {
            fail(error,[NSString stringWithFormat:@"模型文件不完整（%@）。请移除后重新安装。",file]);return NO;
        }
        paths[file]=path;
    }
    SherpaOnnxOfflineTtsConfig cfg={};
    cfg.model.num_threads=(int32_t)MIN((NSUInteger)4,NSProcessInfo.processInfo.activeProcessorCount);
    cfg.model.provider="cpu";cfg.max_num_sentences=1;cfg.silence_scale=0.2f;
    if (kokoro) {
        SherpaOnnxOfflineTtsKokoroModelConfig *k=&cfg.model.kokoro;
        k->model=paths[@"model.int8.onnx"].UTF8String;k->voices=paths[@"voices.bin"].UTF8String;
        k->tokens=paths[@"tokens.txt"].UTF8String;k->data_dir=paths[@"espeak-ng-data"].UTF8String;k->length_scale=1;
        paths[@"lexicons"]=[@[paths[@"lexicon-us-en.txt"],paths[@"lexicon-zh.txt"]] componentsJoinedByString:@","];
        paths[@"rules"]=[@[paths[@"phone-zh.fst"],paths[@"date-zh.fst"],paths[@"number-zh.fst"]] componentsJoinedByString:@","];
        k->lexicon=paths[@"lexicons"].UTF8String;cfg.rule_fsts=paths[@"rules"].UTF8String;
    } else {
        SherpaOnnxOfflineTtsZipvoiceModelConfig *z=&cfg.model.zipvoice;
        z->encoder=paths[@"encoder.int8.onnx"].UTF8String;z->decoder=paths[@"decoder.int8.onnx"].UTF8String;
        z->vocoder=paths[@"vocos.onnx"].UTF8String;z->tokens=paths[@"tokens.txt"].UTF8String;
        z->data_dir=paths[@"espeak-ng-data"].UTF8String;z->lexicon=paths[@"lexicon.txt"].UTF8String;
        z->feat_scale=0.1f;z->t_shift=0.5f;z->target_rms=0.1f;z->guidance_scale=1.0f;
    }
    engine=SherpaOnnxCreateOfflineTts(&cfg);
    if (!engine) { fail(error,@"模型初始化失败，请核对安装文件。");return NO; }
    loadedModel=[model copy];loadedFolder=[folder copy];
    return YES;
}
static NSData *wave(const SherpaOnnxGeneratedAudio *audio) {
    if (!audio || !audio->samples || audio->n <= 0 || audio->n > 16000000 || audio->sample_rate < 8000 || audio->sample_rate > 192000) return nil;
    uint32_t size=(uint32_t)audio->n*2, rate=(uint32_t)audio->sample_rate;
    NSMutableData *wav=[NSMutableData dataWithLength:44+size];
    uint8_t *p=(uint8_t *)wav.mutableBytes;
    memcpy(p,"RIFF",4);uint32_t riff=size+36;memcpy(p+4,&riff,4);
    memcpy(p+8,"WAVEfmt ",8);uint32_t fmt=16;memcpy(p+16,&fmt,4);
    uint16_t one=1;memcpy(p+20,&one,2);memcpy(p+22,&one,2);memcpy(p+24,&rate,4);
    uint32_t byteRate=rate*2;memcpy(p+28,&byteRate,4);uint16_t align=2,bits=16;memcpy(p+32,&align,2);memcpy(p+34,&bits,2);
    memcpy(p+36,"data",4);memcpy(p+40,&size,4);
    int16_t *out=(int16_t *)(p+44);
    for (int32_t i=0;i<audio->n;i++) { float x=audio->samples[i];out[i]=(int16_t)lrintf(fmaxf(-1,fminf(x,1)) * 32767); }
    return wav;
}
static NSData *synthesize(NSString *model, NSDictionary *body,NSString *folder,NSError **error) {
    NSString *text=clean(body[@"text"]),*voiceID=clean(body[@"voice"]);
    id speed=body[@"rate"]; float rate=[speed respondsToSelector:@selector(floatValue)] ? [speed floatValue] : 1;
    if (!text.length || text.length>700 || !isfinite(rate) || rate<0.5f || rate>2)
        return fail(error,@"朗读文字或语速无效。");
    SherpaOnnxGenerationConfig generation={};
    generation.speed=rate;generation.silence_scale=0.2f;
    __attribute__((objc_precise_lifetime)) NSMutableData *reference=nil;
    __attribute__((objc_precise_lifetime)) NSString *referenceText=nil;
    if ([model isEqual:@"kokoro"]) {
        if (![[kokoroVoices() valueForKey:@"id"] containsObject:voiceID]) return fail(error,@"请选择有效的 Kokoro 音色。");
        generation.sid=voiceID.intValue;
    } else {
        NSDictionary *profile=readProfile(profileURL(voiceID));
        NSData *pcm=decodeReference(profile);
        referenceText=clean(profile[@"transcript"]);
        if (!pcm || !referenceText.length || referenceText.length>200) return fail(error,@"请先添加参考录音并选择音色。");
        int32_t n=(int32_t)(pcm.length/2);
        reference=[NSMutableData dataWithLength:n*sizeof(float)];
        const int16_t *in=(const int16_t *)pcm.bytes;float *out=(float *)reference.mutableBytes;
        for (int32_t i=0; i<n; i++) out[i]=(float)in[i]/32768.0f;
        generation.reference_audio=out;generation.reference_audio_len=n;generation.reference_sample_rate=24000;
        generation.reference_text=referenceText.UTF8String;generation.num_steps=4;
    }
    if (!loadEngine(model,folder,error)) return nil;
    const SherpaOnnxGeneratedAudio *audio=SherpaOnnxOfflineTtsGenerateWithConfig(engine,text.UTF8String,&generation,NULL,NULL);
    NSData *wav=wave(audio);
    if (audio) SherpaOnnxDestroyOfflineTtsGeneratedAudio(audio);
    if (!wav) return fail(error,@"模型未能生成可播放的音频，请缩短文字后重试。");
    return wav;
}
id BHVoiceAction(NSString *model, NSString *action, NSDictionary *body, NSString *folder, NSError **error) {
    if (!([model isEqual:@"kokoro"] || [model isEqual:@"zipvoice"])) return fail(error,@"未知离线语音模型。");
    try {
        if ([action isEqual:@"voices"]) return [model isEqual:@"kokoro"] ? kokoroVoices() : savedVoices(error);
        if ([action isEqual:@"profile"] && [model isEqual:@"zipvoice"]) return editProfile(body,error);
        if ([action isEqual:@"audio"]) return synthesize(model,body,folder,error);
    } catch (...) {
        return fail(error,@"本地语音引擎未能处理该请求。");
    }
    return fail(error,@"不支持的本地语音操作。");
}
