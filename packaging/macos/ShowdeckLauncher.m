// SHOWDECK — Native macOS Cocoa Launcher.
//
// Solves three macOS UX issues that shell-script .app bundles suffer from:
//   1. Finishes Cocoa launch immediately (zero infinite Dock bounce).
//   2. Clicking the Dock icon or Menu Bar item opens/focuses SHOWDECK in the browser.
//   3. Dock Right-Click -> Quit, Cmd+Q, Menu Bar -> Quit, and in-app "Quit SHOWDECK"
//      all cleanly stop the local bridge server and exit with zero zombie processes.

#import <Cocoa/Cocoa.h>

@interface ShowdeckAppDelegate : NSObject <NSApplicationDelegate>
@property (nonatomic, strong) NSStatusItem *statusItem;
@property (nonatomic, strong) NSTask *bridgeTask;
@property (nonatomic, assign) BOOL quitting;
@end

@implementation ShowdeckAppDelegate

- (NSURL *)studioURL { return [NSURL URLWithString:@"http://127.0.0.1:7777"]; }
- (NSURL *)liveURL   { return [NSURL URLWithString:@"http://127.0.0.1:7777/#/live"]; }
- (NSURL *)statusURL { return [NSURL URLWithString:@"http://127.0.0.1:7777/api/status"]; }

- (BOOL)isBridgeAlive:(NSTimeInterval)timeout {
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    __block BOOL alive = NO;
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[self statusURL]];
    req.timeoutInterval = timeout;
    NSURLSessionDataTask *task = [[NSURLSession sharedSession]
        dataTaskWithRequest:req
          completionHandler:^(NSData *data, NSURLResponse *resp, NSError *err) {
              if (!err && [resp isKindOfClass:[NSHTTPURLResponse class]]) {
                  alive = (((NSHTTPURLResponse *)resp).statusCode == 200);
              }
              dispatch_semaphore_signal(sem);
          }];
    [task resume];
    dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)((timeout + 0.2) * NSEC_PER_SEC)));
    return alive;
}

- (void)setupMainMenu {
    NSMenu *mainMenu = [[NSMenu alloc] init];
    NSMenuItem *appItem = [[NSMenuItem alloc] init];
    [mainMenu addItem:appItem];
    NSMenu *appMenu = [[NSMenu alloc] init];
    [appMenu addItemWithTitle:@"Open SHOWDECK Studio" action:@selector(openStudio:) keyEquivalent:@"o"];
    [appMenu addItem:[NSMenuItem separatorItem]];
    [appMenu addItemWithTitle:@"Quit SHOWDECK" action:@selector(quitApp:) keyEquivalent:@"q"];
    appItem.submenu = appMenu;
    [NSApp setMainMenu:mainMenu];
}

- (void)setupStatusBar {
    NSStatusItem *item = [[NSStatusBar systemStatusBar] statusItemWithLength:NSVariableStatusItemLength];
    if (item.button) {
        NSMutableAttributedString *title = [[NSMutableAttributedString alloc]
            initWithString:@"S"
                attributes:@{ NSFontAttributeName: [NSFont systemFontOfSize:14 weight:NSFontWeightBlack] }];
        NSAttributedString *dot = [[NSAttributedString alloc]
            initWithString:@"."
                attributes:@{
                    NSFontAttributeName: [NSFont systemFontOfSize:16 weight:NSFontWeightBlack],
                    NSForegroundColorAttributeName: [NSColor colorWithRed:0.90 green:0.22 blue:0.27 alpha:1.0]
                }];
        [title appendAttributedString:dot];
        item.button.attributedTitle = title;
        item.button.toolTip = @"SHOWDECK (127.0.0.1:7777)";
    }

    NSMenu *menu = [[NSMenu alloc] init];
    NSMenuItem *hdr = [[NSMenuItem alloc] initWithTitle:@"SHOWDECK · Running on 127.0.0.1:7777"
                                                 action:nil
                                          keyEquivalent:@""];
    hdr.enabled = NO;
    [menu addItem:hdr];
    [menu addItem:[NSMenuItem separatorItem]];

    NSMenuItem *openItem = [[NSMenuItem alloc] initWithTitle:@"Open SHOWDECK Studio"
                                                      action:@selector(openStudio:)
                                               keyEquivalent:@""];
    openItem.target = self;
    [menu addItem:openItem];

    NSMenuItem *liveItem = [[NSMenuItem alloc] initWithTitle:@"Open Live Panel"
                                                      action:@selector(openLivePanel:)
                                               keyEquivalent:@""];
    liveItem.target = self;
    [menu addItem:liveItem];

    [menu addItem:[NSMenuItem separatorItem]];

    NSMenuItem *quitItem = [[NSMenuItem alloc] initWithTitle:@"Quit SHOWDECK"
                                                      action:@selector(quitApp:)
                                               keyEquivalent:@"q"];
    quitItem.target = self;
    [menu addItem:quitItem];

    item.menu = menu;
    self.statusItem = item;
}

