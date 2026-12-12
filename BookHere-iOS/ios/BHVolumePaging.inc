static char volumeContext;

// One level transition is one page, whether reported by KVO or by the fallback
// sample. Keep the first level through a burst and ignore only our own return
// to it. An opposite press before the first slider write is a real key press.
typedef struct {
    float level;
    float baseline;
    double restoreUntil;
    double lastWrite;
} BHVolumeState;

static int BHVolumeTransition(BHVolumeState *state, float before, float level, double now) {
    if (!isfinite(level) || level < 0 || level > 1) return 0;
    const float epsilon = 0.0005f;
    if (now >= state->restoreUntil) {
        state->restoreUntil = 0;
        state->lastWrite = 0;
    }
    if (state->lastWrite && fabsf(level - state->baseline) <= 0.002f) {
        *state = (BHVolumeState){.level = level};
        return 0;
    }
    float previous = state->level;
    if (fabsf(previous - level) <= epsilon) {
        // A device may omit the KVO callback for our slider write. The next
        // physical press then has the same end level as the preceding one.
        if (!state->lastWrite || now - state->lastWrite < 0.05 ||
            !isfinite(before) || fabsf(before - state->baseline) > epsilon) return 0;
        previous = before;
    }
    if (!state->restoreUntil) state->baseline = previous;
    state->level = level;
    state->restoreUntil = fabsf(level - state->baseline) > epsilon ? now + 1.5 : 0;
    return level > previous ? -1 : 1;
}

static NSArray<NSString *> *currentOutputIDs(AVAudioSession *session) {
    NSMutableArray<NSString *> *ids = [NSMutableArray array];
    for (AVAudioSessionPortDescription *port in session.currentRoute.outputs) {
        [ids addObject:port.UID.length ? port.UID : port.portType];
    }
    return ids;
}

static UISlider *findVolumeSlider(UIView *view) {
    if ([view isKindOfClass:UISlider.class]) return (UISlider *)view;
    for (UIView *child in view.subviews) {
        UISlider *slider = findVolumeSlider(child);
        if (slider) return slider;
    }
    return nil;
}

@interface BHVolumePaging : NSObject <WKScriptMessageHandler>
@property(nonatomic,weak) WKWebView *web;
@property(nonatomic) BOOL requested;
@property(atomic) NSUInteger generation;
- (void)reset;
@end

@implementation BHVolumePaging {
    AVAudioSession *_observedSession;
    MPVolumeView *_volumeView;
    NSArray<NSString *> *_outputIDs;
    dispatch_source_t _watchdog;
    BOOL _interrupted;
    BOOL _servicesLost;
    BOOL _changedCategory;
    BOOL _managedAmbient;
    NSUInteger _startupFailures;
    NSUInteger _revision;
    BHVolumeState _volume;
}

- (instancetype)init {
    self = [super init];
    if (self) {
        NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
        [center addObserver:self selector:@selector(becameActive:) name:UIApplicationDidBecomeActiveNotification object:nil];
        [center addObserver:self selector:@selector(resignedActive:) name:UIApplicationWillResignActiveNotification object:nil];
        [center addObserver:self selector:@selector(audioEvent:) name:AVAudioSessionRouteChangeNotification object:nil];
        [center addObserver:self selector:@selector(audioEvent:) name:AVAudioSessionInterruptionNotification object:nil];
        [center addObserver:self selector:@selector(audioEvent:) name:AVAudioSessionMediaServicesWereLostNotification object:nil];
        [center addObserver:self selector:@selector(audioEvent:) name:AVAudioSessionMediaServicesWereResetNotification object:nil];
    }
    return self;
}

- (BOOL)canObserve {
    return self.requested && !_interrupted && !_servicesLost && self.web &&
           UIApplication.sharedApplication.applicationState == UIApplicationStateActive;
}

