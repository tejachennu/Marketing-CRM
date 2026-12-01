import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hive_ce_flutter/hive_ce_flutter.dart';
import 'package:wama_mobile/data/local_store.dart';

/// The data kept on the phone is encrypted, and what an older version kept unencrypted moves over without loss.
void main() {
  test('older plain data moves into encrypted boxes once, and the file no longer holds it as plain text', () async {
    final dir = await Directory.systemTemp.createTemp('wama_store');
    // An older version: no key
    final old = LocalStore();
    await old.open(path: dir.path);
    await old.write('contacts', {'items': ['Asha secret-phone-9876543210']});
    await Hive.close();

    final key = Hive.generateSecureKey();
    var marked = false;
    final store = LocalStore();
    await store.open(path: dir.path, key: key, migrated: () async => marked, markMigrated: () async => marked = true);
    expect(marked, isTrue);
    expect(store.read('contacts')?['items'], ['Asha secret-phone-9876543210']);
    await Hive.close();

    final bytes = await File('${dir.path}/cache.hive').readAsBytes();
    expect(String.fromCharCodes(bytes).contains('9876543210'), isFalse, reason: 'the phone number is still readable on disk');

    // Next start: already moved, opened with the same key
    final again = LocalStore();
    await again.open(path: dir.path, key: key, migrated: () async => marked, markMigrated: () async {});
    expect(again.read('contacts')?['items'], ['Asha secret-phone-9876543210']);
    await Hive.close();
    await dir.delete(recursive: true);
  });
}
