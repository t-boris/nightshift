// Records into a directory until interrupted: mic.m4a, and with --system the sound of this computer in
// system.m4a. With --live (only together with --system) it also writes short pieces of each track into live/, named
// mic-<milliseconds since the start>.m4a, so that the words can be read while the call goes on. A piece appears under its
// name only when it is complete. Only system frameworks. It prints "started" once sound is being captured.
import AVFoundation
import CoreGraphics
import ScreenCaptureKit

setvbuf(stdout, nil, _IONBF, 0)

func refuse(_ message: String) -> Never {
  print(message)
  exit(1)
}

let arguments = Array(CommandLine.arguments.dropFirst())
guard let folder = arguments.first else { refuse("Usage: nightshift-capture <directory> [--system]") }
let directory = URL(fileURLWithPath: folder, isDirectory: true)
let system = arguments.contains("--system")
let settings: [String: Any] = [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 1]
// A forgotten recording ends by itself.
let limit: TimeInterval = 4 * 3600
let live = arguments.contains("--live")
// How long one piece of the live track is.
let pieceSeconds = 10.0

func allowMicrophone() {
  let answered = DispatchSemaphore(value: 0)
  var granted = false
  AVCaptureDevice.requestAccess(for: .audio) { granted = $0; answered.signal() }
  answered.wait()
  if !granted {
    refuse("Recording is not allowed. In System Settings, Privacy & Security, Microphone, allow the app you start NightShift from, then try again.")
  }
}

/// One track, written as the samples arrive.
final class Track {
  let writer: AVAssetWriter
  let input: AVAssetWriterInput
  var began = false

  convenience init(_ name: String) throws {
    try self.init(url: directory.appendingPathComponent(name))
  }

  init(url: URL) throws {
    writer = try AVAssetWriter(outputURL: url, fileType: .m4a)
    input = AVAssetWriterInput(mediaType: .audio, outputSettings: settings)
    input.expectsMediaDataInRealTime = true
    writer.add(input)
  }

  /// Both tracks count from the same moment, so that their passages can be put in order.
  func add(_ sample: CMSampleBuffer, since origin: CMTime) {
    if !began {
      writer.startWriting()
      writer.startSession(atSourceTime: origin)
      began = true
    }
    if input.isReadyForMoreMediaData { input.append(sample) }
  }

  func close(_ done: DispatchGroup, then: (() -> Void)? = nil) {
    guard began else { return }
    input.markAsFinished()
    done.enter()
    writer.finishWriting {
      then?()
      done.leave()
    }
  }
}

/// A track cut into short pieces of their own, each a complete file: what the computer reads while the call goes on.
final class Pieces {
  let name: String
  var current: Track?
  var startedAt = 0.0
  let folder = directory.appendingPathComponent("live", isDirectory: true)

  init(_ name: String) {
    self.name = name
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  }

  func add(_ sample: CMSampleBuffer, since origin: CMTime, _ done: DispatchGroup) {
    let time = CMSampleBufferGetPresentationTimeStamp(sample)
    let seconds = max(0, CMTimeGetSeconds(time) - CMTimeGetSeconds(origin))
    if current == nil || seconds - startedAt >= pieceSeconds {
      finishPiece(done)
      let milliseconds = Int(seconds * 1000)
      let part = folder.appendingPathComponent("\(name)-\(milliseconds).part")
      current = try? Track(url: part)
      pending = (part, folder.appendingPathComponent("\(name)-\(milliseconds).m4a"))
      startedAt = seconds
    }
    // A piece starts at its own first sample, so it holds only what was heard in its time.
    current?.add(sample, since: time)
  }

  var pending: (URL, URL)?

  func finishPiece(_ done: DispatchGroup) {
    guard let track = current, let (part, final) = pending else { return }
    current = nil
    pending = nil
    track.close(done) { try? FileManager.default.moveItem(at: part, to: final) }
  }
}

final class Call: NSObject, SCStreamOutput, SCStreamDelegate {
  let microphone: Track
  let speakers: Track
  var microphonePieces: Pieces?
  var speakerPieces: Pieces?
  let waiting = DispatchGroup()
  let queue = DispatchQueue(label: "capture")
  var origin: CMTime?
  var stream: SCStream?

  override init() {
    do {
      microphone = try Track("mic.m4a")
      speakers = try Track("system.m4a")
    } catch {
      refuse("Cannot write the recording: \(error.localizedDescription)")
    }
    super.init()
    if live {
      microphonePieces = Pieces("mic")
      speakerPieces = Pieces("system")
    }
  }

  func start() async throws {
    let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    guard let display = content.displays.first else { refuse("No display to take the sound from") }
    let configuration = SCStreamConfiguration()
    configuration.capturesAudio = true
    configuration.captureMicrophone = true
    configuration.excludesCurrentProcessAudio = true
    configuration.sampleRate = 48000
    configuration.channelCount = 1
    // The picture is never read. It is kept as small as the system allows.
    configuration.width = 2
    configuration.height = 2
    configuration.minimumFrameInterval = CMTime(value: 1, timescale: 1)
    let stream = SCStream(filter: SCContentFilter(display: display, excludingWindows: []),
                          configuration: configuration, delegate: self)
    try stream.addStreamOutput(self, type: .audio, sampleHandlerQueue: queue)
    try stream.addStreamOutput(self, type: .microphone, sampleHandlerQueue: queue)
    try await stream.startCapture()
    self.stream = stream
  }

  func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
    guard sample.isValid, type == .audio || type == .microphone else { return }
    let time = CMSampleBufferGetPresentationTimeStamp(sample)
    if origin == nil { origin = time }
    (type == .audio ? speakers : microphone).add(sample, since: origin!)
    (type == .audio ? speakerPieces : microphonePieces)?.add(sample, since: origin!, waiting)
  }

  func stream(_ stream: SCStream, didStopWithError error: Error) {
    print("Capture stopped: \(error.localizedDescription)")
    finish()
  }

  func finish() {
    Task {
      try? await stream?.stopCapture()
      let done = DispatchGroup()
      queue.sync {
        microphone.close(done)
        speakers.close(done)
        microphonePieces?.finishPiece(done)
        speakerPieces?.finishPiece(done)
      }
      done.wait()
      waiting.wait()
      exit(0)
    }
  }
}

var stop: () -> Void = { exit(0) }

if system {
  if !CGPreflightScreenCaptureAccess() {
    CGRequestScreenCaptureAccess()
    refuse("Recording a call needs permission to hear this computer. In System Settings, Privacy & Security, Screen & System Audio Recording, allow the app you start NightShift from, restart it and try again. Nothing was recorded.")
  }
  allowMicrophone()
  let call = Call()
  stop = call.finish
  Task {
    do {
      try await call.start()
      print("started")
    } catch {
      refuse("Capture could not start: \(error.localizedDescription)")
    }
  }
} else {
  allowMicrophone()
  do {
    let recorder = try AVAudioRecorder(url: directory.appendingPathComponent("mic.m4a"), settings: settings)
    if !recorder.record() { refuse("The microphone could not be started") }
    stop = {
      recorder.stop()
      exit(0)
    }
    print("started")
  } catch {
    refuse("The microphone could not be started: \(error.localizedDescription)")
  }
}

var signals: [DispatchSourceSignal] = []
for number in [SIGINT, SIGTERM] {
  signal(number, SIG_IGN)
  let source = DispatchSource.makeSignalSource(signal: number, queue: .main)
  source.setEventHandler { stop() }
  source.resume()
  signals.append(source)
}
DispatchQueue.main.asyncAfter(deadline: .now() + limit) { stop() }
dispatchMain()
