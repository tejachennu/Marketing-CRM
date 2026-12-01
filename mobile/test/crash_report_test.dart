import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:wama_mobile/data/backend.dart';
import 'package:wama_mobile/data/crash_report.dart';

/// Crash reporting in our own hands (owner, 1 Dec 2026: "fix all issues").
void main() {
  StackTrace fromScreen() => StackTrace.fromString('#0      _NewBillScreenState._save (package:wama_mobile/screens/front_desk/new_bill_screen.dart:88:7)\n'
      '#1      FrontDesk.total (package:wama_mobile/screens/front_desk/logic.dart:40:3)\n#2      <asynchronous suspension>');

  test('a report: the error in one line, the code lines, the screen file, the version and phone kind', () {
    final r = crashReport(StateError('Bad state:\n  no element'), fromScreen(), kind: 'flutter')!;
    expect(r['kind'], 'flutter');
    expect(r['message'], 'StateError: Bad state: Bad state: no element');
    expect(r['screen'], 'screens/front_desk/new_bill_screen.dart');
    expect((r['stack'] as String).split('\n').length, 3);
    expect(r['appVersion'], isNotEmpty);
    expect(r['platform'], isNotEmpty);
    expect(crashReport(Exception('x'), null)!['kind'], 'uncaught');
    expect(crashReport(Exception('x'), null)!.containsKey('screen'), isFalse);
  });

  test('no internet and the server\'s refusals are not app problems', () {
    expect(crashReport(OfflineException('No internet'), null), isNull);
    expect(crashReport(ApiException(500, 'Server error'), null), isNull);
    expect(crashReport(const SocketException('Failed host lookup'), null), isNull);
  });

  test('the same error once every 10 minutes, at most 20 a run; a failed send never throws', () async {
    var now = DateTime(2026, 12, 1, 10);
    final sent = <Map<String, dynamic>>[];
    final reporter = CrashReporter((r) async => sent.add(r), clock: () => now);
    expect(await reporter.report(StateError('one'), fromScreen()), isTrue);
    expect(await reporter.report(StateError('one'), fromScreen()), isFalse);
    now = now.add(const Duration(minutes: 11));
    expect(await reporter.report(StateError('one'), fromScreen()), isTrue);
    for (var i = 0; i < 30; i++) {
      await reporter.report(StateError('other $i'), null);
    }
    expect(sent.length, CrashReporter.maxPerRun);
    final failing = CrashReporter((r) async => throw const SocketException('down'));
    expect(await failing.report(StateError('x'), null), isTrue);
  });
}
