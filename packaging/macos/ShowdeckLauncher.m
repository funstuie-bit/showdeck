// SHOWDECK — Native macOS Desktop Window App (Cocoa + WKWebView).
//
// Runs the local SHOWDECK bridge (127.0.0.1:<port>, default 7777) inside a real
// native macOS window with full multi-window support (e.g. pop-out Creator
// Monitor on a second screen!).
//
// Lifecycle guarantees:
//   - Zero Dock bounce (native NSApplication + NSWindow).
//   - Clicking the Dock icon brings SHOWDECK to the front immediately.
//   - Closing the main SHOWDECK window, Cmd+Q, Dock -> Quit, Menu Bar -> Quit,
//     or clicking "Quit SHOWDECK" in the UI ALL close every window and cleanly
//     shut down the local server — zero leftover browser tabs, zero zombies.

#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

static NSInteger const kDefaultPort = 7777;

@interface ShowdeckAppDelegate : NSObject <NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate, WKScriptMessageHandler>
@property (nonatomic, strong) NSWindow *mainWindow;
@property (nonatomic, strong) WKWebView *mainWebView;
@property (nonatomic, strong) NSMutableArray<NSWindow *> *popupWindows;
@property (nonatomic, strong) NSStatusItem *statusItem;
@property (nonatomic, strong) NSTask *bridgeTask;
@property (nonatomic, assign) NSInteger port;
@property (nonatomic, assign) BOOL quitting;
@end

@implementation ShowdeckAppDelegate

- (instancetype)init {
    self = [super init];
    if (self) {
        _popupWindows = [NSMutableArray array];
        _port = [self resolveConfiguredPort];
    }
    return self;
}

- (NSString *)dataDirPath {
    return [NSHomeDirectory() stringByAppendingPathComponent:@"Library/Application Support/SHOWDECK"];
}

- (NSInteger)resolveConfiguredPort {
    NSString *confPath = [[self dataDirPath] stringByAppendingPathComponent:@"showdeck.conf"];
    NSString *raw = [NSString stringWithContentsOfFile:confPath encoding:NSUTF8StringEncoding error:nil];
    if (!raw.length) return kDefaultPort;

    NSCharacterSet *ws = [NSCharacterSet whitespaceAndNewlineCharacterSet];
    NSCharacterSet *quotes = [NSCharacterSet characterSetWithCharactersInString:@"\"'"];
    NSInteger resolved = kDefaultPort;
    for (NSString *line in [raw componentsSeparatedByCharactersInSet:[NSCharacterSet newlineCharacterSet]]) {
        NSString *trimmed = [line stringByTrimmingCharactersInSet:ws];
        if (!trimmed.length || [trimmed hasPrefix:@"#"]) continue;
        NSRange eq = [trimmed rangeOfString:@"="];
        if (eq.location == NSNotFound) continue;
        NSString *key = [[[trimmed substringToIndex:eq.location] stringByTrimmingCharactersInSet:ws] lowercaseString];
        if (![key isEqualToString:@"port"]) continue;
        NSString *val = [[[trimmed substringFromIndex:eq.location + 1] stringByTrimmingCharactersInSet:ws] stringByTrimmingCharactersInSet:quotes];
        NSScanner *scanner = [NSScanner scannerWithString:val];
        NSInteger parsed = 0;
        if ([scanner scanInteger:&parsed] && scanner.isAtEnd && parsed >= 1 && parsed <= 65535) {
            resolved = parsed;
        }
    }
    return resolved;
}

- (NSString *)studioURL {
    return [NSString stringWithFormat:@"http://127.0.0.1:%ld", (long)self.port];
}

- (NSString *)monitorURL {
    return [NSString stringWithFormat:@"http://127.0.0.1:%ld/#/monitor", (long)self.port];
}

- (NSString *)statusURL {
    return [NSString stringWithFormat:@"http://127.0.0.1:%ld/api/status", (long)self.port];
}

- (BOOL)isBridgeAlive:(NSTimeInterval)timeout {
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    __block BOOL alive = NO;
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:[self statusURL]]];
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

