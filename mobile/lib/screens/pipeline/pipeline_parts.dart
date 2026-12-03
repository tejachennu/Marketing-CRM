import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/app_state.dart';
import '../../data/pipeline_logic.dart';
import '../../data/team_logic.dart' show canTakeWork, firstName, shareEvenly;
import '../../ui/theme.dart';
import '../../ui/widgets.dart';
import '../chats/chat_screen.dart';

/// What the Sales Pipeline screens share. The look (owner, 30 Nov 2026: "its heavy need simple and unique design"):
/// white pages, words instead of boxes, one green, red only for what is late; the team as a row of faces; a deal's
/// stage as a thin line of steps.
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
  int stageIndex(Object? id) => stages.indexWhere((s) => s['id'] == id);

  /// Teammates who can take deals, you first: never a viewer or an agent set to "only look" (the server refuses them,
  /// and a task given to them could never be ticked).
  List<Map<String, dynamic>> get takers {
    final list = team.where(canTakeWork).toList();
    list.sort((a, b) => a['id'] == me ? -1 : b['id'] == me ? 1 : 0);
    return list;
  }

  /// [takers], plus whoever [keep] is (a picker must always hold its current choice).
  List<Map<String, dynamic>> takersWith(Object? keep) {
    final list = takers;
    if (keep != null && !list.any((m) => m['id'] == keep)) list.addAll(team.where((m) => m['id'] == keep));
    return list;
  }
}

/// The follow-up as words with a small clock: red when late, green today, grey later.
class FollowText extends StatelessWidget {
  const FollowText(this.iso, {super.key, this.empty, this.size = 13});
  final String? iso;

  /// Shown when there is no follow-up (null: nothing).
  final String? empty;
  final double size;

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final state = followUpState(iso, now);
    if (state == 'none') {
      return empty == null ? const SizedBox.shrink() : Text(empty!, style: TextStyle(fontSize: size, color: Brand.faint));
    }
    final color = state == 'overdue' ? Brand.red : state == 'today' ? Brand.blue : Brand.muted;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.schedule, size: size + 1, color: color),
        const SizedBox(width: 3),
        Flexible(child: Text(followUpText(iso, now), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: size, color: color, fontWeight: state == 'later' ? FontWeight.w500 : FontWeight.w600))),
      ],
    );
  }
}

/// A teammate's small picture and first name ("You", "No one").
class OwnerTag extends StatelessWidget {
  const OwnerTag(this.name, {super.key});
  final String name;
  @override
  Widget build(BuildContext context) {
    final nobody = name == 'No owner';
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        nobody
            ? const Icon(Icons.person_off_outlined, size: 15, color: Brand.faint)
            : name == 'You'
            ? const Icon(Icons.person, size: 16, color: Brand.blue)
            : Avatar(name, size: 17),
        const SizedBox(width: 4),
        Flexible(child: Text(nobody ? 'No one' : firstName(name), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: nobody ? Brand.faint : Brand.textSoft, fontWeight: FontWeight.w500))),
      ],
    );
  }
}

/// A deal's stage as small steps: done and current in green, the rest grey.
class StageMeter extends StatelessWidget {
  const StageMeter({super.key, required this.count, required this.at, this.width = 26, this.height = 4});
  final int count;
  final int at;
  final double width;
  final double height;
  @override
  Widget build(BuildContext context) {
    if (count <= 0) return const SizedBox.shrink();
    final gap = count > 1 ? 2.0 : 0.0;
    final step = (width - gap * (count - 1)) / count;
    return SizedBox(
      width: width,
      height: height,
      child: Row(
        children: [
          for (var i = 0; i < count; i++) ...[
            if (i > 0) SizedBox(width: gap),
            Container(width: step, height: height, decoration: BoxDecoration(color: i <= at ? Brand.blue : Brand.line, borderRadius: BorderRadius.circular(height))),
          ],
        ],
      ),
    );
  }
}

/// One deal in a list: picture, customer, value; the deal and its stage; when to follow up and who has it.
/// No boxes: words and one line under it, like a chat list.
class DealRow extends StatelessWidget {
  const DealRow({super.key, required this.deal, required this.boot, required this.onTap, this.picked, this.onLongPress, this.trailing, this.showStage = false});
  final Map<String, dynamic> deal;
  final PipelineBoot boot;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;

  /// Picking deals to give out: a green tick on the picture when picked.
  final bool? picked;
  final Widget? trailing;
  final bool showStage;

