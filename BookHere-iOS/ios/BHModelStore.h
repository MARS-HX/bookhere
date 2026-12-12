#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
FOUNDATION_EXPORT NSURL * _Nullable BHModelDirectory(NSString *model);
FOUNDATION_EXPORT int64_t BHModelDownloadBytes(NSString *model);
FOUNDATION_EXPORT NSURL *BHReadingModelURL(void);
FOUNDATION_EXPORT BOOL BHReadingModelReady(void);
FOUNDATION_EXPORT NSDictionary<NSString *, NSNumber *> *BHModelStatus(void);
FOUNDATION_EXPORT void BHInstallModel(NSString *model, void (^progress)(NSInteger), void (^done)(NSError * _Nullable));
FOUNDATION_EXPORT void BHCancelModel(NSString *model);
FOUNDATION_EXPORT void BHRemoveModel(NSString *model, void (^done)(NSError * _Nullable));
NS_ASSUME_NONNULL_END