- (WKWebViewConfiguration *)makeWebConfig {
    WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
    cfg.preferences.javaScriptCanOpenWindowsAutomatically = YES;

    WKUserContentController *ucc = [[WKUserContentController alloc] init];
    [ucc addScriptMessageHandler:self name:@"showdeck"];
    NSString *bridgeJS =
        @"(function(){"
        @"  var seq = 0, pending = {};"
        @"  window.__showdeckResolveSave = function(id, res) {"
        @"    var fn = pending[id]; if (!fn) return; delete pending[id]; fn(res);"
        @"  };"
        @"  window.__showdeckNative = {"
        @"    macos: true,"
        @"    setAlwaysOnTop: function(flag) {"
        @"      try { window.webkit.messageHandlers.showdeck.postMessage({ action: 'setAlwaysOnTop', value: Boolean(flag) }); return true; } catch (e) { return false; }"
        @"    },"
        @"    saveTextFile: function(filename, content) {"
        @"      return new Promise(function(resolve) {"
        @"        var id = ++seq;"
        @"        pending[id] = resolve;"
        @"        try {"
        @"          window.webkit.messageHandlers.showdeck.postMessage({ action: 'saveTextFile', requestId: id, filename: String(filename || 'showdeck-backup.json'), content: String(content || '') });"
        @"        } catch (e) {"
        @"          delete pending[id];"
        @"          resolve({ ok: false, error: String(e && e.message ? e.message : e) });"
        @"        }"
        @"      });"
        @"    }"
        @"  };"
        @"})();";
    WKUserScript *script = [[WKUserScript alloc] initWithSource:bridgeJS
                                                  injectionTime:WKUserScriptInjectionTimeAtDocumentStart
                                               forMainFrameOnly:YES];
    [ucc addUserScript:script];
    cfg.userContentController = ucc;
    return cfg;
}

- (NSWindow *)createWindowWithTitle:(NSString *)title
                               rect:(NSRect)rect
                             config:(WKWebViewConfiguration *)cfg
                             outWeb:(WKWebView **)outWeb {
    NSWindowStyleMask style = NSWindowStyleMaskTitled |
                              NSWindowStyleMaskClosable |
                              NSWindowStyleMaskMiniaturizable |
                              NSWindowStyleMaskResizable;
    NSWindow *win = [[NSWindow alloc] initWithContentRect:rect
                                                styleMask:style
                                                  backing:NSBackingStoreBuffered
                                                    defer:NO];
    win.title = title;
    win.backgroundColor = [NSColor colorWithRed:0.078 green:0.094 blue:0.133 alpha:1.0];
    win.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    win.titlebarAppearsTransparent = NO;
    win.releasedWhenClosed = NO;
    win.delegate = self;

    WKWebView *wv = [[WKWebView alloc] initWithFrame:win.contentView.bounds configuration:cfg];
    wv.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    wv.UIDelegate = self;
    wv.navigationDelegate = self;
    [wv setValue:@NO forKey:@"drawsBackground"];
    [win.contentView addSubview:wv];

    if (outWeb) *outWeb = wv;
    return win;
}

