import 'dart:async';
import 'dart:ui' show DisplayFeature, DisplayFeatureState, DisplayFeatureType;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:in_app_update/in_app_update.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shinobi_app/main.dart' as game;
import 'package:shinobi_app/src/book_welcome_deck.dart';
import 'package:shinobi_app/src/tabletop_command_deck.dart';
import 'package:shinobi_app/src/offline_screen.dart';

// Exercise the real ShellPage callbacks without a device, network or Play account.
class _TestPlatform extends InAppWebViewPlatform {
  @override
  PlatformInAppWebViewWidget createPlatformInAppWebViewWidget(
    PlatformInAppWebViewWidgetCreationParams params,
  ) => _TestView(params);
}

class _TestView extends PlatformInAppWebViewWidget {
  _TestView(super.params) : super.implementation();

  @override
  Widget build(BuildContext context) => const SizedBox.expand();

  @override
  T controllerFromPlatform<T>(PlatformInAppWebViewController controller) =>
      throw UnsupportedError('No native view in a widget test');

  @override
  void dispose() {}
}

class _Controller extends Fake implements InAppWebViewController {
  final deliveries = <String>[];
  final loads = <WebUri?>[];
  final scripts = <String>[];
  final handlers = <String, Function>{};
  WebUri? currentUrl;
  int browserBack = 0;

  @override
  Future<WebUri?> getUrl() async => currentUrl;

  @override
  Future<bool> canGoBack() async => true;

  @override
  Future<void> goBack() async {
    browserBack++;
  }

  bool failDelivery = false;
  Completer<void>? holdDelivery;

  @override
  void addJavaScriptHandler({
    required String handlerName,
    required Function callback,
  }) {
    handlers[handlerName] = callback;
  }

  @override
  Future<dynamic> evaluateJavascript({
    required String source,
    ContentWorld? contentWorld,
  }) async {
    scripts.add(source);
    if (!source.contains('shinobiPlayRewardPurchases')) return null;
    deliveries.add(source);
    await holdDelivery?.future;
    if (failDelivery) throw StateError('Renderer unavailable');
    return null;
  }

  @override
  Future<void> loadUrl({
    required URLRequest urlRequest,
    Uri? iosAllowingReadAccessTo,
    WebUri? allowingReadAccessTo,
  }) async {
    loads.add(urlRequest.url);
  }
}

PlatformInAppWebViewWidgetCreationParams _view(WidgetTester tester) =>
    tester.widget<InAppWebView>(find.byType(InAppWebView)).platform.params;

Future<_Controller> _open(WidgetTester tester, {int sessions = 0}) async {
  SharedPreferences.setMockInitialValues({'playExperience.sessions': sessions});
  await tester.pumpWidget(const game.ShinobiJourneyApp());
  await tester.pump();
  final controller = _Controller();
  _view(tester).onWebViewCreated!(controller);
  return controller;
}

Future<void> _event(WidgetTester tester, String token) async {
  const codec = StandardMethodCodec();
  final bytes = codec.encodeMethodCall(
    MethodCall('onRewardPurchases', [
      {'productId': 'test-item', 'purchaseToken': token},
    ]),
  );
  await tester.binding.defaultBinaryMessenger.handlePlatformMessage(
    'com.shinobijourney.app/play_rewards',
    bytes,
    null,
  );
}

