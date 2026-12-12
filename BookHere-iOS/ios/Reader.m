#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <AVFAudio/AVAudioSession.h>
#import <MediaPlayer/MPVolumeView.h>
#include <math.h>
#include <arpa/inet.h>
#include <sys/socket.h>
#include <unistd.h>
#include <stdio.h>
#include <stdlib.h>
#include <limits.h>
#include <fcntl.h>

static char logPath[PATH_MAX];
static void checkpoint(const char *stage) {
    if (!logPath[0]) return;
    int fd = open(logPath, O_WRONLY | O_CREAT | O_APPEND | O_NOFOLLOW, 0600);
    if (fd < 0) return;
    (void)write(fd, stage, strlen(stage));
    (void)write(fd, "\n", 1);
    close(fd);
}
static void beginLaunchLog(void) {
    const char *home = getenv("HOME");
    if (!home) return;
    char previous[PATH_MAX];
    if (snprintf(logPath, sizeof(logPath), "%s/Documents/BookHere-startup.txt", home) >= (int)sizeof(logPath)
        || snprintf(previous, sizeof(previous), "%s/Documents/BookHere-previous-startup.txt", home) >= (int)sizeof(previous)) {
        logPath[0] = 0;
        return;
    }
    (void)rename(logPath, previous);
    checkpoint("0.11.13-test Build 8: main");
}


static BOOL sendAll(int fd, const void *bytes, size_t len) {
    const char *pos = bytes;
    while (len) {
        ssize_t n = send(fd, pos, len, 0);
        if (n <= 0) return NO;
        pos += n;
        len -= n;
    }
    return YES;
}

static void serve(int fd, NSString *root, NSSet *files, NSString *host) {
    struct timeval timeout = {5, 0};
    int yes = 1;
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, sizeof(yes));
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout));
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof(timeout));
    char buf[8193] = {0};
    size_t used = 0;
    while (used < sizeof(buf)-1 && !strstr(buf,"\r\n\r\n")) {
        ssize_t n = recv(fd,buf+used,sizeof(buf)-1-used,0);
        if (n <= 0) return;
        used += n;
    }
    NSString *req = [[NSString alloc] initWithBytes:buf length:used encoding:NSISOLatin1StringEncoding];
    NSArray *lines = [req componentsSeparatedByString:@"\r\n"];
    NSArray *args = [lines.firstObject componentsSeparatedByString:@" "];
    BOOL hostOK = NO;
    for (NSString *line in lines) {
        if (!line.length) break;
        if ([line.lowercaseString isEqualToString:host]) hostOK = YES;
    }
    NSString *path = args.count == 3 ? args[1] : nil;
    NSString *key = [path isEqual:@"/"] ? @"index.html" : ([path hasPrefix:@"/"] ? [path substringFromIndex:1] : @"");
    NSData *data = nil;
    if (hostOK && [args.firstObject isEqual:@"GET"] && [files containsObject:key]) {
        data = [NSData dataWithContentsOfFile:[root stringByAppendingPathComponent:key] options:NSDataReadingMappedIfSafe error:nil];
    }
    NSDictionary *types = @{@"html":@"text/html; charset=utf-8", @"css":@"text/css", @"js":@"text/javascript", @"mjs":@"text/javascript", @"wasm":@"application/wasm", @"ttf":@"font/ttf"};
    NSString *header = [NSString stringWithFormat:@"HTTP/1.1 %@\r\nConnection: close\r\nContent-Type: %@\r\nContent-Length: %lu\r\nX-Content-Type-Options: nosniff\r\n\r\n", data ? @"200 OK":@"404 Not Found",types[key.pathExtension] ?: @"application/octet-stream",(unsigned long)data.length];
    if (sendAll(fd,header.UTF8String,strlen(header.UTF8String)) && data) sendAll(fd,data.bytes,data.length);
}