- (void)setupMainMenu {
    NSMenu *mainMenu = [[NSMenu alloc] init];

    NSMenuItem *appItem = [[NSMenuItem alloc] init];
    [mainMenu addItem:appItem];
    NSMenu *appMenu = [[NSMenu alloc] init];
    [appMenu addItemWithTitle:@"About SHOWDECK" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
    [appMenu addItem:[NSMenuItem separatorItem]];
    [appMenu addItemWithTitle:@"Hide SHOWDECK" action:@selector(hide:) keyEquivalent:@"h"];
    [appMenu addItem:[NSMenuItem separatorItem]];
    NSMenuItem *qItem = [[NSMenuItem alloc] initWithTitle:@"Quit SHOWDECK" action:@selector(quitApp:) keyEquivalent:@"q"];
    qItem.target = self;
    [appMenu addItem:qItem];
    appItem.submenu = appMenu;

    // Edit menu (enables Cmd+C / Cmd+V / Cmd+X / Cmd+A inside WKWebView inputs!)
    NSMenuItem *editItem = [[NSMenuItem alloc] init];
    [mainMenu addItem:editItem];
    NSMenu *editMenu = [[NSMenu alloc] initWithTitle:@"Edit"];
    [editMenu addItemWithTitle:@"Undo" action:@selector(undo:) keyEquivalent:@"z"];
    [editMenu addItemWithTitle:@"Redo" action:@selector(redo:) keyEquivalent:@"Z"];
    [editMenu addItem:[NSMenuItem separatorItem]];
    [editMenu addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"];
    [editMenu addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
    [editMenu addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
    [editMenu addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];
    editItem.submenu = editMenu;

    NSMenuItem *winItem = [[NSMenuItem alloc] init];
    [mainMenu addItem:winItem];
    NSMenu *winMenu = [[NSMenu alloc] initWithTitle:@"Window"];
    NSMenuItem *monItem = [[NSMenuItem alloc] initWithTitle:@"Open Creator Monitor"
                                                     action:@selector(openCreatorMonitor:)
                                              keyEquivalent:@"m"];
    monItem.target = self;
    [winMenu addItem:monItem];
    NSMenuItem *floatItem = [[NSMenuItem alloc] initWithTitle:@"Toggle Float on Top"
                                                       action:@selector(toggleActiveWindowFloat:)
                                                keyEquivalent:@"P"];
    floatItem.target = self;
    [winMenu addItem:floatItem];
    NSMenuItem *reloadItem = [[NSMenuItem alloc] initWithTitle:@"Reload Window"
                                                        action:@selector(reloadActiveWindow:)
                                                 keyEquivalent:@"r"];
    reloadItem.target = self;
    [winMenu addItem:reloadItem];
    [winMenu addItem:[NSMenuItem separatorItem]];
    [winMenu addItemWithTitle:@"Close Window" action:@selector(performClose:) keyEquivalent:@"w"];
    [winMenu addItemWithTitle:@"Minimize" action:@selector(performMiniaturize:) keyEquivalent:@""];
    winItem.submenu = winMenu;

    [NSApp setMainMenu:mainMenu];
    [NSApp setWindowsMenu:winMenu];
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
        item.button.toolTip = [NSString stringWithFormat:@"SHOWDECK (127.0.0.1:%ld)", (long)self.port];
    }

    NSMenu *menu = [[NSMenu alloc] init];
    NSMenuItem *showItem = [[NSMenuItem alloc] initWithTitle:@"Show SHOWDECK Window"
                                                      action:@selector(focusMainWindow:)
                                               keyEquivalent:@""];
    showItem.target = self;
    [menu addItem:showItem];

    NSMenuItem *monItem = [[NSMenuItem alloc] initWithTitle:@"Open Creator Monitor (2nd Screen)"
                                                     action:@selector(openCreatorMonitor:)
                                              keyEquivalent:@""];
    monItem.target = self;
    [menu addItem:monItem];

    [menu addItem:[NSMenuItem separatorItem]];

    NSMenuItem *extItem = [[NSMenuItem alloc] initWithTitle:@"Open in External Browser"
                                                     action:@selector(openInExternalBrowser:)
                                              keyEquivalent:@""];
    extItem.target = self;
    [menu addItem:extItem];

    [menu addItem:[NSMenuItem separatorItem]];

    NSMenuItem *quitItem = [[NSMenuItem alloc] initWithTitle:@"Quit SHOWDECK"
                                                      action:@selector(quitApp:)
                                               keyEquivalent:@"q"];
    quitItem.target = self;
    [menu addItem:quitItem];

    item.menu = menu;
    self.statusItem = item;
}

- (void)focusMainWindow:(id)sender {
    [NSApp activateIgnoringOtherApps:YES];
    [self.mainWindow makeKeyAndOrderFront:nil];
}

- (void)openCreatorMonitor:(id)sender {
    for (NSWindow *w in self.popupWindows) {
        if ([w.title containsString:@"Creator Monitor"]) {
            [NSApp activateIgnoringOtherApps:YES];
            [w makeKeyAndOrderFront:nil];
            return;
        }
    }
    WKWebView *wv = nil;
    NSRect rect = NSMakeRect(0, 0, 1120, 740);
    NSWindow *win = [self createWindowWithTitle:@"SHOWDECK — Creator Monitor"
                                           rect:rect
                                         config:[self makeWebConfig]
                                         outWeb:&wv];
    [win center];
    [self.popupWindows addObject:win];
    [wv loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:[self monitorURL]]]];
    [NSApp activateIgnoringOtherApps:YES];
    [win makeKeyAndOrderFront:nil];
}

- (void)toggleActiveWindowFloat:(id)sender {
    NSWindow *key = [NSApp keyWindow] ?: self.mainWindow;
    if (!key) return;
    BOOL next = (key.level != NSFloatingWindowLevel);
    key.level = next ? NSFloatingWindowLevel : NSNormalWindowLevel;
    for (NSView *sub in key.contentView.subviews) {
        if ([sub isKindOfClass:[WKWebView class]]) {
            NSString *js = [NSString stringWithFormat:@"window.dispatchEvent(new CustomEvent('showdeck-float-changed', { detail: %@ }));", next ? @"true" : @"false"];
            [(WKWebView *)sub evaluateJavaScript:js completionHandler:nil];
            break;
        }
    }
}

- (void)reloadActiveWindow:(id)sender {
    NSWindow *key = [NSApp keyWindow];
    for (NSView *sub in key.contentView.subviews) {
        if ([sub isKindOfClass:[WKWebView class]]) {
            [(WKWebView *)sub reload];
            return;
        }
    }
    [self.mainWebView reload];
}

- (void)openInExternalBrowser:(id)sender {
    [[NSWorkspace sharedWorkspace] openURL:[NSURL URLWithString:[self studioURL]]];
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
    NSString *dataDir = [self dataDirPath];

    [[NSFileManager defaultManager] createDirectoryAtPath:dataDir
                              withIntermediateDirectories:YES
                                               attributes:nil
                                                    error:nil];

    NSTask *task = [[NSTask alloc] init];
    task.executableURL = [NSURL fileURLWithPath:binPath];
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
            // Bridge stopped (e.g. user clicked "Quit SHOWDECK" inside the app UI).
            strongSelf.quitting = YES;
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

- (void)waitAndLoadMainWindow {
    __weak typeof(self) weakSelf = self;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        ShowdeckAppDelegate *strongSelf = weakSelf;
        if (!strongSelf) return;
        for (int i = 0; i < 50; i++) {
            if (strongSelf.quitting) return;
            if ([strongSelf isBridgeAlive:0.25]) break;
            [NSThread sleepForTimeInterval:0.1];
        }
        if (strongSelf.quitting) return;
        NSURL *url = [NSURL URLWithString:[strongSelf studioURL]];
        dispatch_async(dispatch_get_main_queue(), ^{
            if (strongSelf.quitting) return;
            [strongSelf.mainWebView loadRequest:[NSURLRequest requestWithURL:url]];
        });
    });
}

