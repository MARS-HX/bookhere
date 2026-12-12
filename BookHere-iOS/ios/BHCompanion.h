#import <WebKit/WebKit.h>

@interface BHCompanion : NSObject <WKScriptMessageHandlerWithReply>
+ (instancetype)shared;
- (void)removeReadingModel:(void (^)(NSError *error))done;
@end
