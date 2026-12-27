import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shinobi_app/src/offline_screen.dart';

void main() {
  final website = File('../shinobij.client/public/offline.html')
      .readAsStringSync();
  for (final size in const [Size(390, 844), Size(320, 568), Size(568, 260)]) {
    for (final scale in [1.0, 2.0]) {
      testWidgets('offline retry at $size with $scale text', (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = size;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        var retries = 0;
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: MediaQuery(
                data: MediaQueryData(
                  size: size,
                  textScaler: TextScaler.linear(scale),
                ),
                child: OfflineScreen(onRetry: () => retries++),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        for (final line in [
          'You are offline',
          'Reconnect to Wi-Fi or mobile data to return to your village.',
          'Try again',
          'Your last confirmed save is safe on the server.',
        ]) {
          expect(find.text(line), findsOneWidget);
          expect(website, contains(line));
        }
        final retry = find.widgetWithText(FilledButton, 'Try again');
        await tester.ensureVisible(retry);
        await tester.pumpAndSettle();
        expect(tester.getSize(retry).height, greaterThanOrEqualTo(48));
        expect(retry.hitTestable(), findsOneWidget);
        await tester.tap(retry);
        expect(retries, 1);
        expect(tester.takeException(), isNull);
      });
    }
  }
}
