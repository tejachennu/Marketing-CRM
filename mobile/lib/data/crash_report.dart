import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../config.dart';

/// Crash reporting in our own hands (owner, 1 Dec 2026: "fix all issues"; the release check found none). The app
/// catches its own errors (Flutter's, and uncaught ones) and sends each to our server (`POST /api/mobile/errors`), where
/// Super Admin → App problems lists them. No outside service. Not in demo mode or tests. Internet trouble and the
/// server's own refusals are not app problems and are not sent; the same error goes at most once every 10 minutes,
/// and at most 20 a run. Sending never throws.
class CrashReporter {
  @visibleForTesting
  CrashReporter(this._send, {DateTime Function()? clock}) : _clock = clock ?? DateTime.now;

  final Future<void> Function(Map<String, dynamic> report) _send;
  final DateTime Function() _clock;
  final _sentAt = <String, DateTime>{};
  int _sent = 0;

  static const maxPerRun = 20;
  static const quietFor = Duration(minutes: 10);

  /// Start catching errors. [token] gives the signed-in person's sign-in token, when there is one (the server then knows
  /// the workspace).
  static CrashReporter install({required String? Function() token}) {
    final reporter = CrashReporter((report) async {
      // Like every other call: the sign-in token goes only to an encrypted (https) address in a release build
      if (!AppConfig.safeAddress(AppConfig.apiBase)) return;
      String? signedIn;
      try {
        signedIn = token();
      } catch (_) {}
      await http
          .post(
            Uri.parse('${AppConfig.apiBase}/api/mobile/errors'),
            headers: {'Content-Type': 'application/json', 'Authorization': ?(signedIn == null ? null : 'Bearer $signedIn')},
            body: jsonEncode(report),
          )
          .timeout(const Duration(seconds: 15));
    });
    final before = FlutterError.onError;
    FlutterError.onError = (details) {
      (before ?? FlutterError.presentError)(details);
      unawaited(reporter.report(details.exception, details.stack, kind: 'flutter'));
    };
    PlatformDispatcher.instance.onError = (error, stack) {
      unawaited(reporter.report(error, stack));
      // Handled: the app carries on (the person sees the screen they were on, not a closed app)
      return true;
    };
    return reporter;
  }

  /// Send one error. Returns whether it was sent (false: not an app problem, sent a moment ago, or too many).
  Future<bool> report(Object error, StackTrace? stack, {String kind = 'uncaught'}) async {
    final body = crashReport(error, stack, kind: kind);
    if (body == null) return false;
    final key = '${body['message']}|${body['screen']}';
    final now = _clock();
    final last = _sentAt[key];
    if (_sent >= maxPerRun || (last != null && now.difference(last) < quietFor)) return false;
    _sentAt[key] = now;
    _sent++;
    try {
      await _send(body);
    } catch (_) {
      // No internet or the server is down: nothing more to do
    }
    return true;
  }
}

/// Errors that are not the app's fault: no internet, a slow or refusing server (they already show plain words).
const _notAppProblems = {
  'ApiException', 'OfflineException', 'SlowServerException', 'AccountReadyException',
  'SocketException', 'ClientException', 'TimeoutException', 'HandshakeException', 'HttpException',
};

/// What is sent for one error, or null when it is not an app problem: the error in one line, the app's code lines
/// (the first 40 lines of the stack), the screen's file it happened in, the app version and the phone kind.
Map<String, dynamic>? crashReport(Object error, StackTrace? stack, {String kind = 'uncaught'}) {
  if (_notAppProblems.contains(error.runtimeType.toString())) return null;
  final text = '$error'.replaceAll(RegExp(r'\s+'), ' ').trim();
  final message = text.startsWith('${error.runtimeType}') ? text : '${error.runtimeType}: $text';
  final lines = '${stack ?? ''}'.split('\n').where((l) => l.trim().isNotEmpty).take(40).toList();
  final screen = RegExp(r'package:wama_mobile/(screens/[\w/]+\.dart)').firstMatch(lines.join('\n'))?.group(1);
  return {
    'kind': kind == 'flutter' ? 'flutter' : 'uncaught',
    'message': message.length > 500 ? message.substring(0, 500) : message,
    'stack': lines.join('\n'),
    'screen': ?screen,
    'appVersion': AppConfig.version,
    'platform': kIsWeb ? 'web' : defaultTargetPlatform.name,
  };
}
