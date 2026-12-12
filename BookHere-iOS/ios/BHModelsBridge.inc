#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import "BHModelStore.h"
#import "BHVoice.h"

typedef void (^BHReply)(id, NSString *);
@interface BHModelsBridge : NSObject <WKScriptMessageHandlerWithReply>
+ (instancetype)shared;
@end
@implementation BHModelsBridge {
    dispatch_queue_t _speech;
    NSMutableDictionary<NSString *,NSString *> *_errors;
    NSString *_installing;
    NSString *_removing;
    BOOL _confirming;
    NSInteger _progress;
    NSUInteger _requests;
}
+ (instancetype)shared {
    static BHModelsBridge *bridge;
    static dispatch_once_t once;
    dispatch_once(&once,^{ bridge = [BHModelsBridge new]; });
    return bridge;
}
- (instancetype)init {
    if ((self=[super init])) {
        _speech=dispatch_queue_create("org.bookhere.offlinevoice", DISPATCH_QUEUE_SERIAL);
        _errors=[NSMutableDictionary new];
    }
    return self;
}
- (NSDictionary *)status {
    NSDictionary *ready=BHModelStatus();
    NSMutableDictionary *result=[NSMutableDictionary new];
    for (NSString *model in ready) {
        BOOL installed=[ready[model] boolValue];
        BOOL busy=[model isEqual:_installing];
        NSString *phase=installed?@"installed":@"available";
        if (busy) phase=_progress<90?@"downloading":((_progress<93 || [model isEqual:@"qwen3"])?@"verifying":@"extracting");
        else if (_errors[model] && !installed) phase=@"failed";
        result[model]=@{@"installed":@(installed),@"phase":phase,@"progress":@(busy?_progress:(installed?100:0)),
                        @"downloadBytes":@(BHModelDownloadBytes(model)),@"error":_errors[model]?:@""};
    }
    return result;
}
- (void)checkRelease:(BHReply)reply {
    NSURL *api=[NSURL URLWithString:@"https://api.github.com/repos/MARS-HX/bookhere/releases?per_page=10"];
    NSURLRequest *request=[NSURLRequest requestWithURL:api cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:20];
    [[NSURLSession.sharedSession dataTaskWithRequest:request completionHandler:^(NSData *data,NSURLResponse *resp,NSError *error){
        NSArray *list=(!error && [(NSHTTPURLResponse *)resp statusCode]==200 && data) ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        NSString *tag=nil;
        if ([list isKindOfClass:NSArray.class]) for (NSDictionary *entry in list) {
            if ([entry isKindOfClass:NSDictionary.class] && ![entry[@"draft"] boolValue] && [entry[@"tag_name"] isKindOfClass:NSString.class]) { tag=entry[@"tag_name"]; break; }
        }
        NSString *notice=[tag isEqual:@"v0.11.13-test"]?@"当前已是作者最新发布版本。":[NSString stringWithFormat:@"作者最新发布：%@。可在作者发布页查看附件。",tag];
        dispatch_async(dispatch_get_main_queue(),^{ if (tag) reply(notice,nil); else reply(nil,@"暂时无法检查更新，请稍后再试。"); });
    }] resume];
}
- (void)confirmDownload:(NSString *)model from:(WKWebView *)web reply:(BHReply)reply {
    UIViewController *presenter = web.window.rootViewController;
    if (!presenter || presenter.presentedViewController || UIApplication.sharedApplication.applicationState != UIApplicationStateActive) {
        reply(nil,@"请回到阅读器后重试。"); return;
    }
    NSString *name = @{@"qwen3":@"Qwen3-0.6B Q4_K_M", @"kokoro":@"Kokoro", @"zipvoice":@"ZipVoice"}[model];
    NSString *source = [model isEqual:@"qwen3"] ? @"ModelScope 或 Hugging Face" : @"GitHub";
    NSString *details = [NSString stringWithFormat:
        @"将从 %@ 下载约 %.0f MB，可能使用蜂窝数据。建议连接 Wi-Fi。可随时取消下载或删除已安装的模型。",
        source, BHModelDownloadBytes(model) / 1000000.0];
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:[NSString stringWithFormat:@"下载 %@？", name]
        message:details preferredStyle:UIAlertControllerStyleAlert];
    _confirming = YES;
    [alert addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel handler:^(UIAlertAction *action) {
        self->_confirming = NO;
        reply(@NO, nil);
    }]];
    [alert addAction:[UIAlertAction actionWithTitle:@"下载" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        self->_confirming = NO;
        self->_installing = [model copy];
        self->_progress = 0;
        [self->_errors removeObjectForKey:model];
        BHInstallModel(model, ^(NSInteger p) { self->_progress = p; }, ^(NSError *error) {
            self->_installing = nil;
            if (error && !([error.domain isEqual:NSURLErrorDomain] && error.code == NSURLErrorCancelled))
                self->_errors[model] = error.localizedDescription;
        });
        reply(@YES, nil);
    }]];
    [presenter presentViewController:alert animated:YES completion:nil];
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message replyHandler:(BHReply)reply {
    WKSecurityOrigin *origin=message.frameInfo.securityOrigin;
    NSURL *page=message.webView.URL;
    if (!message.frameInfo.isMainFrame || ![origin.protocol isEqual:@"http"] || ![origin.host isEqual:@"127.0.0.1"] ||
        ![page.host isEqual:origin.host] || origin.port!=page.port.integerValue || ![message.body isKindOfClass:NSDictionary.class]) {
        reply(nil,@"本地页面连接无效。"); return;
    }
    NSDictionary *msg=message.body;
    NSString *action=msg[@"action"], *model=msg[@"model"];
    if ([action isEqual:@"status"]) { reply([self status],nil); return; }
    if ([action isEqual:@"check-update"]) { [self checkRelease:reply]; return; }
    if ([action isEqual:@"reference"]) {
        NSString *query = msg[@"query"];
        if (![query isKindOfClass:NSString.class] || !query.length || query.length > 120) {
            reply(nil,@"请输入搜索词。");
            return;
        }
        BOOL wiki = [msg[@"service"] isEqual:@"encyclopedia"];
        NSURLComponents *search = [NSURLComponents componentsWithString:wiki
            ? @"https://zh.wikipedia.org/w/index.php" : @"https://www.google.com/search"];
        search.queryItems = @[[NSURLQueryItem queryItemWithName:wiki ? @"search" : @"q" value:query]];
        [UIApplication.sharedApplication openURL:search.URL options:@{} completionHandler:^(BOOL opened) {
            if (opened) reply(@YES,nil);
            else reply(nil,@"无法打开浏览器。");
        }];
        return;
    }
    if ([action isEqual:@"open-release"]) {
        [UIApplication.sharedApplication openURL:[NSURL URLWithString:@"https://github.com/MARS-HX/bookhere/releases"] options:@{} completionHandler:^(BOOL opened){
            if(opened) reply(@YES,nil); else reply(nil,@"无法打开发布页。");
        }]; return;
    }
    if (![model isKindOfClass:NSString.class] || !BHModelDownloadBytes(model)) { reply(nil,@"未知的本机模型。"); return; }
    if ([action isEqual:@"cancel"]) { BHCancelModel(model); reply(@YES,nil); return; }
    if ([action isEqual:@"install"]) {
        if (_confirming || _installing || _removing) {reply(nil,@"请等当前模型操作结束。");return;}
        if ([BHModelStatus()[model] boolValue]) {reply(@YES,nil);return;}
        [self confirmDownload:model from:message.webView reply:reply]; return;
    }
    if ([action isEqual:@"remove"]) {
        if (_confirming || _installing || _removing) {reply(nil,@"请等当前模型操作结束。");return;}
        _removing=[model copy];
        void (^finished)(NSError *)=^(NSError *error){
            self->_removing=nil;
            [self->_errors removeObjectForKey:model];
            if (error) reply(nil,error.localizedDescription); else reply(@YES,nil);
        };
        if ([model isEqual:@"qwen3"]) [BHCompanion.shared removeReadingModel:finished];
        else dispatch_async(_speech,^{
            BHReleaseVoiceEngine(model);
            BHRemoveModel(model,finished);
        });
        return;
    }
    if ([model isEqual:@"qwen3"]) { reply(nil,@"请在阅读伴侣中使用问答模型。"); return; }
    if (![@[@"voices",@"audio",@"profile"] containsObject:action?:@""] || ![BHModelStatus()[model] boolValue] || [model isEqual:_removing]) {
        reply(nil,@"请先下载并安装所选模型。"); return;
    }
    if (_requests>=12) { reply(nil,@"本机语音任务较多，请稍后重试。");return; }
    NSDictionary *body=msg[@"body"]?:@{};
    if (![body isKindOfClass:NSDictionary.class]) {reply(nil,@"语音参数无效。");return;}
    _requests++;
    dispatch_async(_speech,^{ @autoreleasepool {
        NSError *error=nil;
        id value=BHVoiceAction(model,action,body,BHModelDirectory(model).path,&error);
        if ([action isEqual:@"voices"] && [value isKindOfClass:NSArray.class]) value=@{@"voices":value};
        if ([action isEqual:@"audio"] && [value isKindOfClass:NSData.class]) value=@{@"type":@"audio/wav",@"data":[value base64EncodedStringWithOptions:0]};
        dispatch_async(dispatch_get_main_queue(),^{ self->_requests--; if(value && !error) reply(value,nil); else reply(nil,error.localizedDescription?:@"本机语音操作失败。"); });
    }});
}
@end