static NSURL *startReader(void) {
    NSString *root = [[NSBundle mainBundle].resourcePath stringByAppendingPathComponent:@"reader"];
    NSArray *paths = [[NSFileManager defaultManager] subpathsAtPath:root];
    if (!paths) return nil;
    NSSet *files = [NSSet setWithArray:paths];
    if (![files containsObject:@"index.html"]) return nil;
    int fd = socket(AF_INET,SOCK_STREAM,0);
    if (fd < 0) return nil;
    int yes = 1;
    setsockopt(fd,SOL_SOCKET,SO_REUSEADDR,&yes,sizeof(yes));
    NSInteger port = [[NSUserDefaults standardUserDefaults] integerForKey:@"readerPort"];
    struct sockaddr_in addr = {.sin_len=sizeof(addr),.sin_family=AF_INET,.sin_port=htons(port),.sin_addr.s_addr=htonl(INADDR_LOOPBACK)};
    socklen_t size = sizeof(addr);
    if (bind(fd,(struct sockaddr *)&addr,size) || listen(fd,16) || getsockname(fd,(struct sockaddr *)&addr,&size)) { close(fd); return nil; }
    port = ntohs(addr.sin_port);
    [[NSUserDefaults standardUserDefaults] setInteger:port forKey:@"readerPort"];
    NSString *authority = [NSString stringWithFormat:@"127.0.0.1:%ld",(long)port];
    NSString *host = [@"host: " stringByAppendingString:authority];
    dispatch_queue_t queue = dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0);
    dispatch_semaphore_t slots = dispatch_semaphore_create(8);
    dispatch_async(queue,^{
        for (;;) {
            dispatch_semaphore_wait(slots,DISPATCH_TIME_FOREVER);
            int client = accept(fd,NULL,NULL);
            if (client < 0) { dispatch_semaphore_signal(slots); if (errno == EINTR) continue; usleep(100000); continue; }
            dispatch_async(queue,^{ @autoreleasepool { serve(client,root,files,host); close(client); dispatch_semaphore_signal(slots); } });
        }
    });
    return [NSURL URLWithString:[NSString stringWithFormat:@"http://%@/",authority]];
}

@interface BHStartupObserver : NSObject <WKScriptMessageHandler>
@end
@implementation BHStartupObserver
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (!message.frameInfo.isMainFrame || ![message.frameInfo.securityOrigin.host isEqual:@"127.0.0.1"]) return;
    if ([message.body isEqual:@"ready"]) checkpoint("bookshelf ready");
    if ([message.body isEqual:@"script-error"]) checkpoint("reader script failed during startup");
    if ([message.body isEqual:@"storage-error"]) checkpoint("book database failed to load");
}
@end

#import "BHVolumePaging.inc"
#import "BHCompanion.h"
#import "BHModelsBridge.inc"

