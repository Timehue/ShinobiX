import 'package:flutter/material.dart';

/// First launch can fail before the website has installed its offline page.
/// Keep the copy and retry action in sync with public/offline.html.
class OfflineScreen extends StatelessWidget {
  const OfflineScreen({super.key, required this.onRetry});

  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final compact = MediaQuery.sizeOf(context).height < 460;
    final text = Theme.of(context).textTheme;

    return DecoratedBox(
      decoration: const BoxDecoration(
        gradient: RadialGradient(
          center: Alignment.topCenter,
          radius: 1.2,
          colors: [Color(0xFF302322), Color(0xFF100F10)],
        ),
      ),
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(18),
          child: Container(
            constraints: const BoxConstraints(maxWidth: 440),
            decoration: BoxDecoration(
              color: const Color(0xFF1A1616),
              border: Border.all(color: const Color(0xFF8A663E)),
            ),
            padding: EdgeInsets.symmetric(
              horizontal: 20,
              vertical: compact ? 16 : 28,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (!compact) ...[
                  ClipOval(
                    child: Transform.scale(
                      scale: 1.25,
                      child: Image.asset(
                        'assets/splash_mark.webp',
                        width: 108,
                        height: 108,
                        excludeFromSemantics: true,
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                ],
                Text(
                  'SHINOBI JOURNEY',
                  style: text.labelLarge?.copyWith(
                    color: const Color(0xFFEBB969),
                    letterSpacing: 2,
                    fontWeight: FontWeight.bold,
                  ),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 8),
                Semantics(
                  header: true,
                  liveRegion: true,
                  child: Text(
                    'You are offline',
                    style: text.headlineMedium?.copyWith(
                      color: const Color(0xFFF6EBD5),
                      fontFamily: 'serif',
                    ),
                    textAlign: TextAlign.center,
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  'Reconnect to Wi-Fi or mobile data to return to your village.',
                  style: text.bodyLarge?.copyWith(
                    color: const Color(0xFFE0D2BE),
                  ),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 20),
                FilledButton(
                  onPressed: onRetry,
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(208, 52),
                    backgroundColor: const Color(0xFFEABD72),
                    foregroundColor: const Color(0xFF221710),
                    side: const BorderSide(color: Color(0xFFFFE6A4)),
                    shape: const RoundedRectangleBorder(),
                    textStyle: text.titleMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  child: const Text('Try again', textAlign: TextAlign.center),
                ),
                const SizedBox(height: 16),
                Text(
                  'Your last confirmed save is safe on the server.',
                  style: text.bodyMedium?.copyWith(
                    color: const Color(0xFFC4B6A1),
                  ),
                  textAlign: TextAlign.center,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
