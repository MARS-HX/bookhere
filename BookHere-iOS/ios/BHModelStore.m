#import "BHModelStore.h"
#import "BHModelTar.h"
#import <CommonCrypto/CommonDigest.h>
#import <bzlib.h>

static NSString *const BHRelease = @"https://github.com/k2-fsa/sherpa-onnx/releases/download/";
static NSString *const BHKokoro = @"kokoro-int8-multi-lang-v1_1";
static NSString *const BHZipVoice = @"sherpa-onnx-zipvoice-distill-int8-zh-en-emilia";
static NSString *const BHKokoroSHA = @"259c9c8bc906d6078e4e0570421885dabb68b539c2f970fcbb890a58eeaf3e9c";
static NSString *const BHZipVoiceSHA = @"77219c8b40f4ee8d73a7f902305ff6c1128ef9b54461c41b4ca6ed890b6c2803";
static NSString *const BHVocosSHA = @"bcb3b970e384161c4d634f0bb9e999ff1c471b34c9bc0b1049a5014065ed3cc0";
static int64_t const kokoroSize = 147052523, zipSize = 109162785, vocosSize = 54157409;
static int64_t const qwenSize = 396705472;
static NSString *const qwenDigest = @"ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a";
static NSString *const qwenFile = @"Qwen3-0.6B-Q4_K_M.gguf";

int64_t BHModelDownloadBytes(NSString *model) {
    if ([model isEqual:@"qwen3"]) return qwenSize;
    if ([model isEqual:@"kokoro"]) return kokoroSize;
    if ([model isEqual:@"zipvoice"]) return zipSize + vocosSize;
    return 0;
}
typedef void (^BHProgress)(NSInteger);
typedef void (^BHDone)(NSError *);