@interface BHReaderController : UIViewController <WKUIDelegate,WKNavigationDelegate>
@property(nonatomic,strong) WKWebView *web;
@property(nonatomic,strong) BHVolumePaging *volumePaging;
@property(nonatomic,strong) NSURL *origin;
@property(nonatomic,strong) UILabel *status;
@property(nonatomic) BOOL started;
@property(nonatomic) BOOL reloaded;
@end
@implementation BHReaderController
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = UIColor.systemBackgroundColor;
    self.status = [[UILabel alloc] initWithFrame:self.view.bounds];
    self.status.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.status.textAlignment = NSTextAlignmentCenter;
    self.status.numberOfLines = 0;
    self.status.text = @"正在打开书架…";
    [self.view addSubview:self.status];
}
- (void)viewDidAppear:(BOOL)animated {
    [super viewDidAppear:animated];
    if (self.started) return;
    self.started = YES;
    dispatch_async(dispatch_get_main_queue(), ^{ [self openReader]; });
}
- (void)openReader {
    checkpoint("starting local library server");
    static NSURL *sharedOrigin;
    if (!sharedOrigin) sharedOrigin = startReader();
    self.origin = sharedOrigin;
    if (!self.origin) {
        checkpoint("local library server unavailable");
        self.status.text = @"本地书架服务启动失败，请关闭应用后重试。";
        return;
    }
    checkpoint("creating WebKit view");
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.allowsInlineMediaPlayback = YES;
    [config.userContentController addScriptMessageHandlerWithReply:BHModelsBridge.shared contentWorld:WKContentWorld.pageWorld name:@"bookHereModels"];
    [config.userContentController addScriptMessageHandlerWithReply:BHCompanion.shared contentWorld:WKContentWorld.pageWorld name:@"bookHereCompanion"];
    self.volumePaging = [BHVolumePaging new];
    [config.userContentController addScriptMessageHandler:self.volumePaging name:@"bookHereVolume"];
    [config.userContentController addScriptMessageHandler:[BHStartupObserver new] name:@"bookHereStartup"];
    self.web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.web.navigationDelegate = self;
    self.web.UIDelegate = self;
    self.web.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:self.web];
    UILayoutGuide *safe = self.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[[self.web.topAnchor constraintEqualToAnchor:safe.topAnchor],[self.web.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor],[self.web.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],[self.web.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor]]];
    checkpoint("loading reader URL");
    [self.web loadRequest:[NSURLRequest requestWithURL:self.origin]];
}
- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))handler {
    NSURL *url=action.request.URL;
    BOOL local=[url.scheme isEqual:self.origin.scheme] && [url.host isEqual:self.origin.host] && [url.port isEqual:self.origin.port];
    handler(local ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)web didStartProvisionalNavigation:(WKNavigation *)navigation {
    [self.volumePaging reset];
}
- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation {
    checkpoint("reader document loaded");

}
- (void)showLoadFailure:(NSError *)error {
    if (error.code == NSURLErrorCancelled && [error.domain isEqualToString:NSURLErrorDomain]) return;
    self.web.hidden = YES;
    self.status.text = [NSString stringWithFormat:@"书架加载失败（%@ %ld）", error.domain, (long)error.code];
    checkpoint("reader navigation failed");
}
- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)nav withError:(NSError *)error { [self showLoadFailure:error]; }
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error { [self showLoadFailure:error]; }
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
    [self.volumePaging reset];
    checkpoint("WebKit content process ended");
    if (self.reloaded) {
        web.hidden = YES;
        self.status.text = @"阅读页面意外关闭，请重新打开应用。";
        return;
    }
    self.reloaded = YES;
    [web loadRequest:[NSURLRequest requestWithURL:self.origin]];
}
- (void)webView:(WKWebView *)web runJavaScriptConfirmPanelWithMessage:(NSString *)message initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))done {
    UIAlertController *alert=[UIAlertController alertControllerWithTitle:@"此书" message:message preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel handler:^(UIAlertAction *a){ done(NO); }]];
    [alert addAction:[UIAlertAction actionWithTitle:@"确定" style:UIAlertActionStyleDefault handler:^(UIAlertAction *a){ done(YES); }]];
    [self presentViewController:alert animated:YES completion:nil];
}
@end
@interface BHSceneDelegate : UIResponder <UIWindowSceneDelegate>
@property(nonatomic,strong) UIWindow *window;
@end
@implementation BHSceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    checkpoint("connecting window scene");
    if (![scene isKindOfClass:UIWindowScene.class]) return;
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = [BHReaderController new];
    [self.window makeKeyAndVisible];
    checkpoint("window visible");
}
@end
@interface BHApplicationDelegate : UIResponder <UIApplicationDelegate>
@end
@implementation BHApplicationDelegate
- (BOOL)application:(UIApplication *)app didFinishLaunchingWithOptions:(NSDictionary *)options {
    checkpoint("UIApplication launched");
    return YES;
}
@end
int main(int argc, char **argv) {
    beginLaunchLog();
    @autoreleasepool { return UIApplicationMain(argc,argv,nil,@"BHApplicationDelegate"); }
}