  @override
  Widget build(BuildContext context) {
    final status = '${deal['status'] ?? 'active'}';
    final hot = deal['priority'] == 'high' && status == 'active';
    final name = dealCustomer(deal);
    final stageAt = boot.stageIndex(deal['pipeline_stage_id']);
    final closedText = switch (status) {
      'won' => 'Won${deal['won_at'] != null ? ' · ${formatWhenShort('${deal['won_at']}')}' : ''}',
      'lost' => 'Lost${'${deal['won_lost_reason'] ?? ''}'.isNotEmpty ? ' · ${deal['won_lost_reason']}' : ''}',
      _ => statusLabels[status] ?? status,
    };
    return Material(
      color: picked == true ? Brand.blueSoft : Colors.white,
      child: InkWell(
        onTap: onTap,
        onLongPress: onLongPress,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 8, 0),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Avatar(name, size: 46),
                    if (picked == true)
                      Positioned(
                        right: -2,
                        bottom: -2,
                        child: Container(
                          decoration: BoxDecoration(color: Brand.blue, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2)),
                          padding: const EdgeInsets.all(2),
                          child: const Icon(Icons.check, size: 14, color: Colors.white),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Container(
                  padding: const EdgeInsets.only(bottom: 10, right: 8),
                  decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Brand.line))),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          // The name takes all the room the value leaves (a Spacer would halve it)
                          Expanded(
                            child: Row(
                              children: [
                                Flexible(child: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: Brand.text))),
                                if (hot) const Padding(padding: EdgeInsets.only(left: 4), child: Icon(Icons.local_fire_department, size: 16, color: Brand.blue)),
                              ],
                            ),
                          ),
                          if (deal['value'] != null) Padding(padding: const EdgeInsets.only(left: 8), child: Text(dealMoney(deal['value'], short: true), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Brand.text))),
                        ],
                      ),
                      const SizedBox(height: 2),
                      Row(
                        children: [
                          Flexible(child: Text('${deal['title'] ?? 'Untitled deal'}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14, color: Brand.muted))),
                          if (showStage && status == 'active' && stageAt >= 0) ...[
                            const SizedBox(width: 8),
                            StageMeter(count: boot.stages.length, at: stageAt),
                          ],
                        ],
                      ),
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          if (status == 'active')
                            Flexible(child: FollowText(deal['next_follow_up_at'] as String?, empty: showStage ? boot.stageName(deal['pipeline_stage_id']) : 'No follow-up'))
                          else
                            Flexible(child: Text(closedText, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: status == 'won' ? Brand.blue : Brand.muted))),
                          if (boot.seeAll) ...[
                            const SizedBox(width: 10),
                            OwnerTag(boot.who(deal['assigned_to'])),
                          ],
                        ],
                      ),
                    ],
                  ),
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

/// "1 Dec" from a time (closed deals in lists).
String formatWhenShort(String iso) {
  final t = DateTime.tryParse(iso);
  if (t == null) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  final ist = t.toUtc().add(const Duration(hours: 5, minutes: 30));
  return '${ist.day} ${months[ist.month - 1]}';
}

/// The team as a row of faces (everyone, me, each teammate, no one): tap one to see only their deals. A small number
/// on each face is how many open deals they have; a red dot means one of them is late.
class PeopleStrip extends StatelessWidget {
  const PeopleStrip({super.key, required this.boot, required this.deals, required this.selected, required this.onSelect});
  final PipelineBoot boot;
  final List<Map<String, dynamic>> deals;
  final String selected;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    int count(String id) => dealsOf(deals, id, boot.me).length;
    bool late(String id) => dealsOf(deals, id, boot.me).any((d) => followUpState(d['next_follow_up_at'] as String?, now) == 'overdue');
    final people = [
      ('', 'Everyone', null),
      ('me', 'Me', '${boot.team.where((m) => m['id'] == boot.me).firstOrNull?['full_name'] ?? 'Me'}'),
      for (final m in boot.takers.where((m) => m['id'] != boot.me)) ('${m['id']}', firstName('${m['full_name'] ?? m['email'] ?? 'Teammate'}'), '${m['full_name'] ?? m['email'] ?? 'Teammate'}'),
      ('none', 'No one', null),
    ];
    return SizedBox(
      height: 92,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        children: [
          for (final (id, label, avatarName) in people)
            _Face(
              label: label,
              picked: selected == id,
              count: count(id),
              late: late(id),
              onTap: () => onSelect(id),
              child: switch (id) {
                '' => const _IconFace(Icons.groups_outlined),
                'none' => const _IconFace(Icons.person_off_outlined, grey: true),
                _ => Avatar('$avatarName', size: 50),
              },
            ),
        ],
      ),
    );
  }
}