- (void)stopObserving {
    self.generation++;
    _revision++;
    if (_watchdog) {
        dispatch_source_cancel(_watchdog);
        _watchdog = nil;
    }
    if (_observedSession) {
        [_observedSession removeObserver:self forKeyPath:@"outputVolume" context:&volumeContext];
        _observedSession = nil;
    }
    [_volumeView removeFromSuperview];
    _volumeView = nil;
    _outputIDs = nil;
    _startupFailures = 0;
    if (!_servicesLost && (_managedAmbient || _changedCategory)) {
        AVAudioSession *session = AVAudioSession.sharedInstance;
        if ([session.category isEqualToString:AVAudioSessionCategoryAmbient]) {
            if (_managedAmbient && !_interrupted) {
                [session setActive:NO withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:nil];
            }
            if (_changedCategory) [session setCategory:AVAudioSessionCategorySoloAmbient error:nil];
        }
    }
    _managedAmbient = NO;
    _changedCategory = NO;
}

- (BOOL)startObserving {
    WKWebView *web = self.web;
    if (!web.window || !web.superview) return NO;
    AVAudioSession *session = AVAudioSession.sharedInstance;
    if ([session.category isEqualToString:AVAudioSessionCategorySoloAmbient]) {
        if (![session setCategory:AVAudioSessionCategoryAmbient error:nil]) return NO;
        _changedCategory = YES;
    }
    if (![session setActive:YES error:nil]) return NO;
    _managedAmbient = [session.category isEqualToString:AVAudioSessionCategoryAmbient];
    _volumeView = [[MPVolumeView alloc] initWithFrame:CGRectMake(CGRectGetMinX(web.frame), CGRectGetMinY(web.frame), 120, 24)];
    _volumeView.userInteractionEnabled = NO;
    _volumeView.accessibilityElementsHidden = YES;
    [web.superview insertSubview:_volumeView belowSubview:web];
    [_volumeView layoutIfNeeded];
    self.generation++;
    _observedSession = session;
    _outputIDs = currentOutputIDs(session);
    _volume = (BHVolumeState){.level = session.outputVolume};
    [session addObserver:self forKeyPath:@"outputVolume"
                 options:NSKeyValueObservingOptionOld | NSKeyValueObservingOptionNew context:&volumeContext];
    return YES;
}

// A route can be empty during activation or while connecting headphones.
// Recheck even without a second route notification. No pending volume write
// may cross from the speaker to headphones, or from one headset to another.
- (BOOL)routeIsStable {
    NSArray *outputs = currentOutputIDs(_observedSession);
    if ([outputs isEqual:_outputIDs]) return outputs.count > 0;
    self.generation++;
    _revision++;
    _outputIDs = outputs;
    _volume = (BHVolumeState){.level = _observedSession.outputVolume};
    return NO;
}

- (void)restoreForRevision:(NSUInteger)revision retry:(BOOL)retry {
    if (_revision != revision || !_volume.restoreUntil || ![self canObserve] ||
        !_volumeView.window || ![self routeIsStable]) return;
    double now = NSProcessInfo.processInfo.systemUptime;
    if (now >= _volume.restoreUntil) return;
    float live = _observedSession.outputVolume;
    if (fabsf(live - _volume.level) > 0.0005f) {
        // Read back a successful write even on routes that omit its KVO echo.
        if (_volume.lastWrite && fabsf(live - _volume.baseline) <= 0.002f)
            _volume = (BHVolumeState){.level = live};
        return;
    }
    UISlider *slider = findVolumeSlider(_volumeView);
    if (slider.enabled) {
        _volume.lastWrite = now;
        [slider setValue:_volume.baseline animated:NO];
        [slider sendActionsForControlEvents:UIControlEventValueChanged | UIControlEventTouchUpInside];
    }
    if (!retry) {
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 140 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
            [self restoreForRevision:revision retry:YES];
        });
    }
}

- (void)consumeLevel:(float)level previous:(float)before {
    int direction = BHVolumeTransition(&_volume, before, level, NSProcessInfo.processInfo.systemUptime);
    if (!direction) return;
    NSString *js = direction < 0 ? @"window.dispatchEvent(new CustomEvent('bookherevolume',{detail:-1}))"
                                : @"window.dispatchEvent(new CustomEvent('bookherevolume',{detail:1}))";
    [self.web evaluateJavaScript:js completionHandler:nil];
    NSUInteger revision = ++_revision;
    if (!_volume.restoreUntil) return;
    // Let the system volume control finish its own update first. Only the most
    // recent key schedules a write, even when several arrive in one run loop.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 35 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        [self restoreForRevision:revision retry:NO];
    });
}

