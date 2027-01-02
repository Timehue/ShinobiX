import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:in_app_update/in_app_update.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shinobi_app/src/app_update.dart';
import 'package:shinobi_app/src/play_experience.dart';

UpdatePlan plan({
  UpdateAvailability availability = UpdateAvailability.updateAvailable,
  InstallStatus installStatus = InstallStatus.unknown,
  int priority = 0,
  bool immediateAllowed = true,
  bool flexibleAllowed = true,
  bool promptDue = true,
}) =>
    planUpdate(
      availability: availability,
      installStatus: installStatus,
      priority: priority,
      immediateAllowed: immediateAllowed,
      flexibleAllowed: flexibleAllowed,
      promptDue: promptDue,
    );

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('an ordinary update downloads in the background', () {
    expect(plan(), UpdatePlan.flexible);
  });

  test('priority 4 and up blocks play until updated', () {
    expect(plan(priority: 3), UpdatePlan.flexible);
    expect(plan(priority: 4), UpdatePlan.immediate);
    expect(plan(priority: 5), UpdatePlan.immediate);
  });

  test('a finished download is offered as a restart before anything else', () {
    expect(plan(installStatus: InstallStatus.downloaded, availability: UpdateAvailability.updateNotAvailable),
        UpdatePlan.offerRestart);
  });

  test('nothing happens without an update, or when Play does not allow the type', () {
    expect(plan(availability: UpdateAvailability.updateNotAvailable), UpdatePlan.none);
    expect(plan(availability: UpdateAvailability.unknown), UpdatePlan.none);
    expect(plan(flexibleAllowed: false), UpdatePlan.none);
    expect(plan(priority: 4, immediateAllowed: false), UpdatePlan.none);
  });

  test('a declined update waits a day, but an accepted immediate update always resumes', () {
    expect(plan(promptDue: false), UpdatePlan.none);
    expect(plan(priority: 4, promptDue: false), UpdatePlan.none);
    expect(plan(availability: UpdateAvailability.developerTriggeredUpdateInProgress, promptDue: false),
        UpdatePlan.immediate);
  });

  group('Play update handoff', () {
    const channel = MethodChannel('de.ffuf.in_app_update/methods');
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    late PlayExperienceStore store;
    late List<String> calls;

    setUp(() async {
      SharedPreferences.setMockInitialValues({});
      store = await PlayExperienceStore.open();
      calls = [];
    });

    tearDown(() => messenger.setMockMethodCallHandler(channel, null));

    Future<void> check({
      UpdateAvailability availability = UpdateAvailability.updateAvailable,
      InstallStatus status = InstallStatus.unknown,
      int priority = 0,
      String? decline,
      bool restart = true,
    }) {
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call.method);
        if (decline == call.method) throw PlatformException(code: 'USER_DENIED_UPDATE');
        if (call.method != 'checkForUpdate') return null;
        return {
          'updateAvailability': availability.value,
          'installStatus': status.value,
          'immediateAllowed': true,
          'flexibleAllowed': true,
          'availableVersionCode': 10,
          'packageName': 'local.test',
          'updatePriority': priority,
        };
      });
      return checkForPlayUpdate(store: store, confirmRestart: () async {
        calls.add('confirmRestart');
        return restart;
      });
    }

    test('a flexible download restarts only with consent', () async {
      await check(restart: false);
      expect(calls, ['checkForUpdate', 'startFlexibleUpdate', 'confirmRestart']);
      calls.clear();
      await check(status: InstallStatus.downloaded);
      expect(calls, ['checkForUpdate', 'confirmRestart', 'completeFlexibleUpdate']);
    });

    test('a cancelled download leaves the game available and respects the prompt delay', () async {
      await check(decline: 'startFlexibleUpdate');
      await check();
      expect(calls, ['checkForUpdate', 'startFlexibleUpdate', 'checkForUpdate']);
    });

    test('an accepted immediate update resumes even during the prompt delay', () async {
      await check(priority: 4);
      await check(availability: UpdateAvailability.developerTriggeredUpdateInProgress);
      expect(calls, ['checkForUpdate', 'performImmediateUpdate', 'checkForUpdate', 'performImmediateUpdate']);
    });

    test('a missing Play service does not spend the prompt or block the next download', () async {
      await checkForPlayUpdate(store: store, confirmRestart: () async {
        calls.add('unexpected restart');
        return false;
      });
      expect(store.updateDue(DateTime.now().millisecondsSinceEpoch), isTrue);
      await check();
      expect(calls, ['checkForUpdate', 'startFlexibleUpdate', 'confirmRestart', 'completeFlexibleUpdate']);
    });
  });
}