static NSError *BHError(NSString *message) {
    return [NSError errorWithDomain:@"BookHere.Model" code:1 userInfo:@{NSLocalizedDescriptionKey:message}];
}
static NSError *BHCancelled(void) {
    return [NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorCancelled userInfo:@{NSLocalizedDescriptionKey:@"下载已取消"}];
}
static NSURL *BHRoot(void) {
    NSURL *base = [[NSFileManager defaultManager] URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject;
    return [base URLByAppendingPathComponent:@"BookHere/OfflineSpeech" isDirectory:YES];
}
NSURL *BHModelDirectory(NSString *model) {
    if (!BHModelDownloadBytes(model)) return nil;
    return [BHRoot() URLByAppendingPathComponent:model isDirectory:YES];
}
NSURL *BHReadingModelURL(void) {
    return [BHModelDirectory(@"qwen3") URLByAppendingPathComponent:qwenFile];
}
BOOL BHReadingModelReady(void) {
    NSNumber *size = nil;
    [BHReadingModelURL() getResourceValue:&size forKey:NSURLFileSizeKey error:nil];
    return size.longLongValue == qwenSize;
}
static BOOL BHReady(NSString *model) {
    if ([model isEqual:@"qwen3"]) return BHReadingModelReady();
    NSURL *directory = BHModelDirectory(model);
    return directory && [[NSFileManager defaultManager] fileExistsAtPath:[directory URLByAppendingPathComponent:@".ready"].path];
}
NSDictionary<NSString *,NSNumber *> *BHModelStatus(void) {
    return @{@"kokoro":@(BHReady(@"kokoro")), @"zipvoice":@(BHReady(@"zipvoice")),
             @"qwen3":@(BHReadingModelReady())};
}

@interface BHModelJob : NSObject
@property(nonatomic,copy) NSString *model;
@property(nonatomic,copy) BHProgress progress;
@property(atomic) BOOL cancelled;
@property(atomic,strong) NSURLSessionDownloadTask *task;
@property(nonatomic) NSInteger lastProgress;
- (void)percent:(NSInteger)value;
- (NSError *)install;
@end

// The operation stays active until its staging directory has been cleaned. Cancelling a
// running download never starts another network operation or exposes an incomplete model.
static BHModelJob *activeJob;
static void BHFinish(BHDone done, NSError *error) {
    dispatch_async(dispatch_get_main_queue(), ^{ done(error); });
}
@interface BHAssetDownload : NSObject <NSURLSessionDownloadDelegate>
@property(nonatomic,strong) BHModelJob *job;
@property(nonatomic,strong) NSURL *destination;
@property(nonatomic,strong) dispatch_semaphore_t finished;
@property(nonatomic,strong) NSError *error;
@property(nonatomic) int64_t expectedBytes;
@property(nonatomic) NSInteger startPercent, endPercent;
@end

@implementation BHAssetDownload
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completion {
    if (![request.URL.scheme.lowercaseString isEqualToString:@"https"]) {
        self.error=BHError(@"模型下载地址无效"); completion(nil); return;
    }
    completion(request);
}
- (void)URLSession:(NSURLSession *)session downloadTask:(NSURLSessionDownloadTask *)task didWriteData:(int64_t)n totalBytesWritten:(int64_t)written totalBytesExpectedToWrite:(int64_t)expected {
    if (written > self.expectedBytes || self.job.cancelled) {
        self.error = self.job.cancelled ? BHCancelled() : BHError(@"下载大小与官方文件不符");
        [task cancel];
        return;
    }
    [self.job percent:self.startPercent + (self.endPercent-self.startPercent)*written/self.expectedBytes];
}
- (void)URLSession:(NSURLSession *)session downloadTask:(NSURLSessionDownloadTask *)task didFinishDownloadingToURL:(NSURL *)location {
    if (self.error) return;
    NSHTTPURLResponse *http = (NSHTTPURLResponse *)task.response;
    if (self.job.cancelled) { self.error=BHCancelled(); return; }
    if (![http isKindOfClass:NSHTTPURLResponse.class] || http.statusCode != 200) {
        self.error=BHError([NSString stringWithFormat:@"模型下载失败（HTTP %ld）",(long)http.statusCode]); return;
    }
    NSNumber *size=nil;
    [location getResourceValue:&size forKey:NSURLFileSizeKey error:nil];
    if (size.longLongValue != self.expectedBytes) { self.error=BHError(@"下载不完整，请重试"); return; }
    NSError *error=nil;
    if (![[NSFileManager defaultManager] moveItemAtURL:location toURL:self.destination error:&error]) self.error=error;
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    if (!self.error) self.error = self.job.cancelled ? BHCancelled() : error;
    dispatch_semaphore_signal(self.finished);
}
@end

static NSError *BHFetch(BHModelJob *job, NSString *asset, NSURL *dest, int64_t size, NSInteger start, NSInteger end) {
    if (job.cancelled) return BHCancelled();
    BHAssetDownload *delegate = [BHAssetDownload new];
    delegate.job=job; delegate.destination=dest; delegate.expectedBytes=size;
    delegate.startPercent=start; delegate.endPercent=end;
    delegate.finished=dispatch_semaphore_create(0);
    NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    config.timeoutIntervalForRequest=45;
    config.timeoutIntervalForResource=3600;
    config.URLCache=nil;
    config.HTTPCookieStorage=nil;
    NSURLSession *session = [NSURLSession sessionWithConfiguration:config delegate:delegate delegateQueue:nil];
    NSString *address = [asset hasPrefix:@"https://"] ? asset : [BHRelease stringByAppendingString:asset];
    NSURLSessionDownloadTask *task = [session downloadTaskWithURL:[NSURL URLWithString:address]];
    job.task=task;
    [task resume];
    if (job.cancelled) [task cancel];
    dispatch_semaphore_wait(delegate.finished, DISPATCH_TIME_FOREVER);
    [session finishTasksAndInvalidate];
    job.task=nil;
    return delegate.error;
}

static NSError *BHVerify(BHModelJob *job, NSURL *file, NSString *expected) {
    FILE *f = fopen(file.fileSystemRepresentation,"rb");
    if (!f) return BHError(@"无法读取模型包");
    CC_SHA256_CTX digest;
    CC_SHA256_Init(&digest);
    uint8_t chunk[65536], bytes[CC_SHA256_DIGEST_LENGTH];
    size_t n=0;
    while (!job.cancelled && (n=fread(chunk,1,sizeof(chunk),f))>0)
        CC_SHA256_Update(&digest,chunk,(CC_LONG)n);
    BOOL failed=ferror(f)!=0;
    fclose(f);
    if (job.cancelled) return BHCancelled();
    if (failed) return BHError(@"模型文件读取失败");
    CC_SHA256_Final(bytes,&digest);
    char hex[65]={0};
    for (int i=0;i<32;i++) snprintf(hex+2*i,3,"%02x",bytes[i]);
    return [expected isEqualToString:[NSString stringWithUTF8String:hex]] ? nil : BHError(@"模型 SHA-256 校验失败，请重新下载");
}

typedef struct {
    BZFILE *file;
    __unsafe_unretained BHModelJob *job;
    BOOL end;
} BHBzipInput;
static int BHReadExact(void *context, unsigned char *data, size_t size) {
    BHBzipInput *input=context;
    while (size) {
        if (input->end || input->job.cancelled) return -1;
        int err=BZ_OK;
        int read=BZ2_bzRead(&err,input->file,data,(int)size);
        if (read<=0 || (err!=BZ_OK && err!=BZ_STREAM_END)) return -1;
        input->end=(err==BZ_STREAM_END);
        data+=read; size-=(size_t)read;
    }
    return 0;
}
static NSError *BHUnpack(BHModelJob *job, NSURL *archive, NSString *folder, NSURL *stage) {
    FILE *f=fopen(archive.fileSystemRepresentation,"rb");
    if (!f) return BHError(@"无法读取模型包");
    int bzError=BZ_OK;
    BZFILE *bz=BZ2_bzReadOpen(&bzError,f,0,0,NULL,0);
    const char *message="模型包压缩格式无效";
    if (bz && bzError==BZ_OK) {
        BHBzipInput input={bz,job,NO};
        message=BHExtractModelTar(&input,BHReadExact,folder.UTF8String,stage.fileSystemRepresentation);
        BZ2_bzReadClose(&bzError,bz);
    }
    fclose(f);
    if (job.cancelled) return BHCancelled();
    return message ? BHError([NSString stringWithUTF8String:message]) : nil;
}

@implementation BHModelJob
- (NSError *)installReadingModel:(NSURL *)stage {
    NSURL *file = [stage URLByAppendingPathComponent:qwenFile];
    // The two Unsloth repositories publish the same artifact. Only try the
    // second host on a connection failure before any substantial transfer.
    NSString *primary = @"https://modelscope.cn/models/unsloth/Qwen3-0.6B-GGUF/resolve/6091bc857fe0dffa19c581a7ccc7def1b126ff54/Qwen3-0.6B-Q4_K_M.gguf";
    NSString *mirror = @"https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf";
    NSError *error = BHFetch(self, primary, file, qwenSize, 0, 90);
    if (error && !self.cancelled && self.lastProgress < 1 &&
        ![NSFileManager.defaultManager fileExistsAtPath:file.path]) {
        error = BHFetch(self, mirror, file, qwenSize, 0, 90);
    }
    if (error) return error;
    [self percent:91];
    error = BHVerify(self, file, qwenDigest);
    if (error) return error;
    [self percent:99];
    NSFileManager *fm = NSFileManager.defaultManager;
    NSURL *folder = BHModelDirectory(self.model);
    if (![fm createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:nil error:&error]) return error;
    @synchronized (BHModelJob.class) {
        if (self.cancelled) return BHCancelled();
        NSURL *target = BHReadingModelURL();
        if ([fm fileExistsAtPath:target.path]) {
            if (![fm replaceItemAtURL:target withItemAtURL:file backupItemName:nil options:0 resultingItemURL:nil error:&error])
                return error;
        } else if (![fm moveItemAtURL:file toURL:target error:&error]) return error;
    }
    [self percent:100];
    return nil;
}
- (void)percent:(NSInteger)value {
    if (value==self.lastProgress) return;
    self.lastProgress=value;
    BHProgress block=self.progress;
    if(block) dispatch_async(dispatch_get_main_queue(), ^{ block(value); });
}
- (NSError *)prepareAndInstall:(NSURL *)stage {
    NSFileManager *fm=NSFileManager.defaultManager;
    BOOL kokoro=[self.model isEqualToString:@"kokoro"];
    NSString *folder=kokoro ? BHKokoro : BHZipVoice;
    NSURL *archive=[stage URLByAppendingPathComponent:@"package.tar.bz2"];
    NSString *asset=[NSString stringWithFormat:@"tts-models/%@.tar.bz2",folder];
    NSError *error=BHFetch(self,asset,archive,kokoro?kokoroSize:zipSize,0,kokoro?89:59);
    if(error) return error;
    NSURL *vocoder=[stage URLByAppendingPathComponent:@"vocos.onnx"];
    if(!kokoro) {
        error=BHFetch(self,@"vocoder-models/vocos_24khz.onnx",vocoder,vocosSize,59,89);
        if(error) return error;
    }
    [self percent:90];
    error=BHVerify(self,archive,kokoro?BHKokoroSHA:BHZipVoiceSHA);
    if(!error && !kokoro) error=BHVerify(self,vocoder,BHVocosSHA);
    if(error) return error;
    [self percent:93];
    error=BHUnpack(self,archive,folder,stage);
    if(error) return error;
    NSURL *content=[stage URLByAppendingPathComponent:folder isDirectory:YES];
    if(!kokoro && ![fm moveItemAtURL:vocoder toURL:[content URLByAppendingPathComponent:@"vocos.onnx"] error:&error]) return error;
    NSArray *needed=kokoro ? @[@"model.int8.onnx",@"voices.bin",@"tokens.txt",@"lexicon-us-en.txt",@"lexicon-zh.txt",@"date-zh.fst",@"phone-zh.fst",@"number-zh.fst"] : @[@"encoder.int8.onnx",@"decoder.int8.onnx",@"tokens.txt",@"lexicon.txt",@"vocos.onnx"];
    for(NSString *name in [needed arrayByAddingObject:@"espeak-ng-data/phondata"]) {
        NSNumber *size=nil, *isFile=nil;
        NSURL *part=[content URLByAppendingPathComponent:name];
        [part getResourceValue:&size forKey:NSURLFileSizeKey error:nil];
        [part getResourceValue:&isFile forKey:NSURLIsRegularFileKey error:nil];
        if(!isFile.boolValue || !size.longLongValue) return BHError([NSString stringWithFormat:@"模型包缺少 %@",name]);
    }
    if (![[NSData data] writeToURL:[content URLByAppendingPathComponent:@".ready"] options:NSDataWritingAtomic error:&error]) return error;
    [self percent:99];
    @synchronized (BHModelJob.class) {
        if(self.cancelled) return BHCancelled();
        if(![fm moveItemAtURL:content toURL:BHModelDirectory(self.model) error:&error]) return error;
    }
    [self percent:100];
    return nil;
}
- (NSError *)install {
    if(BHReady(self.model)) return nil;
    NSFileManager *fm=NSFileManager.defaultManager;
    NSURL *root=BHRoot();
    NSError *error=nil;
    if(![fm createDirectoryAtURL:root withIntermediateDirectories:YES attributes:nil error:&error]) return error;
    if(![root setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:&error]) return error;
    NSArray *children=[fm contentsOfDirectoryAtURL:root includingPropertiesForKeys:nil options:0 error:&error];
    if(!children) return error;
    for(NSURL *child in children)
        if([child.lastPathComponent hasPrefix:@".install-"] || [child.lastPathComponent hasPrefix:@".removed-"])
            [fm removeItemAtURL:child error:nil];
    NSNumber *space=nil;
    [root getResourceValue:&space forKey:NSURLVolumeAvailableCapacityForImportantUsageKey error:nil];
    // The download and the extracted model coexist temporarily. Reject only
    // certain failures up front; the file writer reports actual ENOSPC later.
    int64_t downloadSize = BHModelDownloadBytes(self.model);
    if(space && space.longLongValue < downloadSize) return BHError(@"可用空间少于所选模型的下载大小，请释放空间后重试");
    NSURL *stage=[root URLByAppendingPathComponent:[@".install-" stringByAppendingString:NSUUID.UUID.UUIDString] isDirectory:YES];
    if(![fm createDirectoryAtURL:stage withIntermediateDirectories:NO attributes:nil error:&error]) return error;
    error=[self.model isEqual:@"qwen3"] ? [self installReadingModel:stage] : [self prepareAndInstall:stage];
    [fm removeItemAtURL:stage error:nil];
    return error;
}
@end

void BHInstallModel(NSString *model, BHProgress progress, BHDone done) {
    if (!BHModelDirectory(model)) { BHFinish(done,BHError(@"未知模型")); return; }
    BHModelJob *job=[BHModelJob new];
    job.model=model; job.progress=progress; job.lastProgress=-1;
    @synchronized (BHModelJob.class) {
        if(activeJob) { BHFinish(done,BHError(@"已有模型操作正在进行")); return; }
        activeJob=job;
    }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0), ^{
        [job percent:0];
        NSError *error=[job install];
        @synchronized (BHModelJob.class) { activeJob=nil; }
        BHFinish(done,error);
    });
}
void BHCancelModel(NSString *model) {
    @synchronized (BHModelJob.class) {
        if([activeJob.model isEqualToString:model]) {
            activeJob.cancelled=YES;
            [activeJob.task cancel];
        }
    }
}
void BHRemoveModel(NSString *model, BHDone done) {
    NSURL *path=BHModelDirectory(model);
    if(!path) { BHFinish(done,BHError(@"未知模型")); return; }
    BHModelJob *job=[BHModelJob new];
    @synchronized (BHModelJob.class) {
        if(activeJob) { BHFinish(done,BHError(@"已有模型操作正在进行")); return; }
        activeJob=job;
    }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0), ^{
        NSFileManager *fm=NSFileManager.defaultManager;
        NSError *error=nil;
        if([fm fileExistsAtPath:path.path]) {
            NSURL *trash=[BHRoot() URLByAppendingPathComponent:[@".removed-" stringByAppendingString:NSUUID.UUID.UUIDString]];
            if([fm moveItemAtURL:path toURL:trash error:&error])
                [fm removeItemAtURL:trash error:&error];
        }
        @synchronized (BHModelJob.class) { activeJob=nil; }
        BHFinish(done,error);
    });
}