#pragma mark - NSApplicationDelegate

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    [self setupMainMenu];
    [self setupStatusBar];

    // Create the native macOS window immediately so launch feels crisp & zero-bounce.
    WKWebView *wv = nil;
    NSRect rect = NSMakeRect(0, 0, 1340, 860);
    self.mainWindow = [self createWindowWithTitle:@"SHOWDECK"
                                             rect:rect
                                           config:[self makeWebConfig]
                                           outWeb:&wv];
    self.mainWebView = wv;
    [self.mainWindow center];
    [self.mainWindow makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];

    NSString *splash = @"<html><body style='margin:0;background:#141822;color:#a6b0c6;font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;flex-direction:column;gap:10px'><div style='font-size:24px;font-weight:800;letter-spacing:0.14em;color:#fff'>SHOWDECK<span style='color:#e63946'>.</span></div><div style='font-size:13px'>Starting local studio…</div></body></html>";
    [self.mainWebView loadHTMLString:splash baseURL:nil];

    if (![self isBridgeAlive:0.35]) {
        [self startBridge];
    }
    [self waitAndLoadMainWindow];
}

- (BOOL)applicationShouldHandleReopen:(NSApplication *)sender hasVisibleWindows:(BOOL)flag {
    [self focusMainWindow:nil];
    return YES;
}

