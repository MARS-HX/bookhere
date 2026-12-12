#import <Foundation/Foundation.h>
// Run these entry points on the same serial queue. Folder is supplied by the verified model installer.
#ifdef __cplusplus
extern "C" {
#endif
id BHVoiceAction(NSString *model, NSString *action, NSDictionary *body, NSString *modelFolder, NSError **error);
void BHReleaseVoiceEngine(NSString *model);
#ifdef __cplusplus
}
#endif