- (void)checkSession {
    if (![self canObserve]) {
        [self stopObserving];
        return;
    }
    if (_observedSession && !_volumeView.window) {
        [self stopObserving];
        [self syncObservation];
        return;
    }
    if (!_observedSession) {
        if ([self startObserving]) _startupFailures = 0;
        else if (++_startupFailures == 8)
            [self.web evaluateJavaScript:@"window.dispatchEvent(new Event('bookherevolumeunavailable'))" completionHandler:nil];
        return;
    }
    if (![self routeIsStable]) return;
    float level = _observedSession.outputVolume;
    if (fabsf(level - _volume.level) <= 0.0005f) return;
    // Give already queued KVO events priority over this fallback sample.
    NSUInteger revision = _revision;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 45 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        if (self->_revision != revision || ![self canObserve] || ![self routeIsStable]) return;
        if (fabsf(self->_observedSession.outputVolume - level) <= 0.0005f)
            [self consumeLevel:level previous:NAN];
    });
}

- (void)syncObservation {
    if (![self canObserve]) {
        [self stopObserving];
        return;
    }
    if (_watchdog) return;
    __weak BHVolumePaging *weakSelf = self;
    _watchdog = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
    dispatch_source_set_timer(_watchdog, dispatch_time(DISPATCH_TIME_NOW, 250 * NSEC_PER_MSEC),
                              250 * NSEC_PER_MSEC, 35 * NSEC_PER_MSEC);
    dispatch_source_set_event_handler(_watchdog, ^{ [weakSelf checkSession]; });
    dispatch_resume(_watchdog);
    [self checkSession];
}

- (void)becameActive:(NSNotification *)note {
    // A suspended app is not guaranteed a matching interruption-end event.
    _interrupted = NO;
    [self syncObservation];
}
- (void)resignedActive:(NSNotification *)note { [self stopObserving]; }
- (void)audioEvent:(NSNotification *)note {
    dispatch_async(dispatch_get_main_queue(), ^{
        if ([note.name isEqual:AVAudioSessionRouteChangeNotification]) {
            if (self->_observedSession) [self routeIsStable];
            return;
        }
        if ([note.name isEqual:AVAudioSessionInterruptionNotification]) {
            self->_interrupted = [note.userInfo[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue] == AVAudioSessionInterruptionTypeBegan;
        } else {
            self->_servicesLost = YES;
            [self stopObserving];
            if ([note.name isEqual:AVAudioSessionMediaServicesWereResetNotification]) {
                self->_servicesLost = NO;
                self->_interrupted = NO;
            }
        }
        [self syncObservation];
    });
}

- (void)reset {
    self.requested = NO;
    [self stopObserving];
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (!message.frameInfo.isMainFrame || ![message.frameInfo.securityOrigin.host isEqual:@"127.0.0.1"] ||
        ![message.body isKindOfClass:NSNumber.class]) return;
    self.web = message.webView;
    self.requested = [message.body boolValue];
    [self syncObservation];
}
- (void)observeValueForKeyPath:(NSString *)path ofObject:(id)object change:(NSDictionary *)change context:(void *)context {
    if (context != &volumeContext) {
        [super observeValueForKeyPath:path ofObject:object change:change context:context];
        return;
    }
    // KVO can arrive on an audio system thread. Defer all session reads, UI
    // work and state transitions to the main queue to avoid re-entering it.
    NSUInteger generation = self.generation;
    NSNumber *oldValue = change[NSKeyValueChangeOldKey], *newValue = change[NSKeyValueChangeNewKey];
    float before = [oldValue isKindOfClass:NSNumber.class] ? oldValue.floatValue : NAN;
    float after = [newValue isKindOfClass:NSNumber.class] ? newValue.floatValue : NAN;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (generation != self.generation || self->_observedSession != object ||
            ![self canObserve] || !self->_volumeView.window || ![self routeIsStable]) return;
        float level = isfinite(after) && after != before ? after : self->_observedSession.outputVolume;
        [self consumeLevel:level previous:before];
    });
}
- (void)dealloc {
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [self stopObserving];
}
@end
