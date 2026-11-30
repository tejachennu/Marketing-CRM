import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../data/app_state.dart';
import '../screens/explainers/explainer_content.dart';
import '../screens/explainers/explainer_player.dart';
import '../screens/onboarding/setup_call_screen.dart';
import 'theme.dart';
import 'whatsapp_lock.dart' show supportWhatsApp;
import 'widgets.dart';

/// For a business that has not finished setting up (owner, 1 Dec 2026: "for unsetup user show the demo videos and the
/// contact us for the setup"): short videos of how it works, and our team setting it up with them (the setup call, or
/// WhatsApp us). Owners and admins get the setup call; staff are asked to tell the owner.
class SetupHelpCard extends StatelessWidget {
  const SetupHelpCard({super.key, this.title, this.text, this.margin = const EdgeInsets.fromLTRB(16, 8, 16, 8), this.canHide = true, this.whatsApp = true});

  final String? title;
  final String? text;
  final EdgeInsets margin;

  /// "Hide for now" (a week) on home screens; never on a locked screen
  final bool canHide;

  /// The "WhatsApp us" button (the WhatsApp lock already has its own)
  final bool whatsApp;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final owner = app.can('settings');
    final seen = watchedVideos(app);
    Future<void> whatsAppUs() async {
      final words = Uri.encodeComponent('Hi, please help me set up ${app.orgName} on WAMA CRM.');
      final ok = await launchUrl(Uri.parse('https://wa.me/$supportWhatsApp?text=$words'), mode: LaunchMode.externalApplication).catchError((_) => false);
      if (!ok && context.mounted) toast(context, 'Could not open WhatsApp. Message us on +91 83676 29608.');
    }

    return Container(
      margin: margin,
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: Brand.line)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: const BoxDecoration(color: Brand.blueSoft, shape: BoxShape.circle),
                child: const Icon(Icons.support_agent, color: Brand.blue),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title ?? 'Let us set it up with you', style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 2),
                    Text(
                      text ?? 'Watch how it works in a minute. Our team then sets up your WhatsApp, services or products with you, free.',
                      style: const TextStyle(color: Brand.textSoft, height: 1.35),
                    ),
                  ],
                ),
              ),
              if (canHide)
                IconButton(
                  tooltip: 'Hide for now',
                  visualDensity: VisualDensity.compact,
                  onPressed: app.hideSetupHelp,
                  icon: const Icon(Icons.close, size: 20, color: Brand.muted),
                ),
            ],
          ),
          const SizedBox(height: 12),
          // The videos, in a row you can swipe
          SizedBox(
            height: 116,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: explainers.length,
              separatorBuilder: (_, _) => const SizedBox(width: 10),
              itemBuilder: (context, i) => _VideoTile(video: explainers[i], seen: seen.contains(explainers[i].id)),
            ),
          ),
          const SizedBox(height: 12),
          if (owner)
            FilledButton.icon(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(46)),
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const SetupCallScreen())),
              icon: const Icon(Icons.call_outlined),
              label: const Text('Get free setup help'),
            )
          else
            const Text('Ask the owner to tap "Get free setup help". Our team sets it up for free.', style: TextStyle(color: Brand.textSoft)),
          if (whatsApp) ...[
            const SizedBox(height: 8),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(44)),
              onPressed: whatsAppUs,
              icon: const Icon(Icons.chat_outlined),
              label: const Text('WhatsApp us'),
            ),
          ],
        ],
      ),
    );
  }
}

class _VideoTile extends StatelessWidget {
  const _VideoTile({required this.video, required this.seen});
  final Explainer video;
  final bool seen;
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: 'Watch: ${video.title.of('en')}',
    child: Material(
      color: const Color(0xFF0B141A),
      borderRadius: BorderRadius.circular(14),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => openExplainer(context, video.id),
        child: SizedBox(
          width: 150,
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(video.icon, color: Colors.white70, size: 20),
                    const Spacer(),
                    Container(
                      width: 30,
                      height: 30,
                      decoration: const BoxDecoration(color: Brand.green, shape: BoxShape.circle),
                      child: Icon(seen ? Icons.replay : Icons.play_arrow_rounded, color: Colors.white, size: 20),
                    ),
                  ],
                ),
                const Spacer(),
                Text(
                  video.title.of('en'),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  textScaler: TextScaler.linear(MediaQuery.textScalerOf(context).scale(1).clamp(1, 1.15)),
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 13, height: 1.2),
                ),
                Text(
                  seen ? 'Watched · ${video.seconds} s' : '${video.seconds} s',
                  maxLines: 1,
                  textScaler: TextScaler.linear(MediaQuery.textScalerOf(context).scale(1).clamp(1, 1.15)),
                  style: const TextStyle(color: Colors.white60, fontSize: 11.5),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}
