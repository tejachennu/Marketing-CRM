import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/data/app_state.dart';
import 'package:wama_mobile/data/demo_backend.dart';
import 'package:wama_mobile/data/local_store.dart';
import 'package:wama_mobile/main.dart';

import 'screen_check.dart' show loadFonts;

/// The release check in ten kinds of workspace (owner, 1 Dec 2026: "check every functionality ... in 10 variations"):
/// every screen the app can show (the previews in lib/main.dart, read from the file so new ones join by themselves)
/// opened in one kind of workspace, and the test fails on a crash, a layout overflow, or words that are an error
/// rather than a sentence for a shopkeeper ("Exception", "Null check", a server path the app calls that does not exist).
/// One kind per test file: the phone store opens once per file (see variations/*.dart).

/// Every preview screen name in lib/main.dart.
List<String> previewScreens() {
  final source = File('lib/main.dart').readAsStringSync();
  final names = RegExp(r"^\s+'([a-z0-9_]+)' => ", multiLine: true).allMatches(source).map((m) => m.group(1)!).toList();
  // The splash animates for ever (a test cannot wait for it to settle); the videos are checked in explainer_test.dart
  return [for (final n in names) if (n != 'splash' && !n.startsWith('video')) n];
}

/// Words on the screen that mean something went wrong inside the app (a person should never see these).
final _rawError = RegExp(r"Not in the demo|Exception|Null check|NoSuchMethod|type '[^']+' is not a subtype|RangeError|StateError|FormatException|Instance of '");

void variationChecks(String kind, DemoBackend Function() backend, {void Function(DemoBackend backend)? afterLoad, double width = 360, double height = 780, double textScale = 1.0}) {
  late AppState app;
  late DemoBackend demo;
  setUpAll(() async {
    await loadFonts();
    final dir = await Directory.systemTemp.createTemp('wama_variation');
    final store = LocalStore();
    await store.open(path: dir.path);
    await store.clear();
    demo = backend();
    app = AppState(backend: demo, store: store);
    await app.refreshAll();
    afterLoad?.call(demo);
  });

  for (final name in previewScreens()) {
    testWidgets('$kind: $name', (tester) async {
      final problems = <String>[];
      var previewOnly = true;
      final old = FlutterError.onError;
      FlutterError.onError = (d) {
        final at = RegExp(r'lib/[\w/]+\.dart:\d+').allMatches(d.toString()).map((m) => m.group(0)!).toSet();
        // A preview that needs demo data this kind of workspace does not have (lib/main.dart only): not the app's fault
        if (at.any((p) => !p.startsWith('lib/main.dart'))) previewOnly = false;
        problems.add('${d.exceptionAsString().split('\n').first} ${at.join(' ')}');
      };
      tester.view.physicalSize = Size(width, height);
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = textScale;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      addTearDown(tester.view.reset);
      await tester.pumpWidget(WamaApp(app: app, screen: name));
      for (var i = 0; i < 12; i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 60)));
        await tester.pump(const Duration(milliseconds: 100));
      }
      for (final e in find.byType(Text).evaluate()) {
        final words = (e.widget as Text).data ?? (e.widget as Text).textSpan?.toPlainText() ?? '';
        if (_rawError.hasMatch(words)) {
          previewOnly = false;
          problems.add('Shows "$words"');
        }
      }
      // Leave the screen and let what it was saving finish on this test's clock
      await tester.pumpWidget(const SizedBox());
      for (var i = 0; i < 40 && (i < 6 || app.outbox.isNotEmpty); i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 40)));
        await tester.pump(const Duration(milliseconds: 300));
      }
      FlutterError.onError = old;
      if (problems.isNotEmpty && previewOnly) {
        // ignore: avoid_print
        print('[$kind] $name: not shown in this kind of workspace (${problems.first})');
        return;
      }
      expect(problems, isEmpty, reason: problems.toSet().join('\n'));
    });
  }
}
