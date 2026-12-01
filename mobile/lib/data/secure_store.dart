import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:hive_ce_flutter/hive_ce_flutter.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

/// Secrets kept in the phone's own locked store (Android Keystore / iOS Keychain), never in plain files
/// (security review, 1 Dec 2026: "no one can hack our application"):
/// - the key that encrypts everything the app keeps on the phone (customers, chats, bills: [LocalStore]);
/// - the sign-in (Supabase session), which the library would otherwise keep in plain SharedPreferences.
const _secure = FlutterSecureStorage();

const _dataKeyName = 'wama_local_data_key_v1';

/// The AES-256 key for the app's local data. Made once on this phone (random, 32 bytes) and kept in the locked store.
Future<List<int>> localDataKey() async {
  final saved = await _secure.read(key: _dataKeyName);
  if (saved != null) {
    try {
      final key = base64Decode(saved);
      if (key.length == 32) return key;
    } catch (_) {}
  }
  final key = Hive.generateSecureKey();
  await _secure.write(key: _dataKeyName, value: base64Encode(key));
  return key;
}

/// The sign-in kept in the locked store instead of plain SharedPreferences. A session saved by an older version of
/// the app is moved over (and removed from the old place) the first time, so nobody is signed out by the update.
class SecureSessionStorage extends LocalStorage {
  SecureSessionStorage({required this.supabaseUrl});
  final String supabaseUrl;

  String get _key => 'sb-${Uri.parse(supabaseUrl).host.split('.').first}-auth-token';

  @override
  Future<void> initialize() async {
    if (await _secure.containsKey(key: _key)) return;
    // Older versions kept the session in SharedPreferences under the same name
    final old = SharedPreferencesLocalStorage(persistSessionKey: _key);
    try {
      await old.initialize();
      final session = await old.accessToken();
      if (session != null && session.isNotEmpty) await _secure.write(key: _key, value: session);
      await old.removePersistedSession();
    } catch (_) {}
  }

  @override
  Future<bool> hasAccessToken() => _secure.containsKey(key: _key);

  @override
  Future<String?> accessToken() => _secure.read(key: _key);

  @override
  Future<void> removePersistedSession() => _secure.delete(key: _key);

  @override
  Future<void> persistSession(String persistSessionString) => _secure.write(key: _key, value: persistSessionString);
}

const _migratedName = 'wama_local_data_encrypted_v1';

/// Whether the data an older version kept unencrypted has been moved into the encrypted store
Future<bool> localDataMigrated() async => (await _secure.read(key: _migratedName)) == '1';
Future<void> markLocalDataMigrated() => _secure.write(key: _migratedName, value: '1');