class _IconFace extends StatelessWidget {
  const _IconFace(this.icon, {this.grey = false});
  final IconData icon;
  final bool grey;
  @override
  Widget build(BuildContext context) => Container(
    width: 50,
    height: 50,
    decoration: BoxDecoration(color: grey ? Brand.page : Brand.blueSoft, shape: BoxShape.circle),
    child: Icon(icon, color: grey ? Brand.muted : Brand.blue, size: 24),
  );
}

class _Face extends StatelessWidget {
  const _Face({required this.label, required this.picked, required this.count, required this.late, required this.onTap, required this.child});
  final String label;
  final bool picked;
  final int count;
  final bool late;
  final VoidCallback onTap;
  final Widget child;
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    selected: picked,
    label: '$label, $count open',
    child: InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: SizedBox(
        width: 68,
        child: Column(
          children: [
            const SizedBox(height: 6),
            Stack(
              clipBehavior: Clip.none,
              children: [
                // A green ring round the picked face, like a status ring
                Container(
                  padding: const EdgeInsets.all(2.5),
                  decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: picked ? Brand.blue : Colors.transparent, width: 2.5)),
                  child: child,
                ),
                if (count > 0)
                  Positioned(
                    right: -4,
                    bottom: 0,
                    child: Container(
                      constraints: const BoxConstraints(minWidth: 20),
                      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                      decoration: BoxDecoration(color: picked ? Brand.blue : Brand.textSoft, borderRadius: BorderRadius.circular(10), border: Border.all(color: Colors.white, width: 2)),
                      child: Text('$count', textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700)),
                    ),
                  ),
                if (late)
                  Positioned(
                    right: 2,
                    top: 0,
                    child: Container(width: 11, height: 11, decoration: BoxDecoration(color: Brand.red, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2))),
                  ),
              ],
            ),
            const SizedBox(height: 4),
            Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, color: picked ? Brand.blue : Brand.textSoft, fontWeight: picked ? FontWeight.w700 : FontWeight.w500)),
          ],
        ),
      ),
    ),
  );
}

/// Tabs like WhatsApp's: words, the picked one green with a line under it. Stays at the top while scrolling.
class TabsHeader extends SliverPersistentHeaderDelegate {
  TabsHeader({required this.labels, required this.picked, required this.onPick, this.badges = const {}});
  final List<String> labels;
  final int picked;
  final ValueChanged<int> onPick;
  final Map<int, int> badges;

  @override
  double get minExtent => 48;
  @override
  double get maxExtent => 48;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlapsContent) => Container(
    color: Colors.white,
    child: Column(
      children: [
        Expanded(
          child: Row(
            children: [
              for (var i = 0; i < labels.length; i++)
                Expanded(
                  child: InkWell(
                    onTap: () => onPick(i),
                    child: Container(
                      alignment: Alignment.center,
                      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: i == picked ? Brand.blue : Colors.transparent, width: 3))),
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(labels[i], style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: i == picked ? Brand.blue : Brand.muted)),
                            if ((badges[i] ?? 0) > 0) ...[
                              const SizedBox(width: 5),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                                decoration: BoxDecoration(color: i == picked ? Brand.blue : Brand.green, borderRadius: BorderRadius.circular(10)),
                                child: Text('${badges[i]}', style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700)),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        const Divider(height: 1, thickness: 1, color: Brand.line),
      ],
    ),
  );

  @override
  bool shouldRebuild(TabsHeader old) => old.picked != picked || old.labels.join() != labels.join() || old.badges.toString() != badges.toString();
}

/// A small green section name, like WhatsApp's settings ("Late · 3").
class GreenLabel extends StatelessWidget {
  const GreenLabel(this.text, {super.key, this.red = false, this.trailing});
  final String text;
  final bool red;
  final Widget? trailing;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 16, 12, 4),
    child: Row(
      children: [
        Expanded(child: Text(text, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: red ? Brand.red : Brand.blue))),
        ?trailing,
      ],
    ),
  );
}