- (void)applicationWillTerminate:(NSNotification *)notification {
    self.quitting = YES;
    for (NSWindow *w in [self.popupWindows copy]) {
        [w close];
    }
    [self stopBridge];
}

#pragma mark - NSWindowDelegate

- (void)windowWillClose:(NSNotification *)notification {
    NSWindow *win = notification.object;
    if (win == self.mainWindow) {
        if (!self.quitting) {
            self.quitting = YES;
            for (NSWindow *w in [self.popupWindows copy]) {
                [w close];
            }
            [self stopBridge];
            [NSApp terminate:nil];
        }
    } else {
        [self.popupWindows removeObject:win];
    }
}

#pragma mark - WKUIDelegate (Pop-out Windows, File Picker, Confirm Dialogs)

- (WKWebView *)webView:(WKWebView *)webView
createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration
   forNavigationAction:(WKNavigationAction *)navigationAction
        windowFeatures:(WKWindowFeatures *)windowFeatures {
    NSURL *url = navigationAction.request.URL;
    if (url && ![url.host isEqualToString:@"127.0.0.1"] && ![url.host isEqualToString:@"localhost"]) {
        [[NSWorkspace sharedWorkspace] openURL:url];
        return nil;
    }

    CGFloat w = windowFeatures.width ? windowFeatures.width.doubleValue : 1120;
    CGFloat h = windowFeatures.height ? windowFeatures.height.doubleValue : 740;
    NSString *title = (url && [url.absoluteString containsString:@"monitor"])
        ? @"SHOWDECK — Creator Monitor"
        : @"SHOWDECK";

    WKWebView *childWeb = nil;
    NSWindow *win = [self createWindowWithTitle:title
                                           rect:NSMakeRect(0, 0, MAX(520, w), MAX(420, h))
                                         config:configuration
                                         outWeb:&childWeb];
    [win center];
    [self.popupWindows addObject:win];
    [win makeKeyAndOrderFront:nil];
    return childWeb;
}

- (void)webView:(WKWebView *)webView
runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters
initiatedByFrame:(WKFrameInfo *)frame
completionHandler:(void (^)(NSArray<NSURL *> * _Nullable))completionHandler {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.canChooseFiles = YES;
    panel.canChooseDirectories = NO;
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection;
    [panel beginSheetModalForWindow:webView.window ?: self.mainWindow completionHandler:^(NSModalResponse result) {
        completionHandler(result == NSModalResponseOK ? panel.URLs : nil);
    }];
}

- (void)webView:(WKWebView *)webView
runJavaScriptConfirmPanelWithMessage:(NSString *)message
initiatedByFrame:(WKFrameInfo *)frame
completionHandler:(void (^)(BOOL))completionHandler {
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = @"SHOWDECK";
    alert.informativeText = message ?: @"";
    [alert addButtonWithTitle:@"OK"];
    [alert addButtonWithTitle:@"Cancel"];
    NSModalResponse resp = [alert runModal];
    completionHandler(resp == NSAlertFirstButtonReturn);
}

- (void)webView:(WKWebView *)webView
runJavaScriptAlertPanelWithMessage:(NSString *)message
initiatedByFrame:(WKFrameInfo *)frame
completionHandler:(void (^)(void))completionHandler {
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = @"SHOWDECK";
    alert.informativeText = message ?: @"";
    [alert addButtonWithTitle:@"OK"];
    [alert runModal];
    completionHandler();
}

#pragma mark - WKScriptMessageHandler (Native Always-on-Top & Save Sheet)

