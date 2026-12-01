import 'package:flutter/material.dart';

import '../data/app_state.dart';
import '../screens/explainers/explainer_content.dart';
import '../screens/explainers/explainer_player.dart';
import 'theme.dart';

/// For a business that has not finished setting up: only the short videos of how it works (owner, 1 Dec 2026: "for the
/// unsetuped one don't show anything only show the videos"). A swipe row with a tick for watched ones; × hides it for a
/// week on home screens.
class SetupHelpCard extends StatelessWidget {
  const SetupHelpCard({super.key, this.margin = const EdgeInsets.fromLTRB(16, 8, 16, 8), this.canHide = true});

  final EdgeInsets margin;

  /// "Hide for now" (a week) on home screens; never on a locked screen
  final bool canHide;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final seen = watchedVideos(app);
    return Padding(
      padding: margin,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Expanded(child: Text('See how it works', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700))),
              if (canHide)
                IconButton(
                  tooltip: 'Hide for now',
                  visualDensity: VisualDensity.compact,
                  onPressed: app.hideSetupHelp,
                  icon: const Icon(Icons.close, size: 20, color: Brand.muted),
                ),
            ],
          ),
          const SizedBox(height: 6),
          SizedBox(
            height: 116,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: explainers.length,
              separatorBuilder: (_, _) => const SizedBox(width: 10),
              itemBuilder: (context, i) => _VideoTile(video: explainers[i], seen: seen.contains(explainers[i].id)),
            ),
          ),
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
