import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/app_state.dart';
import '../../data/pipeline_logic.dart';
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import '../chats/chat_screen.dart';

/// What the Sales Pipeline screens share: the stages, the team and what this person may do (GET /api/pipeline,
/// kept on the phone), a deal row, the follow-up label, and the "Give to…" picker.
class PipelineBoot {
  PipelineBoot(Map<String, dynamic>? data, {String? fallbackMe})
    : stages = orderedStages([for (final s in (data?['stages'] as List? ?? const [])) Map<String, dynamic>.from(s as Map)]),
      team = [for (final t in (data?['team'] as List? ?? const [])) Map<String, dynamic>.from(t as Map)],
      me = '${(data?['me'] as Map?)?['id'] ?? fallbackMe ?? ''}',
      seeAll = (data?['me'] as Map?)?['seeAll'] != false,
      canAssign = (data?['me'] as Map?)?['canAssign'] == true,
      readOnly = (data?['me'] as Map?)?['readOnly'] == true,
      canManage = (data?['me'] as Map?)?['canManage'] == true;

  factory PipelineBoot.of(AppState app) => PipelineBoot(app.cached('pipeline'), fallbackMe: '${app.me?['user']?['id'] ?? ''}');

  final List<Map<String, dynamic>> stages;
  final List<Map<String, dynamic>> team;
  final String me;
  final bool seeAll;
  final bool canAssign;
  final bool readOnly;
  final bool canManage;

  bool get canWrite => !readOnly;
  String who(Object? id) => ownerName(team, id, me: me);
  String stageName(Object? id) => '${stages.firstWhere((s) => s['id'] == id, orElse: () => const {'name': '—'})['name']}';
}

/// The follow-up as a small label: red when overdue, green today.
class FollowPill extends StatelessWidget {
  const FollowPill(this.iso, {super.key, this.empty});
  final String? iso;

  /// Shown when there is no follow-up (null: nothing).
  final String? empty;

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final state = followUpState(iso, now);
    if (state == 'none') return empty == null ? const SizedBox.shrink() : Pill(empty!, icon: Icons.alarm_off);
    return Pill(followUpText(iso, now), tone: state == 'overdue' ? PillTone.red : state == 'today' ? PillTone.blue : PillTone.grey, icon: Icons.alarm);
  }
}

/// A teammate's small picture and name ("You", "No owner").
class OwnerTag extends StatelessWidget {
  const OwnerTag(this.name, {super.key});
  final String name;
  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      name == 'No owner' ? const Icon(Icons.person_off_outlined, size: 16, color: Brand.faint) : Avatar(name, size: 18),
      const SizedBox(width: 4),
      Flexible(child: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, color: name == 'No owner' ? Brand.faint : Brand.textSoft, fontWeight: FontWeight.w600))),
    ],
  );
}

/// One deal in a list: the customer, the deal, its value, the follow-up and who has it.
class DealRow extends StatelessWidget {
  const DealRow({super.key, required this.deal, required this.boot, required this.onTap, this.picked, this.onLongPress, this.trailing, this.showStage = false});
  final Map<String, dynamic> deal;
  final PipelineBoot boot;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;

  /// Picking deals to give out: shows a tick box.
  final bool? picked;
  final Widget? trailing;
  final bool showStage;

  @override
  Widget build(BuildContext context) {
    final status = '${deal['status'] ?? 'active'}';
    final hot = deal['priority'] == 'high';
    return Material(
      color: picked == true ? Brand.blueSoft : Colors.white,
      child: InkWell(
        onTap: onTap,
        onLongPress: onLongPress,
        child: Container(
          padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
          decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Brand.lineSoft))),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (picked != null)
                Padding(
                  padding: const EdgeInsets.only(right: 10, top: 8),
                  child: Icon(picked! ? Icons.check_circle : Icons.radio_button_unchecked, color: picked! ? Brand.blue : Brand.faint),
                )
              else
                Padding(padding: const EdgeInsets.only(right: 12), child: Avatar(dealCustomer(deal), size: 42)),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(dealCustomer(deal), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700, color: Brand.text)),
                        ),
                        const SizedBox(width: 8),
                        Text(deal['value'] == null ? '' : dealMoney(deal['value'], short: true), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Brand.text)),
                      ],
                    ),
                    const SizedBox(height: 2),
                    Text(
                      ['${deal['title'] ?? 'Untitled deal'}', if (showStage && status == 'active') boot.stageName(deal['pipeline_stage_id'])].join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 13.5, color: Brand.muted),
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        if (hot && status == 'active') const Pill('Hot', icon: Icons.local_fire_department),
                        if (status == 'active') FollowPill(deal['next_follow_up_at'] as String?),
                        if (status != 'active') Pill(statusLabels[status] ?? status, tone: status == 'won' ? PillTone.blue : status == 'lost' ? PillTone.red : PillTone.grey),
                        if (boot.seeAll) OwnerTag(boot.who(deal['assigned_to'])),
                      ],
                    ),
                  ],
                ),
              ),
              ?trailing,
            ],
          ),
        ),
      ),
    );
  }
}