/// A row of words to pick from (stages, Open / Won / Lost, kinds of note): the picked one on soft green, no boxes.
class WordTabs<T> extends StatelessWidget {
  const WordTabs({super.key, required this.items, required this.picked, required this.onPick, this.padding = const EdgeInsets.fromLTRB(10, 8, 10, 6)});
  final List<(T, String)> items;
  final T picked;
  final ValueChanged<T>? onPick;
  final EdgeInsets padding;
  @override
  Widget build(BuildContext context) => SizedBox(
    height: 34 + padding.vertical,
    child: ListView(
      scrollDirection: Axis.horizontal,
      padding: padding,
      children: [
        for (final (value, label) in items)
          Padding(
            padding: const EdgeInsets.only(right: 4),
            child: Material(
              color: value == picked ? Brand.blueSoft : Colors.transparent,
              borderRadius: BorderRadius.circular(18),
              child: InkWell(
                borderRadius: BorderRadius.circular(18),
                onTap: onPick == null ? null : () => onPick!(value),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                  child: Text(label, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: value == picked ? Brand.blue : Brand.muted)),
                ),
              ),
            ),
          ),
      ],
    ),
  );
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
  /// "WhatsApp" or "Instagram": which chat goes with the deal
  String chatName = 'WhatsApp',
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
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              ),
              for (final m in boot.takers.where((m) => !leaveOut.contains('${m['id']}')))
                ListTile(
                  leading: Avatar('${m['full_name'] ?? m['email'] ?? '?'}', size: 40),
                  title: Text(m['id'] == boot.me ? '${m['full_name'] ?? 'Me'} (you)' : '${m['full_name'] ?? m['email'] ?? 'Teammate'}', style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: openDeals.containsKey('${m['id']}') ? Text('Has ${dealsLabel(openDeals['${m['id']}']!)}') : null,
                  trailing: '${m['id']}' == '$current' ? const Icon(Icons.check, color: Brand.blue) : null,
                  onTap: () => Navigator.pop(sheet, GiveChoice('${m['id']}', withChat: chatSwitch && withChat)),
                ),
              if (allowNobody)
                ListTile(
                  leading: const CircleAvatar(radius: 20, backgroundColor: Brand.page, child: Icon(Icons.person_off_outlined, color: Brand.muted)),
                  title: const Text('No one for now'),
                  trailing: current == null ? const Icon(Icons.check, color: Brand.blue) : null,
                  onTap: () => Navigator.pop(sheet, const GiveChoice(null)),
                ),
              if (chatSwitch) ...[
                const Divider(height: 1),
                SwitchListTile(
                  value: withChat,
                  onChanged: (v) => setSheet(() => withChat = v),
                  title: Text('Their $chatName chat goes too'),
                  subtitle: const Text('One person talks to the customer and follows the deal'),
                ),
              ],
            ],
          ),
        ),
      ),
    ),
  );
}

String dealsLabel(int n) => n == 1 ? '1 open deal' : '$n open deals';