- (void)userContentController:(WKUserContentController *)userContentController
      didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![message.name isEqualToString:@"showdeck"]) return;
    if (![message.body isKindOfClass:[NSDictionary class]]) return;
    NSDictionary *payload = (NSDictionary *)message.body;
    NSString *action = [payload[@"action"] isKindOfClass:[NSString class]] ? payload[@"action"] : @"";

    if ([action isEqualToString:@"setAlwaysOnTop"]) {
        BOOL flag = [payload[@"value"] boolValue];
        NSWindow *win = message.webView.window ?: [NSApp keyWindow] ?: self.mainWindow;
        if (win) {
            win.level = flag ? NSFloatingWindowLevel : NSNormalWindowLevel;
        }
        return;
    }

    if ([action isEqualToString:@"saveTextFile"]) {
        NSString *filename = [payload[@"filename"] isKindOfClass:[NSString class]] ? payload[@"filename"] : @"showdeck-backup.json";
        NSString *content = [payload[@"content"] isKindOfClass:[NSString class]] ? payload[@"content"] : @"";
        NSNumber *reqId = [payload[@"requestId"] isKindOfClass:[NSNumber class]] ? payload[@"requestId"] : @0;
        WKWebView *targetWeb = message.webView;
        NSWindow *win = targetWeb.window ?: self.mainWindow;
        NSSavePanel *panel = [NSSavePanel savePanel];
        panel.nameFieldStringValue = filename;
        [panel beginSheetModalForWindow:win completionHandler:^(NSModalResponse result) {
            NSDictionary *reply;
            if (result != NSModalResponseOK || !panel.URL) {
                reply = @{ @"ok": @NO, @"cancelled": @YES };
            } else {
                NSError *writeErr = nil;
                BOOL wrote = [content writeToURL:panel.URL atomically:YES encoding:NSUTF8StringEncoding error:&writeErr];
                if (wrote) {
                    reply = @{ @"ok": @YES, @"filename": panel.URL.lastPathComponent ?: filename };
                } else {
                    reply = @{ @"ok": @NO, @"error": writeErr.localizedDescription ?: @"Could not write file" };
                }
            }
            NSData *jsonData = [NSJSONSerialization dataWithJSONObject:reply options:0 error:nil];
            NSString *jsonStr = jsonData ? [[NSString alloc] initWithData:jsonData encoding:NSUTF8StringEncoding] : @"{\"ok\":false}";
            NSString *js = [NSString stringWithFormat:@"window.__showdeckResolveSave && window.__showdeckResolveSave(%@, %@);", reqId, jsonStr];
            [targetWeb evaluateJavaScript:js completionHandler:nil];
        }];
        return;
    }
}

#pragma mark - WKNavigationDelegate & Downloads

- (void)webView:(WKWebView *)webView
decidePolicyForNavigationAction:(WKNavigationAction *)navigationAction
decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    if (navigationAction.shouldPerformDownload) {
        decisionHandler(WKNavigationActionPolicyDownload);
        return;
    }
    NSURL *url = navigationAction.request.URL;
    if (url && ([url.scheme isEqualToString:@"http"] || [url.scheme isEqualToString:@"https"])) {
        if (![url.host isEqualToString:@"127.0.0.1"] && ![url.host isEqualToString:@"localhost"]) {
            [[NSWorkspace sharedWorkspace] openURL:url];
            decisionHandler(WKNavigationActionPolicyCancel);
            return;
        }
    }
    decisionHandler(WKNavigationActionPolicyAllow);
}

- (void)webView:(WKWebView *)webView
navigationAction:(WKNavigationAction *)navigationAction
didBecomeDownload:(WKDownload *)download {
    download.delegate = self;
}

- (void)download:(WKDownload *)download
decideDestinationUsingResponse:(NSURLResponse *)response
suggestedFilename:(NSString *)suggestedFilename
completionHandler:(void (^)(NSURL * _Nullable))completionHandler {
    NSSavePanel *panel = [NSSavePanel savePanel];
    panel.nameFieldStringValue = suggestedFilename ?: @"showdeck-export";
    [panel beginSheetModalForWindow:self.mainWindow completionHandler:^(NSModalResponse result) {
        completionHandler(result == NSModalResponseOK ? panel.URL : nil);
    }];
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
