// Prints one line of JSON each time the set of programs that are using a microphone changes:
//   {"input":[{"pid":123,"bundle":"us.zoom.xos","name":"zoom.us"}]}
// It reads no sound and needs no permission: it only asks the system which programs have an input running. Only system
// frameworks (macOS 14.2 or later lists programs, earlier versions print nothing).
import CoreAudio
import Darwin
import Foundation

setvbuf(stdout, nil, _IONBF, 0)

func read<T>(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, _ initial: T) -> T? {
  var address = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
  var value = initial
  var size = UInt32(MemoryLayout<T>.size)
  return AudioObjectGetPropertyData(object, &address, 0, nil, &size, &value) == noErr ? value : nil
}

func programs() -> [AudioObjectID] {
  var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyProcessObjectList, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
  var size: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size) == noErr else { return [] }
  var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &ids) == noErr else { return [] }
  return ids
}

func listening() -> [[String: Any]] {
  var found: [[String: Any]] = []
  for id in programs() {
    guard let running: UInt32 = read(id, kAudioProcessPropertyIsRunningInput, 0), running != 0 else { continue }
    let pid: pid_t = read(id, kAudioProcessPropertyPID, 0) ?? 0
    var bundle = ""
    if let text: CFString = read(id, kAudioProcessPropertyBundleID, "" as CFString) { bundle = text as String }
    var buffer = [CChar](repeating: 0, count: 256)
    proc_name(pid, &buffer, UInt32(buffer.count))
    found.append(["pid": Int(pid), "bundle": bundle, "name": String(cString: buffer)])
  }
  return found.sorted { ($0["pid"] as? Int ?? 0) < ($1["pid"] as? Int ?? 0) }
}

var last = ""
let parent = getppid()
// It ends with the program that started it, however that program ended.
while getppid() == parent {
  let line = (try? JSONSerialization.data(withJSONObject: ["input": listening()], options: [.sortedKeys])).flatMap { String(data: $0, encoding: .utf8) } ?? "{\"input\":[]}"
  if line != last {
    print(line)
    last = line
  }
  Thread.sleep(forTimeInterval: 2)
}