Future<void> _resume(WidgetTester tester) async {
  tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
  tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
  await tester.pump();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() => InAppWebViewPlatform.instance = _TestPlatform());

  testWidgets(
    'Android Back delegates a game route to the page and preserves the WebView',
    (tester) async {
      SharedPreferences.setMockInitialValues({});
      game.main();
      await tester.pump();
      await tester.pump();
      final c = _Controller();
      final view = _view(tester);
      view.onWebViewCreated!(c);
      final url = view.initialUrlRequest!.url!;
      c.currentUrl = WebUri.uri(url.replace(fragment: '/worldMap'));
      view.onLoadStop!(c, c.currentUrl);
      await tester.pump();
      await tester.binding.handlePopRoute();
      await tester.pump();
      expect(c.scripts, contains('history.back()'));
      expect(c.browserBack, 0);
      c.currentUrl = url;
      await tester.binding.handlePopRoute();
      await tester.pump();
      expect(c.browserBack, 1);
      expect(find.byType(InAppWebView), findsOneWidget);
      expect(c.loads, isEmpty);
    },
  );

  testWidgets(
    'a scripted popup cannot replace the game or keep an abandoned window open',
    (tester) async {
      final c = await _open(tester);
      final view = _view(tester);
      final url = view.initialUrlRequest!.url!;
      view.onLoadStop!(c, url);
      final page = URLRequest(url: url);
      final blocked = URLRequest(url: WebUri('unknown-scheme://unsupported'));
      NavigationAction nav(URLRequest request) =>
          NavigationAction(request: request, isForMainFrame: true);
      expect(
        await view.shouldOverrideUrlLoading!(c, nav(page)),
        NavigationActionPolicy.ALLOW,
      );
      expect(
        await view.shouldOverrideUrlLoading!(c, nav(blocked)),
        NavigationActionPolicy.CANCEL,
      );
      final permission = await view.onPermissionRequest!(
        c,
        PermissionRequest(
          origin: url,
          resources: [PermissionResourceType.CAMERA],
        ),
      );
      expect(permission?.action, PermissionResponseAction.DENY);
      final blank = URLRequest(url: WebUri('about:blank'));
      Future<void> popup(int id) async {
        expect(
          await view.onCreateWindow!(
            c,
            CreateWindowAction(
              windowId: id,
              request: blank,
              isForMainFrame: true,
            ),
          ),
          isTrue,
        );
        await tester.pump();
        expect(find.byType(InAppWebView), findsNWidgets(2));
      }

      await popup(10);
      final auxiliary = tester
          .widget<InAppWebView>(find.byType(InAppWebView).last)
          .platform
          .params;
      expect(
        await auxiliary.shouldOverrideUrlLoading!(c, nav(blank)),
        NavigationActionPolicy.ALLOW,
      );
      expect(
        await auxiliary.shouldOverrideUrlLoading!(c, nav(blocked)),
        NavigationActionPolicy.CANCEL,
      );
      await tester.pump();
      expect(find.byType(InAppWebView), findsOneWidget);
      await popup(11);
      await tester.pump(const Duration(seconds: 11));
      expect(find.byType(InAppWebView), findsOneWidget);
      await popup(12);
      final second = tester
          .widget<InAppWebView>(find.byType(InAppWebView).last)
          .platform
          .params;
      final launches = <String>[];
      const launcher = MethodChannel('plugins.flutter.io/url_launcher');
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(launcher, (
        call,
      ) async {
        if (call.method != 'launch') return null;
        launches.add(call.arguments['url'] as String);
        return launches.length > 1;
      });
      final document = WebUri('https://shinobijourney.com/privacy.html');
      second.onLoadStart!(c, WebUri('about:blank'));
      await tester.pump();
      expect(launches, isEmpty);
      second.onLoadStart!(c, document);
      await tester.pump();
      expect(launches, [document.toString(), document.toString()]);
      expect(find.byType(InAppWebView), findsOneWidget);

      expect(c.loads, isEmpty);
    },
  );

  testWidgets(
    'invalid service requests and unavailable Play services leave the game usable',
    (tester) async {
      final c = await _open(tester);
      final view = _view(tester);
      view.onLoadStop!(c, view.initialUrlRequest!.url);
      const channel = MethodChannel('com.shinobijourney.app/play_games');
      final messenger = tester.binding.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(channel, (call) async {
        throw PlatformException(code: 'unavailable');
      });
      addTearDown(() => messenger.setMockMethodCallHandler(channel, null));

      final play = c.handlers['shinobiPlayGames']!;
      for (final request in [
        <String, dynamic>{'action': 'status'},
        {'action': 'anythingElse'},
        {'action': 'recordEvent', 'key': ''},
        {'action': 'unlockAchievement', 'key': ''},
      ]) {
        expect(await play([request]), {'available': false});
      }
      await _resume(tester);
      expect(c.scripts.any((s) => s.contains('visibilitychange')), isTrue);
      expect(c.loads, isEmpty);
    },
  );

  testWidgets(
    'book-mode controls mirror the visible page and respect a modal',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1200, 820);
      tester.view.displayFeatures = const [
        DisplayFeature(
          bounds: Rect.fromLTWH(590, 0, 20, 820),
          type: DisplayFeatureType.hinge,
          state: DisplayFeatureState.postureHalfOpened,
        ),
      ];
      addTearDown(tester.view.reset);
      final c = await _open(tester);
      _view(tester).onLoadStop!(c, _view(tester).initialUrlRequest!.url);
      Future<void> show(String panel, {bool modal = false}) async {
        c.handlers['shinobiFoldNavigationState']!([
          {
            'navigationAvailable': panel == 'nav',
            'landingAvailable': panel == 'landing',
            'signInAvailable': false,
            'creatorAvailable': panel == 'creator',
            'selectedCommand': 'you',
            'modalOpen': modal,
          },
        ]);
        await tester.pump();
      }

      await show('landing');
      tester
          .widget<BookWelcomeDeck>(find.byType(BookWelcomeDeck))
          .onActivate('begin');
      expect(c.scripts.last, contains('.landing-cta--primary'));
      await show('creator');
      tester
          .widget<BookWelcomeDeck>(find.byType(BookWelcomeDeck))
          .onActivate('creatorNext');
      expect(c.scripts.last, contains('.cc-primary'));
      await show('nav');
      await tester.tap(find.text('Travel'));
      await tester.pump();
      expect(c.scripts.last, contains('data-tabletop-command="travel"'));
      await show('nav', modal: true);
      final sent = c.scripts.length;
      tester
          .widget<TabletopCommandDeck>(find.byType(TabletopCommandDeck))
          .onActivate('items');
      expect(c.scripts, hasLength(sent));
    },
  );

  testWidgets(
    'a failed delivery retries on resume without reloading the game',
    (tester) async {
      final c = await _open(tester);
      final view = _view(tester);
      await _event(tester, 'retry-first');
      await _event(tester, 'retry-first');
      expect(c.deliveries, isEmpty);
      c.failDelivery = true;
      view.onLoadStop!(c, view.initialUrlRequest!.url);
      await tester.pump();
      expect(c.deliveries, hasLength(1));
      c.failDelivery = false;
      await _resume(tester);
      expect(c.deliveries, hasLength(2));
      expect(c.deliveries.last, c.deliveries.first);
      expect('retry-first'.allMatches(c.deliveries.last), hasLength(1));
      await _resume(tester);
      expect(c.deliveries, hasLength(2));
      expect(c.loads, isEmpty);
    },
  );

  testWidgets('a second receipt arriving during delivery gets its own turn', (
    tester,
  ) async {
    final c = await _open(tester);
    final view = _view(tester);
    view.onLoadStop!(c, view.initialUrlRequest!.url);
    c.holdDelivery = Completer<void>();
    final first = _event(tester, 'first-only');
    await tester.pump();
    final next = _event(tester, 'second-only');
    await tester.pump();
    expect(c.deliveries, hasLength(1));
    c.holdDelivery!.complete();
    await Future.wait([first, next]);
    await tester.pump();
    expect(c.deliveries, hasLength(2));
    expect(c.deliveries.last, contains('second-only'));
    expect(c.deliveries.last, isNot(contains('first-only')));
  });

  testWidgets('receipts wait for the new document during a same-view reload', (
    tester,
  ) async {
    final c = await _open(tester);
    final view = _view(tester);
    final url = view.initialUrlRequest!.url!;
    view.onLoadStop!(c, url);
    view.onLoadStart!(c, url);
    await _event(tester, 'next-document');
    await _resume(tester);
    expect(c.deliveries, isEmpty);
    view.onLoadStop!(c, url);
    await tester.pump();
    expect(c.deliveries.single, contains('next-document'));
    await _resume(tester);
    expect(c.deliveries, hasLength(1));
  });

  testWidgets(
    'a failed page stays offline until retry, even if a load-stop follows',
    (tester) async {
      final c = await _open(tester);
      final view = _view(tester);
      final url = view.initialUrlRequest!.url!;
      final page = WebUri.uri(url.replace(fragment: '/inventory'));
      view.onUpdateVisitedHistory!(c, page, false);
      void fail(bool main) => view.onReceivedError!(
        c,
        WebResourceRequest(url: url, isForMainFrame: main),
        WebResourceError(
          description: 'Offline',
          type: WebResourceErrorType.HOST_LOOKUP,
        ),
      );
      fail(false);
      await tester.pump();
      expect(find.byType(OfflineScreen), findsNothing);
      fail(true);
      await tester.pump();
      expect(find.byType(OfflineScreen), findsOneWidget);
      await _event(tester, 'after-retry');
      view.onLoadStop!(c, url);
      await tester.pump();
      expect(find.byType(OfflineScreen), findsOneWidget);
      expect(c.deliveries, isEmpty);
      await tester.tap(find.text('Try again'));
      await tester.pump();
      expect(c.loads.single.toString(), page.toString());
      _view(tester).onLoadStop!(c, page);
      await tester.pump();
      expect(find.byType(OfflineScreen), findsNothing);
      expect(c.deliveries.single, contains('after-retry'));
    },
  );

  testWidgets(
    'a replacement renderer receives pending events and ignores old callbacks',
    (tester) async {
      final old = await _open(tester);
      final view = _view(tester);
      final url = view.initialUrlRequest!.url!;
      final game = WebUri.uri(url.replace(fragment: '/profile'));
      view.onLoadStop!(old, game);
      old.holdDelivery = Completer<void>();
      final pending = _event(tester, 'survives-restart');
      await tester.pump();
      view.onRenderProcessGone!(old, RenderProcessGoneDetail(didCrash: true));
      await tester.pump();
      final fresh = _Controller();
      final restored = _view(tester);
      expect(restored.initialUrlRequest!.url.toString(), game.toString());
      restored.onWebViewCreated!(fresh);
      view.onLoadStop!(old, url);
      old.holdDelivery!.complete();
      await pending;
      await tester.pump();
      expect(fresh.deliveries, isEmpty);
      restored.onLoadStop!(fresh, game);
      await tester.pump();
      expect(fresh.deliveries.single, contains('survives-restart'));
      expect(old.deliveries, hasLength(1));
    },
  );
  testWidgets(
    'sign-in never opens overlapping tabs and cancellation allows retry',
    (tester) async {
      const channel = MethodChannel('flutter_web_auth_2');
      final first = Completer<String>();
      var attempts = 0;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel, (
        call,
      ) async {
        if (call.method != 'authenticate') return null;
        if (++attempts == 1) return await first.future;
        return 'shinobijourney://auth?gauth=ok&gticket=local-test';
      });
      final c = await _open(tester);
      final view = _view(tester);
      final signIn = WebUri.uri(
        Uri.https('accounts.google.com', '/o/oauth2/v2/auth', {
          'redirect_uri': 'https://shinobijourney.com/api/google/callback',
        }),
      );
      Future<void> request() async {
        final action = NavigationAction(
          request: URLRequest(url: signIn),
          isForMainFrame: true,
        );
        expect(
          await view.shouldOverrideUrlLoading!(c, action),
          NavigationActionPolicy.CANCEL,
        );
        await tester.pump();
      }

      await request();
      await request();
      expect(attempts, 1);
      expect(c.scripts.where((s) => s.contains('location.replace(')), isEmpty);
      first.completeError(PlatformException(code: 'CANCELED'));
      await tester.pump();
      expect(c.scripts.last, contains('gauth=error'));
      await request();
      expect(attempts, 2);
      expect(c.scripts.last, contains('location.replace('));
      expect(c.scripts.last, contains('gauth=ok'));
      expect(c.scripts.last, contains('gticket=local-test'));
      expect(c.loads, isEmpty);
    },
  );

  testWidgets(
    'a review request survives store downtime and observes the cooldown after success',
    (tester) async {
      const channel = MethodChannel('dev.britannio.in_app_review');
      final calls = <String>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel, (
        call,
      ) async {
        calls.add(call.method);
        return call.method == 'isAvailable' ? calls.length > 1 : null;
      });
      final c = await _open(tester, sessions: 2);
      final view = _view(tester);
      expect(view.initialUrlRequest!.url!.queryParameters['playReview'], '1');
      final action = NavigationAction(
        request: URLRequest(url: WebUri('shinobijourney://review')),
        isForMainFrame: true,
      );
      for (var i = 0; i < 3; i++) {
        expect(
          await view.shouldOverrideUrlLoading!(c, action),
          NavigationActionPolicy.CANCEL,
        );
        await tester.pump();
      }
      expect(calls, ['isAvailable', 'isAvailable', 'requestReview']);
      expect(
        (await SharedPreferences.getInstance()).getInt(
          'playExperience.reviewPrompt',
        ),
        isPositive,
      );
      expect(c.loads, isEmpty);
    },
  );

  for (final choice in ['Later', 'Restart']) {
    testWidgets('an update that finished downloading respects $choice', (
      tester,
    ) async {
      const channel = MethodChannel('de.ffuf.in_app_update/methods');
      final calls = <String>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel, (
        call,
      ) async {
        calls.add(call.method);
        if (call.method != 'checkForUpdate') return null;
        return {
          'updateAvailability': UpdateAvailability.updateAvailable.value,
          'installStatus': InstallStatus.downloaded.value,
          'immediateAllowed': false,
          'flexibleAllowed': true,
          'availableVersionCode': 10,
          'packageName': 'local.test',
          'updatePriority': 0,
        };
      });
      final c = await _open(tester);
      final view = _view(tester);
      view.onLoadStop!(c, view.initialUrlRequest!.url);
      await tester.pumpAndSettle();
      expect(find.text('Update ready'), findsOneWidget);
      await tester.tap(find.text(choice));
      await tester.pumpAndSettle();
      expect(find.text('Update ready'), findsNothing);
      expect(calls, [
        'checkForUpdate',
        if (choice == 'Restart') 'completeFlexibleUpdate',
      ]);
      expect(find.byType(InAppWebView), findsOneWidget);
      expect(c.loads, isEmpty);
    });
  }
}