/// Share deals between people: tick who takes part; they go one by one, starting with whoever has the fewest.
/// Returns person → deal ids, and whether the chats go too.
Future<({Map<String, List<String>> plan, bool withChat})?> pickShare(
  BuildContext context, {
  required PipelineBoot boot,
  required List<String> ids,
  required Map<String, int> load,
  String? title,
  Set<String> leaveOut = const {},
}) {
  final people = boot.takers.where((m) => !leaveOut.contains('${m['id']}')).toList();
  final picked = <String>{for (final m in people) '${m['id']}'};
  var withChat = true;
  return showModalBottomSheet<({Map<String, List<String>> plan, bool withChat})>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (sheet) => StatefulBuilder(
      builder: (sheet, setSheet) {
        final order = [for (final m in people) '${m['id']}'].where(picked.contains).toList();
        final plan = shareEvenly(ids, order, load);
        return SafeArea(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(sheet).height * 0.85),
            child: ListView(
              shrinkWrap: true,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 2),
                  child: Text(title ?? 'Share ${ids.length == 1 ? '1 deal' : '${ids.length} deals'}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                ),
                const Padding(
                  padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
                  child: Text('Tick who takes part. Whoever has the fewest gets the next one, so the work stays even.', style: TextStyle(color: Brand.muted)),
                ),
                for (final m in people)
                  CheckboxListTile(
                    value: picked.contains('${m['id']}'),
                    onChanged: (v) => setSheet(() => v == true ? picked.add('${m['id']}') : picked.remove('${m['id']}')),
                    secondary: Avatar('${m['full_name'] ?? m['email'] ?? '?'}', size: 40),
                    title: Text(m['id'] == boot.me ? '${m['full_name'] ?? 'Me'} (you)' : '${m['full_name'] ?? m['email'] ?? 'Teammate'}', style: const TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: Text(
                      [
                        'Has ${load['${m['id']}'] ?? 0}',
                        if ((plan['${m['id']}']?.length ?? 0) > 0) 'gets ${plan['${m['id']}']!.length}',
                      ].join(' · '),
                      style: TextStyle(color: (plan['${m['id']}']?.length ?? 0) > 0 ? Brand.blue : Brand.muted, fontWeight: (plan['${m['id']}']?.length ?? 0) > 0 ? FontWeight.w600 : FontWeight.w400),
                    ),
                  ),
                const Divider(height: 1),
                SwitchListTile(
                  value: withChat,
                  onChanged: (v) => setSheet(() => withChat = v),
                  title: const Text('Their WhatsApp chats go too'),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                  child: FilledButton(
                    onPressed: order.isEmpty ? null : () => Navigator.pop(sheet, (plan: plan, withChat: withChat)),
                    child: Text(order.isEmpty ? 'Tick someone' : order.length == 1 ? 'Give all to ${firstName(boot.who(order.first))}' : 'Share between ${order.length}'),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    ),
  );
}

/// Press and hold a deal: the quick things to do with it.
Future<String?> dealActions(BuildContext context, {required PipelineBoot boot, required Map deal, bool canPick = false}) => showModalBottomSheet<String>(
  context: context,
  showDragHandle: true,
  builder: (sheet) => SafeArea(
    child: ListView(
      shrinkWrap: true,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 4),
          child: Text(dealCustomer(deal), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
          child: Text('${deal['title'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Brand.muted)),
        ),
        if (boot.canAssign) ListTile(leading: const Icon(Icons.person_add_alt), title: const Text('Give to someone'), onTap: () => Navigator.pop(sheet, 'give')),
        if (boot.canWrite && deal['status'] == 'active') ListTile(leading: const Icon(Icons.linear_scale), title: const Text('Move to another stage'), onTap: () => Navigator.pop(sheet, 'move')),
        ListTile(leading: const Icon(Icons.chat_outlined), title: const Text('WhatsApp'), onTap: () => Navigator.pop(sheet, 'chat')),
        ListTile(leading: const Icon(Icons.call_outlined), title: const Text('Call'), onTap: () => Navigator.pop(sheet, 'call')),
        if (canPick) ListTile(leading: const Icon(Icons.checklist), title: const Text('Pick several'), onTap: () => Navigator.pop(sheet, 'pick')),
      ],
    ),
  ),
);

/// Pick a stage (Move).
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
        for (var i = 0; i < boot.stages.length; i++)
          ListTile(
            leading: StageMeter(count: boot.stages.length, at: i, width: 36),
            title: Text('${boot.stages[i]['name']}'),
            trailing: boot.stages[i]['id'] == current ? const Icon(Icons.check, color: Brand.blue) : null,
            onTap: () => Navigator.pop(sheet, '${boot.stages[i]['id']}'),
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
Future<void> openCustomerChat(BuildContext context, AppState app, Map deal, String? conversationId, {String? channel}) async {
  if (conversationId != null) {
    final found = app.findChat(conversationId);
    final contact = deal['contact'] is Map ? deal['contact'] as Map : const {};
    final names = '${contact['name'] ?? ''}'.trim().split(' ');
    final conversation = found != null
        ? Map<String, dynamic>.from(found)
        : {
            'id': conversationId,
            'contact': {'id': contact['id'], 'first_name': names.first, 'last_name': names.skip(1).join(' '), 'phone_number': contact['phone']},
            if (channel == 'instagram' || dealFromInstagram(deal)) 'channel': 'instagram',
          };
    await Navigator.push(context, MaterialPageRoute(builder: (_) => ChatScreen(conversation: conversation)));
    return;
  }
  if (dealFromInstagram(deal)) return toast(context, 'This customer wrote on Instagram. Their chat is in the Instagram section.');
  final digits = dealPhone(deal);
  if (digits == null) return toast(context, 'This customer has no phone number saved.');
  final ok = await launchUrl(Uri.parse('https://wa.me/$digits'), mode: LaunchMode.externalApplication).catchError((_) => false);
  if (!ok && context.mounted) toast(context, 'Could not open WhatsApp.');
}
