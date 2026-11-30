import 'package:flutter/material.dart';

import '../../data/format.dart';
import '../../ui/theme.dart';

/// One plan, as on the web's plan picker: name, price, what it is for, what it includes (tap to see
/// all), and the button to move to it. [action] is null in store builds (plans are bought on the web).
class PlanCard extends StatelessWidget {
  const PlanCard({
    super.key,
    required this.plan,
    required this.current,
    required this.pending,
    required this.currentPrice,
    this.approve = false,
    this.busy = false,
    this.onChoose,
  });

  final Map plan;
  final bool current;
  final bool pending;
  final num currentPrice;

  /// The change to this plan still needs its monthly auto-pay approved (Razorpay was closed half way): the button
  /// stays on to approve it, even when this is already the plan in use (an upgrade paid for this month)
  final bool approve;
  final bool busy;
  final VoidCallback? onChoose;

  @override
  Widget build(BuildContext context) {
    final price = (plan['price'] as num?) ?? 0;
    final features = ((plan['features'] as List?) ?? const [])
        .map((f) => '$f')
        .toList();
    final label = approve
        ? 'Approve monthly auto-pay'
        : current
        ? 'Your plan'
        : pending
        ? 'Starts on your bill date'
        : price > currentPrice
        ? 'Upgrade to ${plan['name']}'
        : 'Switch to ${plan['name']}';
    // A Material (not a decorated box) so the tile's tap ripple shows on the card's colour
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: current ? Brand.bubble : Colors.white,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          side: BorderSide(
            color: current ? Brand.blue : Brand.line,
            width: current ? 1.5 : 1,
          ),
          borderRadius: BorderRadius.circular(14),
        ),
        child: Theme(
          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            tilePadding: const EdgeInsets.fromLTRB(14, 6, 10, 0),
            childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
            expandedCrossAxisAlignment: CrossAxisAlignment.start,
            title: Row(
              children: [
                Flexible(
                  child: Text(
                    '${plan['name']}',
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                if (current) ...[
                  const SizedBox(width: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: Brand.blue,
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: const Text(
                      'Current',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],
              ],
            ),
            subtitle: Padding(
              padding: const EdgeInsets.only(top: 2, bottom: 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(
                          text: formatInr(price),
                          style: const TextStyle(
                            fontSize: 20,
                            fontWeight: FontWeight.w700,
                            color: Brand.text,
                          ),
                        ),
                        const TextSpan(
                          text: ' / month',
                          style: TextStyle(color: Brand.muted),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    '${plan['tagline'] ?? ''}',
                    style: const TextStyle(color: Brand.textSoft, fontSize: 13),
                  ),
                ],
              ),
            ),
            children: [
              for (final f in features)
                // "Everything in Business, plus:" is a small heading, not a tick
                if (f.endsWith(':'))
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6, top: 2),
                    child: Text(
                      f.substring(0, f.length - 1).toUpperCase(),
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.4,
                        color: Brand.muted,
                      ),
                    ),
                  )
                else
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.check, size: 17, color: Brand.blue),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            f,
                            style: const TextStyle(fontSize: 13.5),
                          ),
                        ),
                      ],
                    ),
                  ),
              if (onChoose != null || current || pending)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: busy || (!approve && (current || pending))
                          ? null
                          : onChoose,
                      child: busy
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : Text(label, textAlign: TextAlign.center),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