- (void)openStudio:(id)sender {
    [[NSWorkspace sharedWorkspace] openURL:[self studioURL]];
}

- (void)openLivePanel:(id)sender {
    [[NSWorkspace sharedWorkspace] openURL:[self liveURL]];
}

- (void)stopBridge {
    NSTask *task = self.bridgeTask;
    if (!task || !task.isRunning) return;
    [task terminate];
    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:1.5];
    while (task.isRunning && [[NSDate date] compare:deadline] == NSOrderedAscending) {
        [NSThread sleepForTimeInterval:0.05];
    }
    if (task.isRunning) {
        kill(task.processIdentifier, SIGKILL);
    }
    self.bridgeTask = nil;
}

- (void)quitApp:(id)sender {
    self.quitting = YES;
    [self stopBridge];
    [NSApp terminate:nil];
}

- (void)startBridge {
    NSBundle *bundle = [NSBundle mainBundle];
    NSString *macOSDir = [bundle.executablePath stringByDeletingLastPathComponent];
    NSString *binPath = [macOSDir stringByAppendingPathComponent:@"showdeck-bin"];
    NSString *uiDir = [bundle.resourcePath stringByAppendingPathComponent:@"ui"];
    NSString *dataDir = [NSHomeDirectory() stringByAppendingPathComponent:@"Library/Application Support/SHOWDECK"];

    [[NSFileManager defaultManager] createDirectoryAtPath:dataDir
                              withIntermediateDirectories:YES
                                               attributes:nil
                                                    error:nil];

    NSTask *task = [[NSTask alloc] init];
    task.executableURL = [NSURL fileURLWithPath:binPath];
    // Launch cleanly without auto-opening a duplicate tab or forcing Mock Mode.
    task.arguments = @[@"--no-open"];

    NSMutableDictionary *env = [NSMutableDictionary dictionaryWithDictionary:[NSProcessInfo processInfo].environment];
    env[@"SHOWDECK_UI_DIR"] = uiDir;
    env[@"SHOWDECK_DATA_DIR"] = dataDir;
    task.environment = env;

    __weak typeof(self) weakSelf = self;
    task.terminationHandler = ^(NSTask *t) {
        dispatch_async(dispatch_get_main_queue(), ^{
            ShowdeckAppDelegate *strongSelf = weakSelf;
            if (!strongSelf || strongSelf.quitting) return;
            // Bridge exited (e.g. user clicked "Quit SHOWDECK" inside the web UI).
            [NSApp terminate:nil];
        });
    };

    NSError *err = nil;
    if (![task launchAndReturnError:&err]) {
        NSAlert *alert = [[NSAlert alloc] init];
        alert.messageText = @"Could not start SHOWDECK";
        alert.informativeText = err ? err.localizedDescription : @"Unknown launch error";
        [alert runModal];
        [NSApp terminate:nil];
        return;
    }
    self.bridgeTask = task;
}

- (void)waitAndOpenBrowser {
    __weak typeof(self) weakSelf = self;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        ShowdeckAppDelegate *strongSelf = weakSelf;
        if (!strongSelf) return;
        for (int i = 0; i < 45; i++) {
            if (strongSelf.quitting) return;
            if ([strongSelf isBridgeAlive:0.25]) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    [[NSWorkspace sharedWorkspace] openURL:[strongSelf studioURL]];
                });
                return;
            }
            [NSThread sleepForTimeInterval:0.12];
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            [[NSWorkspace sharedWorkspace] openURL:[strongSelf studioURL]];
        });
    });
}

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    [self setupMainMenu];
    [self setupStatusBar];

    if ([self isBridgeAlive:0.4]) {
        [[NSWorkspace sharedWorkspace] openURL:[self studioURL]];
        [NSApp terminate:nil];
        return;
    }

    [self startBridge];
    [self waitAndOpenBrowser];
}

- (BOOL)applicationShouldHandleReopen:(NSApplication *)sender hasVisibleWindows:(BOOL)flag {
    [self openStudio:nil];
    return YES;
}

- (void)applicationWillTerminate:(NSNotification *)notification {
    self.quitting = YES;
    [self stopBridge];
}

@end

int main(int argc, const char * argv[]) {
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        ShowdeckAppDelegate *delegate = [[ShowdeckAppDelegate alloc] init];
        app.delegate = delegate;
        [app run];
    }
    return 0;
}
