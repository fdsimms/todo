import AVFoundation
import ExpoModulesCore

/// Whether the phone's sound is going to headphones. The silent switch mutes
/// the speaker but is meant to leave headphones alone, and expo-audio has no
/// way to ask where the sound is going, so a workout's rest chime asks here
/// (src/utils/restChime.ts) and decides whether to play through the switch.
///
/// Reads `currentRoute` and nothing else: it neither activates the audio
/// session nor changes its category.
public class TodoAudioRouteModule: Module {
  private static let headphonePorts: Set<AVAudioSession.Port> = [
    .headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .usbAudio,
  ]

  public func definition() -> ModuleDefinition {
    Name("TodoAudioRoute")

    Function("headphonesConnected") { () -> Bool in
      AVAudioSession.sharedInstance().currentRoute.outputs.contains { Self.headphonePorts.contains($0.portType) }
    }
  }
}
