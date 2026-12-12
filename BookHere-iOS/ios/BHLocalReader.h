#import <Foundation/Foundation.h>

@interface BHLocalReader : NSObject
@property(atomic) BOOL cancelled;
- (instancetype)initWithPrompt:(NSString *)prompt question:(NSString *)question
                      excerpt:(NSString *)excerpt history:(NSArray *)history shortNote:(BOOL)shortNote;
- (NSDictionary *)generate:(NSString **)error;
@end