/// Who gets it, and whether the customer's WhatsApp chat goes along.
class GiveChoice {
  const GiveChoice(this.to, {this.withChat = false});

  /// A teammate's id, or null for nobody.
  final String? to;
  final bool withChat;
}

/// "Give to…": the team (with each person's open deals when known), nobody, and the switch for the chat.
Future<GiveChoice?> pickPerson(
  BuildContext context, {
  required PipelineBoot boot,
  String title = 'Give to',
  Object? current,
  Set<String> leaveOut = const {},
  Map<String, int> openDeals = const {},
  bool chatSwitch = true,
  bool allowNobody = true,
}) {
  var withChat = true;
  return showModalBottomSheet<GiveChoice>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (sheet) => StatefulBuilder(
      builder: (sheet, setSheet) => SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(sheet).height * 0.8),
          child: ListView(
            shrinkWrap: true,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 4),
                child: Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              ),
              if (chatSwitch)
                SwitchListTile(
                  value: withChat,
                  onChanged: (v) => setSheet(() => withChat = v),
                  title: const Text('Their WhatsApp chat goes too'),
                  subtitle: const Text('The same person talks to the customer and follows the deal'),
                  secondary: const Icon(Icons.forum_outlined),
                ),
              const Divider(height: 1),
              if (allowNobody)
                ListTile(
                  leading: const Icon(Icons.person_off_outlined),
                  title: const Text('No one for now'),
                  trailing: current == null ? const Icon(Icons.check, color: Brand.blue) : null,
                  onTap: () => Navigator.pop(sheet, const GiveChoice(null)),
                ),
              for (final m in boot.team.where((m) => !leaveOut.contains('${m['id']}') && '${m['role'] ?? ''}'.toLowerCase() != 'viewer'))
                ListTile(
                  leading: Avatar('${m['full_name'] ?? m['email'] ?? '?'}', size: 36),
                  title: Text(m['id'] == boot.me ? '${m['full_name'] ?? 'Me'} (you)' : '${m['full_name'] ?? m['email'] ?? 'Teammate'}'),
                  subtitle: openDeals.containsKey('${m['id']}') ? Text('${openDeals['${m['id']}']} open deal${openDeals['${m['id']}'] == 1 ? '' : 's'}') : null,
                  trailing: '${m['id']}' == '$current' ? const Icon(Icons.check, color: Brand.blue) : null,
                  onTap: () => Navigator.pop(sheet, GiveChoice('${m['id']}', withChat: chatSwitch && withChat)),
                ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// Pick a stage (the board's Move).
Future<String?> pickStage(BuildContext context, PipelineBoot boot, Object? current) => showModalBottomSheet<String>(
  context: context,
  showDragHandle: true,
  builder: (sheet) => SafeArea(
    child: ListView(
      shrinkWrap: true,
      children: [
        const Padding(
          padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
          child: Text('Move to', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        ),
        for (final s in boot.stages)
          ListTile(
            title: Text('${s['name']}'),
            trailing: s['id'] == current ? const Icon(Icons.check, color: Brand.blue) : null,
            onTap: () => Navigator.pop(sheet, '${s['id']}'),
          ),
      ],
    ),
  ),
);

/// Call the customer.
Future<void> callCustomer(BuildContext context, String? digits) async {
  if (digits == null) return toast(context, 'This customer has no phone number saved.');
  final ok = await launchUrl(Uri.parse('tel:+$digits')).catchError((_) => false);
  if (!ok && context.mounted) toast(context, 'Could not start a call. The number is +$digits.');
}

/// The customer's chat in the app when there is one, else WhatsApp on this phone.
Future<void> openCustomerChat(BuildContext context, AppState app, Map deal, String? conversationId) async {
  if (conversationId != null) {
    final found = app.findChat(conversationId);
    final contact = deal['contact'] is Map ? deal['contact'] as Map : const {};
    final names = '${contact['name'] ?? ''}'.trim().split(' ');
    final conversation = found != null
        ? Map<String, dynamic>.from(found)
        : {
            'id': conversationId,
            'contact': {'id': contact['id'], 'first_name': names.first, 'last_name': names.skip(1).join(' '), 'phone_number': contact['phone']},
          };
    await Navigator.push(context, MaterialPageRoute(builder: (_) => ChatScreen(conversation: conversation)));
    return;
  }
  final digits = dealPhone(deal);
  if (digits == null) return toast(context, 'This customer has no phone number saved.');
  final ok = await launchUrl(Uri.parse('https://wa.me/$digits'), mode: LaunchMode.externalApplication).catchError((_) => false);
  if (!ok && context.mounted) toast(context, 'Could not open WhatsApp.');
}
